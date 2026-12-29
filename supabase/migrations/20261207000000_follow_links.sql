-- Follow my ride: a private link for a rider's family (blacktoplive.com/follow/<id>),
-- opened in any browser with no app or account. Where the rider is goes from their
-- phone to the open page over a broadcast named by the id (160 random bits) and is
-- never stored: this table only knows that a link exists and how its ride stands, so
-- a page opened late can still say "arrived safe". One link at a time; gone 24 hours
-- after it was made, 12 after its ride ended, at once when the rider stops it, and
-- with the account on Burn (cascade).

create table if not exists public.follow_links (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'live' check (status in ('live', 'help', 'ended', 'arrived')),
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  expires_at timestamptz not null default now() + interval '24 hours'
);
create index if not exists follow_links_user on public.follow_links (user_id);
alter table public.follow_links enable row level security;
revoke all on public.follow_links from public, anon, authenticated;

-- A new link, in place of any still going. One whose ride has ended keeps saying so until it runs out.
create or replace function public.start_follow()
returns table (id text, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  fid text := replace(gen_random_uuid()::text, '-', '') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
begin
  if me is null then raise exception 'not signed in'; end if;
  if not public.check_rate_limit('follow-start', 30, 86400) then raise exception 'rate limited'; end if;
  delete from public.follow_links f where f.user_id = me and (f.status in ('live', 'help') or f.expires_at < now());
  insert into public.follow_links (id, user_id) values (fid, me);
  return query select f.id, f.expires_at from public.follow_links f where f.id = fid;
end;
$$;

-- How the ride stands. `_at` is when it happened, as the phone may only have signal later.
create or replace function public.set_follow_status(_id text, _status text, _at timestamptz default now())
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if _status is null or _status not in ('live', 'help', 'ended', 'arrived') then return false; end if;
  update public.follow_links f
     set status = _status,
         ended_at = case when _status in ('ended', 'arrived') then coalesce(f.ended_at, least(greatest(coalesce(_at, now()), f.created_at), now())) end,
         expires_at = case when _status in ('ended', 'arrived') then least(f.created_at + interval '36 hours', now() + interval '12 hours') else f.expires_at end
   where f.id = _id and f.user_id = auth.uid() and f.expires_at > now();
  return found;
end;
$$;

-- Stopped by the rider: gone at once.
create or replace function public.stop_follow(_id text)
returns boolean language sql security definer set search_path = public as $$
  with d as (delete from public.follow_links f where f.id = _id and f.user_id = auth.uid() returning 1)
  select exists (select 1 from d);
$$;

-- Which of the rider's own links are going (also how the app tells this is deployed).
create or replace function public.my_follow()
returns table (id text, status text, expires_at timestamptz)
language sql stable security definer set search_path = public as $$
  select f.id, f.status, f.expires_at from public.follow_links f
   where f.user_id = auth.uid() and f.expires_at > now() order by f.created_at desc limit 1;
$$;

-- The page, for anyone with the link: whose ride it is and how it stands. Never where.
create or replace function public.follow_public(_id text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', p.display_name, 'status', f.status, 'startedAt', f.created_at, 'endedAt', f.ended_at)
    from public.follow_links f left join public.profiles p on p.id = f.user_id
   where f.id = _id and length(_id) <= 64 and f.expires_at > now();
$$;

revoke all on function public.start_follow() from public, anon;
revoke all on function public.set_follow_status(text, text, timestamptz) from public, anon;
revoke all on function public.stop_follow(text) from public, anon;
revoke all on function public.my_follow() from public, anon;
revoke all on function public.follow_public(text) from public;
grant execute on function public.start_follow() to authenticated;
grant execute on function public.set_follow_status(text, text, timestamptz) to authenticated;
grant execute on function public.stop_follow(text) to authenticated;
grant execute on function public.my_follow() to authenticated;
grant execute on function public.follow_public(text) to anon, authenticated;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('blacktop-follow-links', '41 * * * *', 'delete from public.follow_links where expires_at < now()');
  end if;
exception when others then
  raise notice 'pg_cron not available: old follow links are hidden but not deleted';
end;
$$;
