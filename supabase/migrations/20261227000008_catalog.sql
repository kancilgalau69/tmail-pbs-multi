begin;
alter table public.plans add column title text, add column mail_tokens boolean not null default false,
  add column outlook boolean not null default false, add column token_limit int not null default 100 check(token_limit between 1 and 100000),
  add column account_limit int not null default 5 check(account_limit between 1 and 500), add column revision int not null default 1;
update public.plans set title=initcap(code);
alter table public.plans alter column title set not null;
create unique index plan_name on public.plans(lower(title));
create table public.mail_switches(singleton boolean primary key default true check(singleton),mail_tokens boolean not null default false,outlook boolean not null default false,revision int not null default 1);
insert into public.mail_switches default values;
alter table public.mail_switches enable row level security;
revoke all on public.mail_switches from public,anon,authenticated;
grant select,update on public.mail_switches to service_role;

alter table public.billing_packages drop constraint billing_packages_pkey,
 add column plan text not null default 'pro' references public.plans(code),
 add column id int generated always as identity primary key,add unique(plan,months);
grant usage on sequence public.billing_packages_id_seq to service_role;
alter table public.billing_orders add column plan text not null default 'pro' references public.plans(code),add column offer_revision int;
drop function public.save_package(uuid,int,text,int,boolean,int);
create function public.save_package(p_actor uuid,p_plan text,p_months int,p_name text,p_amount int,p_active boolean,p_revision int)
returns void language plpgsql set search_path='' as $$
declare prior public.billing_packages;
begin
  if not exists(select from public.platform_admins where user_id=p_actor) then raise exception 'Forbidden'; end if;
  -- Serialize catalog changes so concurrent edits cannot disable the last package.
  lock table public.billing_packages in share row exclusive mode;
  select * into prior from public.billing_packages where plan=p_plan and months=p_months;
  if coalesce(prior.revision,0) is distinct from p_revision then raise exception 'Conflict'; end if;
  if not p_active and not exists(select from public.billing_packages where active and (plan,months)<>(p_plan,p_months)) then
    raise exception 'Last package';
  end if;
  insert into public.billing_packages(plan,months,name,amount,active) values(p_plan,p_months,btrim(p_name),p_amount,p_active)
    on conflict(plan,months) do update set name=excluded.name,amount=excluded.amount,active=excluded.active,revision=prior.revision+1;
  insert into public.platform_events(actor,action,detail) values(p_actor,'Perubahan paket',
    jsonb_build_object('paket',p_name,'bulan',p_months,'harga lama',prior.amount,'harga',p_amount,'aktif',p_active));
end $$;
revoke all on function public.save_package(uuid,text,int,text,int,boolean,int) from public,anon,authenticated;
grant execute on function public.save_package(uuid,text,int,text,int,boolean,int) to service_role;
create or replace function public.snapshot_package() returns trigger language plpgsql set search_path='' as $$
declare package public.billing_packages;
begin
  select * into package from public.billing_packages where plan=new.plan and months=new.months and active for share;
  if not found or new.offer_revision is distinct from package.revision or new.amount is distinct from package.amount or new.package_name is distinct from package.name then
    raise exception 'Package changed';
  end if;
  return new;
end $$;
create or replace function public.extend_plan(p_site uuid,p_months int,p_ref text,p_actor uuid,p_plan text)
returns timestamptz language plpgsql set search_path='' set timezone='Asia/Jakarta' as $$
declare sub public.subscriptions; invoice public.billing_orders; until_at timestamptz;
begin
  select * into strict sub from public.subscriptions where tenant_id=p_site for update;
  if p_actor is not null and not exists(select from public.platform_admins where user_id=p_actor) then raise exception 'Forbidden'; end if;
  if p_ref is null then
    if p_actor is null then raise exception 'Forbidden'; end if;
    select plan,name,amount into strict invoice.plan,invoice.package_name,invoice.amount from public.billing_packages where plan=p_plan and months=p_months and active for share;
  else
    select * into strict invoice from public.billing_orders where ref=p_ref and tenant_id=p_site and months=p_months for update;
    if (invoice.method='static')<>(p_actor is not null) then raise exception 'Forbidden'; end if;
    if invoice.state='paid' then return invoice.valid_until; end if;
    if invoice.method='static' then invoice.trx:='STATIC-'||p_ref; end if;
    if invoice.trx is null or invoice.total is null or invoice.state='failed' then raise exception 'Invalid invoice'; end if;
  end if;
  if sub.status='active' and sub.period_end is null then raise exception 'Legacy access' using errcode='22023'; end if;
  until_at := greatest(now(),sub.period_end)+make_interval(months=>p_months);
  update public.subscriptions set status='active',plan=invoice.plan,period_end=until_at,
    provider=coalesce(invoice.method,'manual'),external_id=invoice.trx where tenant_id=p_site;
  if p_ref is not null then
    update public.billing_orders set state='paid',trx=invoice.trx,paid_at=now(),valid_until=until_at,qr_url=null,pay_url=null,qris_snapshot=null where ref=p_ref;
    insert into public.billing_notices(key,tenant_id,kind,period_end,ref) values('paid-'||p_ref,p_site,'paid',until_at,p_ref);
  end if;
  insert into public.platform_events(tenant_id,actor,action,detail) values(p_site,p_actor,
    case when p_ref is null then 'Perpanjangan manual' when p_actor is null then 'Pembayaran QRIS' else 'Verifikasi QRIS statis' end,
    jsonb_build_object('paket',invoice.package_name,'harga',invoice.amount,'total',invoice.total,'bulan',p_months,'referensi',p_ref,'hingga',until_at));
  return until_at;
end $$;
revoke all on function public.extend_plan(uuid,int,text,uuid,text) from public,anon,authenticated;
grant execute on function public.extend_plan(uuid,int,text,uuid,text) to service_role;
create or replace function public.extend_access(p_site uuid,p_months int,p_ref text,p_actor uuid)
returns timestamptz language sql set search_path='' as $$
 select public.extend_plan(p_site,p_months,p_ref,p_actor,'pro');
$$;
notify pgrst,'reload schema';
commit;
