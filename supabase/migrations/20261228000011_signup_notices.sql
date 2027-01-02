begin;

create table public.signup_notices (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  retry_at timestamptz not null default now()
);
create index signup_notices_due on public.signup_notices (retry_at,user_id);
alter table public.signup_notices enable row level security;
revoke all on public.signup_notices from public,anon,authenticated,service_role;
grant select,delete on public.signup_notices to service_role;

create function public.enqueue_signup_notice() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.signup_notices(user_id) values(new.id);
  return new;
end;
$$;
revoke execute on function public.enqueue_signup_notice() from public,anon,authenticated;

create trigger enqueue_signup_notice after insert on auth.users
for each row when (new.email is not null and new.email <> '')
execute function public.enqueue_signup_notice();

create function public.claim_signup_notices()
returns table(user_id uuid,created_at timestamptz,retry_at timestamptz,email text,slug text)
language sql security definer set search_path = '' as $$
  with due as (
    select n.user_id from public.signup_notices n where n.retry_at <= now()
    order by n.retry_at,n.user_id limit 4 for update skip locked
  ), claimed as (
    update public.signup_notices n set retry_at=now()+interval '10 minutes'
    from due where n.user_id=due.user_id returning n.user_id,n.created_at,n.retry_at
  )
  select c.user_id,c.created_at,c.retry_at,u.email::text,u.raw_user_meta_data->>'slug'
  from claimed c join auth.users u on u.id=c.user_id order by c.created_at,c.user_id;
$$;
revoke execute on function public.claim_signup_notices() from public,anon,authenticated;
grant execute on function public.claim_signup_notices() to service_role;

commit;
