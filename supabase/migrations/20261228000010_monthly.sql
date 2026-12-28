begin;
-- Keep old plan keys for subscriptions and invoices already issued.
alter table public.billing_packages add column normal_amount int check(normal_amount between amount+1 and 10000000);
update public.billing_packages set active=false,revision=revision+1;
update public.plans set title=title||' (lama)' where lower(title) in ('pro','premium','platinum');
insert into public.plans(code,title,domain_limit,partner_api,mail_tokens,outlook,token_limit,account_limit) values
 ('monthly_pro','Pro',10,false,false,false,1,1),
 ('premium','Premium',25,true,true,true,10,3),
 ('platinum','Platinum',50,true,true,true,100,100);
insert into public.billing_packages(plan,name,months,amount) values
 ('monthly_pro','Pro',1,30000),('premium','Premium',1,50000),('platinum','Platinum',1,100000);
alter table public.subscriptions alter column plan set default 'monthly_pro';
drop function public.save_package(uuid,text,int,text,int,boolean,int);
create function public.save_monthly(p_actor uuid,p_plan text,p_revision int,p_amount int,p_normal int,p_active boolean,
 p_domains int,p_api boolean,p_tokens boolean,p_reader boolean,p_accounts int,p_limit int)
returns void language plpgsql set search_path='' as $$
declare prior public.billing_packages;
begin
 if not exists(select from public.platform_admins where user_id=p_actor) then raise exception 'Forbidden'; end if;
 lock table public.billing_packages in share row exclusive mode;
 select * into strict prior from public.billing_packages where plan=p_plan and months=1 and plan in ('monthly_pro','premium','platinum');
 if prior.revision is distinct from p_revision then raise exception 'Conflict'; end if;
 if not p_active and not exists(select from public.billing_packages where active and plan<>p_plan) then raise exception 'Last package'; end if;
 update public.plans set domain_limit=p_domains,partner_api=p_api,mail_tokens=p_tokens,outlook=p_reader,
   account_limit=p_accounts,token_limit=p_limit,revision=revision+1 where code=p_plan;
 update public.billing_packages set amount=p_amount,normal_amount=p_normal,active=p_active,revision=revision+1 where id=prior.id;
 insert into public.platform_events(actor,action,detail) values(p_actor,'Perubahan paket',jsonb_build_object(
   'paket',prior.name,'harga',p_amount,'normal',p_normal,'aktif',p_active,'domain',p_domains,'API',p_api,
   'Token TMail',p_tokens,'Outlook',p_reader,'akun',p_accounts,'token',p_limit));
end $$;
revoke all on function public.save_monthly(uuid,text,int,int,int,boolean,int,boolean,boolean,boolean,int,int) from public,anon,authenticated;
grant execute on function public.save_monthly(uuid,text,int,int,int,boolean,int,boolean,boolean,boolean,int,int) to service_role;

create or replace function public.manage_site(p_id uuid,p_actor uuid,p_status text,p_plan text) returns void
language plpgsql set search_path='' as $$
begin
 if not exists(select from public.platform_admins where user_id=p_actor) then raise exception 'Forbidden'; end if;
 if num_nonnulls(p_status,p_plan)<>1 then raise exception 'Invalid change'; end if;
 if p_plan is not null then
   perform from public.billing_packages where plan=p_plan and months=1 and active for share;
   if not found then raise exception 'Inactive'; end if;
   update public.subscriptions set plan=p_plan where tenant_id=p_id;
 else
   update public.tenants set status=p_status where id=p_id;
 end if;
 insert into public.platform_events(tenant_id,actor,action,detail) values(p_id,p_actor,'manage',jsonb_strip_nulls(jsonb_build_object('status',p_status,'plan',p_plan)));
end $$;

-- Retain excess accounts and their history. Only the first addresses can sync.
create view public.enabled_readers with (security_invoker=true) as
 select m.tenant_id,r.id from public.mail_access m cross join lateral (
   select id from public.app_outlook where tenant_id=m.tenant_id order by address limit m.account_limit
 ) r where m.outlook;
revoke all on public.enabled_readers from public,anon,authenticated;
grant select on public.enabled_readers to service_role;
create or replace function public.claim_readers() returns setof public.app_outlook language sql set search_path='' as $$
 with due as (
   select a.tenant_id,a.id from public.app_outlook a join public.enabled_readers using(tenant_id,id)
   where a.next_sync<=now() order by a.next_sync limit 8 for update of a skip locked
 ) update public.app_outlook r set next_sync=now()+interval '2 minutes' from due
 where r.tenant_id=due.tenant_id and r.id=due.id returning r.*;
$$;

create or replace function public.mail_guard() returns trigger language plpgsql set search_path='' as $$
declare rights public.mail_access; amount int;
begin
 perform from public.subscriptions where tenant_id=new.tenant_id for update;
 perform from public.mail_switches for share;
 perform from public.plans p join public.subscriptions s on s.plan=p.code where s.tenant_id=new.tenant_id for share of p;
 perform from public.tenants where id=new.tenant_id for share;
 select * into rights from public.mail_access where tenant_id=new.tenant_id;
 if tg_table_name='app_outlook' then
   if rights.outlook is not true or (select count(*) from public.app_outlook where tenant_id=new.tenant_id)>=rights.account_limit then raise exception 'Quota'; end if;
   return new;
 end if;
 if new.alias is not null then
   if rights.mail_tokens is not true or not exists(select from public.app_aliases where tenant_id=new.tenant_id and address=new.alias and active and token_required) then raise exception 'Unavailable'; end if;
 elsif not exists(select from public.enabled_readers where tenant_id=new.tenant_id and id=new.account) then
   raise exception 'Unavailable';
 end if;
 if tg_op='INSERT' then
   select count(*) into amount from public.app_mail_tokens where tenant_id=new.tenant_id and revoked is null and delivered is null and expires>now()
     and (account=new.account or alias=new.alias);
   if amount>=rights.token_limit then raise exception 'Quota'; end if;
 else
   if old.activated is not null or old.revoked is not null or old.expires<=clock_timestamp() then raise exception 'Used'; end if;
   new.activation_order:=nextval('public.mail_activation_order');
   new.activated:=clock_timestamp();
   new.expires:=new.activated+interval '30 minutes';
 end if;
 return new;
end $$;

create function public.trim_mail_quota() returns trigger language plpgsql set search_path='' as $$
begin
 with ranked as (
   select t.id,t.tenant_id,m.token_limit,row_number() over(partition by t.tenant_id,t.account,t.alias order by t.activation_order nulls last,t.issued,t.id) as position
   from public.app_mail_tokens t join public.mail_access m using(tenant_id)
   where t.revoked is null and t.delivered is null and t.expires>now()
 ) update public.app_mail_tokens t set revoked=now(),session_hash=null where t.revoked is null and t.expires>now() and (
   (t.account is not null and not exists(select from public.enabled_readers r where r.tenant_id=t.tenant_id and r.id=t.account))
   or exists(select from ranked r where r.tenant_id=t.tenant_id and r.id=t.id and r.position>r.token_limit));
 return null;
end $$;
revoke all on function public.trim_mail_quota() from public,anon,authenticated;
create trigger trim_quota after update of token_limit,account_limit on public.plans for each statement execute function public.trim_mail_quota();
notify pgrst,'reload schema';
commit;
