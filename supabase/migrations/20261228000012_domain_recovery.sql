begin;

alter table public.app_domains add column domain_issue text;
create index app_domains_zone on public.app_domains(zone_id) where zone_id is not null;

create table public.platform_domain_zones (
  name text primary key,
  zone_id text not null unique
);
alter table public.platform_domain_zones enable row level security;
revoke all on public.platform_domain_zones from public,anon,authenticated;
grant select,insert,update on public.platform_domain_zones to service_role;

create function public.attach_domain_zone(p_site uuid,p_name text,p_lease uuid,p_zone text,p_nameservers jsonb,p_actor uuid)
returns boolean language plpgsql set search_path='' as $$
begin
  if p_actor is not null and not exists(select from public.platform_admins where user_id=p_actor) then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_zone,0));
  if exists(select from public.app_domains where zone_id=p_zone) then return false; end if;
  update public.app_domains set zone_id=p_zone,nameservers=p_nameservers,step='nameservers',
    last_error=null,domain_issue=null,retries=0,active=false,web_ready=false
    where tenant_id=p_site and name=p_name and leased_by=p_lease and lease_until>now()
      and verified_at is not null and zone_id is null;
  if not found then return false; end if;
  insert into public.platform_domain_zones(name,zone_id) values(p_name,p_zone)
    on conflict(name) do update set zone_id=excluded.zone_id;
  if p_actor is not null then
    insert into public.platform_events(tenant_id,actor,action,detail)
      values(p_site,p_actor,'Pemulihan domain',jsonb_build_object('domain',p_name));
  end if;
  return true;
end $$;
revoke execute on function public.attach_domain_zone(uuid,text,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.attach_domain_zone(uuid,text,uuid,text,jsonb,uuid) to service_role;

commit;
