begin;
alter table public.app_aliases add column token_required boolean not null default false,
  add constraint single_access_mode check(not token_required or pin_hash is null);
alter table public.app_messages add column protected boolean not null default false;
create table public.app_outlook (
 tenant_id uuid references public.tenants, id uuid default gen_random_uuid(), address text not null,
 credential text not null, filters jsonb not null default '[]', synced_at timestamptz,
 next_sync timestamptz not null default now(), sync_error text, cursor_url text,
 primary key(tenant_id,id),unique(tenant_id,address)
);
create table public.app_outlook_logs (
 tenant_id uuid, account uuid, id text, received timestamptz not null, sender text, subject text, content text,
 primary key(tenant_id,account,id),foreign key(tenant_id,account) references public.app_outlook on delete cascade
);
create index reader_history on public.app_outlook_logs(tenant_id,account,received desc);
create sequence public.mail_activation_order;
grant usage on sequence public.mail_activation_order to service_role;
create table public.app_mail_tokens (
 activation_order bigint,
 tenant_id uuid references public.tenants, id uuid default gen_random_uuid(),alias text, account uuid,
 fingerprint text not null unique, suffix text not null, session_hash text unique,
 issued timestamptz not null default now(), activated timestamptz, expires timestamptz not null default now()+interval '7 days',
 revoked timestamptz, delivered timestamptz, message_id text,
 primary key(tenant_id,id),check(num_nonnulls(alias,account)=1),
 foreign key(tenant_id,alias) references public.app_aliases(tenant_id,address),
 foreign key(tenant_id,account) references public.app_outlook on delete cascade
);
create index mail_waiting on public.app_mail_tokens(tenant_id,alias,account,activated,id) where revoked is null and delivered is null;
create unique index mail_once on public.app_mail_tokens(tenant_id,alias,message_id) where alias is not null;
create unique index reader_once on public.app_mail_tokens(tenant_id,account,message_id) where account is not null;
do $$ declare item text;
begin
 foreach item in array array['app_mail_tokens','app_outlook','app_outlook_logs'] loop
   execute format('alter table public.%I enable row level security',item);
   execute format('revoke all on public.%I from public,anon,authenticated',item);
   execute format('grant all on public.%I to service_role',item);
 end loop;
end $$;
create view public.mail_access with (security_invoker=true) as
 select s.tenant_id,p.code,p.title,p.mail_tokens and g.mail_tokens as mail_tokens,p.outlook and g.outlook as outlook,
 p.account_limit,p.token_limit from public.subscriptions s join public.tenants t on s.tenant_id=t.id
 join public.plans p on s.plan=p.code cross join public.mail_switches g
 where t.status='active' and s.status<>'expired' and (s.period_end is null or s.period_end>now());
revoke all on public.mail_access from public,anon,authenticated;
grant select on public.mail_access to service_role;

-- Serialize quota changes and activation with delivery on the same tenant.
create function public.mail_guard() returns trigger language plpgsql set search_path='' as $$
declare rights public.mail_access; amount int;
begin
 perform from public.subscriptions where tenant_id=new.tenant_id for update;
 -- A disable must see tokens issued by transactions already in progress.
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
 else
   if rights.outlook is not true then raise exception 'Unavailable'; end if;
 end if;
 select count(*) into amount from public.app_mail_tokens where tenant_id=new.tenant_id and revoked is null and delivered is null and expires>now();
 if tg_op='INSERT' and amount>=rights.token_limit then raise exception 'Quota'; end if;
 if tg_op='UPDATE' then
   if old.activated is not null or old.revoked is not null or old.expires<=clock_timestamp() then raise exception 'Used'; end if;
   new.activation_order:=nextval('public.mail_activation_order');
   new.activated:=clock_timestamp();
   new.expires:=new.activated+interval '30 minutes';
 end if;
 return new;
end $$;
create trigger account_quota before insert on public.app_outlook for each row execute function public.mail_guard();
create trigger token_quota before insert or update of activated on public.app_mail_tokens for each row execute function public.mail_guard();

create function public.mail_allocate() returns trigger language plpgsql set search_path='' as $$
declare target text; reader uuid; received timestamptz; matched uuid; rules jsonb; arrival bigint;
begin
 if tg_table_name='app_messages' then
   target:=new.alias;
   if not new.protected then return new; end if;
   arrival:=new.arrival_order;
 else
   reader:=new.account;
   received:=new.received;
   select filters into rules from public.app_outlook where tenant_id=new.tenant_id and id=reader;
   if jsonb_array_length(rules)>0 and not exists(select from jsonb_array_elements(rules) f where
     strpos(lower(coalesce(new.sender,'')),lower(f->>'sender'))>0 and strpos(lower(coalesce(new.subject,'')),lower(f->>'subject'))>0
     and strpos(lower(coalesce(new.content,'')),lower(f->>'body'))>0) then return new; end if;
 end if;
 perform from public.subscriptions where tenant_id=new.tenant_id for update;
 if not exists(select from public.mail_access where tenant_id=new.tenant_id and case when reader is null then mail_tokens else outlook end) then return new; end if;
 select id into matched from public.app_mail_tokens where tenant_id=new.tenant_id and alias is not distinct from target and account is not distinct from reader
   and revoked is null and delivered is null and expires>clock_timestamp()
   and case when reader is null then activation_order<arrival else activated<received end
   order by activation_order limit 1 for update;
 if found then
   update public.app_mail_tokens set delivered=clock_timestamp(),message_id=new.id where tenant_id=new.tenant_id and id=matched;
 end if;
 return new;
end $$;
create function public.mail_protect() returns trigger language plpgsql set search_path='' as $$
begin
 select token_required into strict new.protected from public.app_aliases where tenant_id=new.tenant_id and address=new.alias for share;
 new.created_at:=clock_timestamp();
 if new.protected then
   perform from public.subscriptions where tenant_id=new.tenant_id for update;
 end if;
 new.arrival_order:=nextval('public.mail_activation_order');
 return new;
end $$;
alter table public.app_messages add column arrival_order bigint;
create trigger protect_inbox before insert on public.app_messages for each row execute function public.mail_protect();
create trigger allocate_inbox after insert on public.app_messages for each row when(new.protected) execute function public.mail_allocate();
create trigger allocate_reader after insert on public.app_outlook_logs for each row execute function public.mail_allocate();

create function public.mail_revoke() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_table_name='app_aliases' then
   if new.token_required and not old.token_required and not exists(select from public.mail_access where tenant_id=new.tenant_id and mail_tokens) then raise exception 'Unavailable'; end if;
   if new.token_required and exists(select from public.app_partner_aliases where tenant_id=new.tenant_id and alias=new.address) then raise exception 'Partner alias'; end if;
   if not new.active or not new.token_required then
     update public.app_mail_tokens set revoked=now(),session_hash=null where tenant_id=new.tenant_id and alias=new.address and revoked is null;
   end if;
   return new;
 end if;
 if tg_table_name='subscriptions' then
   if old.plan<>new.plan or old.period_end<=now() or old.status='expired'
      or not exists(select from public.mail_access where tenant_id=new.tenant_id) then
     update public.app_mail_tokens set revoked=now(),session_hash=null where tenant_id=new.tenant_id and revoked is null;
   end if;
   return new;
 end if;
 update public.app_mail_tokens t set revoked=now(),session_hash=null where revoked is null and expires>now()
   and not exists(select from public.mail_access m where m.tenant_id=t.tenant_id and case when t.alias is null then m.outlook else m.mail_tokens end);
 return null;
end $$;
create trigger alias_access before update of token_required,active on public.app_aliases for each row execute function public.mail_revoke();
create trigger subscription_access after update of status,plan,period_end on public.subscriptions for each row execute function public.mail_revoke();
create trigger website_access after update of status on public.tenants for each statement execute function public.mail_revoke();
create trigger plan_access after update of mail_tokens,outlook on public.plans for each statement execute function public.mail_revoke();
create trigger switch_access after update on public.mail_switches for each statement execute function public.mail_revoke();
revoke all on function public.mail_guard(),public.mail_protect(),public.mail_allocate(),public.mail_revoke() from public,anon,authenticated;
create function public.claim_readers() returns setof public.app_outlook language sql set search_path='' as $$
 with due as (
   select a.tenant_id,a.id from public.app_outlook a join public.mail_access s using(tenant_id)
   where s.outlook and a.next_sync<=now() order by a.next_sync limit 8 for update of a skip locked
 ) update public.app_outlook r set next_sync=now()+interval '2 minutes' from due
 where r.tenant_id=due.tenant_id and r.id=due.id returning r.*;
$$;
revoke all on function public.claim_readers() from public,anon,authenticated;
grant execute on function public.claim_readers() to service_role;
notify pgrst,'reload schema';
commit;
