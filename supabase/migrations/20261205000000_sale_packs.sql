-- Sale packs: a vehicle's history, put together on the seller's phone, at an
-- address nobody can guess (blacktoplive.com/sale/<id>) for a buyer to open
-- with no app or account. Only what the seller ticked goes up, photos shrunk
-- and stripped of their EXIF on the phone; never their name, home, rides,
-- routes or speeds. A pack is withdrawn (deleted) at once, sold (a SOLD page
-- for 14 days, then deleted) or expires after 90 days unless renewed. Burn
-- deletes it with the account (cascade).
--
-- The owner of Blacktop can look over packs and the reports buyers send, and
-- take a pack down: an account becomes the owner by entering the owner's
-- password, kept here only as its SHA-256.

create table if not exists public.sale_packs (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  vehicle_key text not null,
  data jsonb not null,
  status text not null default 'live' check (status in ('live', 'sold')),
  views integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '90 days',
  sold_at timestamptz
);
create index if not exists sale_packs_user on public.sale_packs (user_id);
alter table public.sale_packs enable row level security;
revoke all on public.sale_packs from public, anon, authenticated;

create table if not exists public.sale_pack_reports (
  id bigserial primary key,
  pack_id text not null references public.sale_packs(id) on delete cascade,
  reason text not null check (reason in ('scam', 'not_theirs', 'wrong', 'offensive', 'other')),
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists sale_pack_reports_pack on public.sale_pack_reports (pack_id);
alter table public.sale_pack_reports enable row level security;
revoke all on public.sale_pack_reports from public, anon, authenticated;

create table if not exists public.app_owner_secret (
  id integer primary key default 1 check (id = 1),
  hash text not null
);
alter table public.app_owner_secret enable row level security;
revoke all on public.app_owner_secret from public, anon, authenticated;
insert into public.app_owner_secret (id, hash)
values (1, '9ae03afab6eec2f1e0181cebe54020283cb04c5bc6dc3a18fec7f2fc21e94e78')
on conflict (id) do update set hash = excluded.hash;

create table if not exists public.app_owners (
  user_id uuid primary key references auth.users(id) on delete cascade,
  since timestamptz not null default now()
);
alter table public.app_owners enable row level security;
revoke all on public.app_owners from public, anon, authenticated;

-- ── the seller ────────────────────────────────────────────────────────────

-- Publishes a new pack, or replaces what an existing one of the seller's says.
create or replace function public.publish_sale_pack(_id text, _vehicle text, _data jsonb)
returns table (id text, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  pid text;
begin
  if me is null then raise exception 'not signed in'; end if;
  if _data is null or jsonb_typeof(_data) <> 'object' then raise exception 'bad pack'; end if;
  if octet_length(_data::text) > 1500000 then raise exception 'too big'; end if;
  if _vehicle is null or length(_vehicle) > 80 then raise exception 'bad vehicle'; end if;
  if not public.check_rate_limit('sale-pack-publish', 30, 86400) then raise exception 'rate limited'; end if;

  if _id is not null then
    update public.sale_packs p
       set data = _data, updated_at = now()
     where p.id = _id and p.user_id = me and p.status = 'live'
    returning p.id into pid;
  end if;
  if pid is null then
    if (select count(*) from public.sale_packs p where p.user_id = me) >= 5 then raise exception 'too many'; end if;
    pid := replace(gen_random_uuid()::text, '-', '') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
    insert into public.sale_packs (id, user_id, vehicle_key, data) values (pid, me, _vehicle, _data);
  end if;
  return query select p.id, p.expires_at from public.sale_packs p where p.id = pid;
end;
$$;

create or replace function public.my_sale_packs()
returns table (id text, vehicle_key text, status text, views integer, created_at timestamptz, updated_at timestamptz, expires_at timestamptz, sold_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.vehicle_key, p.status, p.views, p.created_at, p.updated_at, p.expires_at, p.sold_at
    from public.sale_packs p
   where p.user_id = auth.uid()
   order by p.created_at desc;
$$;

-- What a pack of the seller's says, to change it (no view counted).
create or replace function public.my_sale_pack_data(_id text)
returns jsonb language sql stable security definer set search_path = public as $$
  select p.data from public.sale_packs p where p.id = _id and p.user_id = auth.uid();
$$;

-- Withdrawn: gone at once.
create or replace function public.withdraw_sale_pack(_id text)
returns boolean language sql security definer set search_path = public as $$
  with d as (delete from public.sale_packs p where p.id = _id and p.user_id = auth.uid() returning 1)
  select exists (select 1 from d);
$$;

-- Sold: the page says SOLD for 14 days, then goes.
create or replace function public.mark_sale_pack_sold(_id text)
returns boolean language sql security definer set search_path = public as $$
  with u as (
    update public.sale_packs p
       set status = 'sold', sold_at = now(), expires_at = now() + interval '14 days', updated_at = now()
     where p.id = _id and p.user_id = auth.uid() and p.status = 'live'
    returning 1)
  select exists (select 1 from u);
$$;

create or replace function public.renew_sale_pack(_id text)
returns timestamptz language sql security definer set search_path = public as $$
  update public.sale_packs p
     set expires_at = now() + interval '90 days', updated_at = now()
   where p.id = _id and p.user_id = auth.uid() and p.status = 'live'
  returning p.expires_at;
$$;

-- ── the buyer (no account needed) ─────────────────────────────────────────

create or replace function public.sale_pack_public(_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.sale_packs%rowtype;
begin
  if _id is null or length(_id) > 64 then return null; end if;
  update public.sale_packs p set views = p.views + 1
   where p.id = _id and p.expires_at > now()
  returning * into r;
  if r.id is null then return null; end if;
  return jsonb_build_object(
    'data', r.data, 'status', r.status, 'views', r.views,
    'createdAt', r.created_at, 'updatedAt', r.updated_at, 'soldAt', r.sold_at, 'expiresAt', r.expires_at);
end;
$$;

create or replace function public.report_sale_pack(_id text, _reason text, _note text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.sale_packs p where p.id = _id) then return false; end if;
  -- A pack takes ten reports an hour from everyone: enough to be seen, not enough to flood.
  if (select count(*) from public.sale_pack_reports r where r.pack_id = _id and r.created_at > now() - interval '1 hour') >= 10 then
    return true;
  end if;
  insert into public.sale_pack_reports (pack_id, reason, note)
  values (_id, _reason, nullif(left(btrim(coalesce(_note, '')), 500), ''));
  return true;
end;
$$;

-- ── the owner ─────────────────────────────────────────────────────────────

create or replace function public.owner_claim(_password text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  h text := encode(sha256(convert_to(btrim(coalesce(_password, '')), 'UTF8')), 'hex');
begin
  if me is null then return false; end if;
  if exists (select 1 from public.app_owners o where o.user_id = me) then return true; end if;
  -- Five guesses an hour an account.
  if not public.check_rate_limit('owner-claim', 5, 3600) then return false; end if;
  if not exists (select 1 from public.app_owner_secret s where s.hash = h) then return false; end if;
  insert into public.app_owners (user_id) values (me) on conflict do nothing;
  return true;
end;
$$;

create or replace function public.is_app_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.app_owners o where o.user_id = auth.uid());
$$;

create or replace function public.owner_sale_packs()
returns table (id text, status text, title text, views integer, created_at timestamptz, expires_at timestamptz, reports jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.app_owners o where o.user_id = auth.uid()) then return; end if;
  return query
    select p.id, p.status, left(coalesce(p.data->>'title', ''), 120), p.views, p.created_at, p.expires_at,
           coalesce((select jsonb_agg(jsonb_build_object('reason', r.reason, 'note', r.note, 'at', r.created_at) order by r.created_at desc)
                       from public.sale_pack_reports r where r.pack_id = p.id), '[]'::jsonb)
      from public.sale_packs p
     order by (select count(*) from public.sale_pack_reports r where r.pack_id = p.id) desc, p.created_at desc
     limit 300;
end;
$$;

create or replace function public.owner_remove_sale_pack(_id text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.app_owners o where o.user_id = auth.uid()) then return false; end if;
  delete from public.sale_packs p where p.id = _id;
  return found;
end;
$$;

create or replace function public.owner_dismiss_sale_reports(_id text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.app_owners o where o.user_id = auth.uid()) then return false; end if;
  delete from public.sale_pack_reports r where r.pack_id = _id;
  return true;
end;
$$;

revoke all on function public.publish_sale_pack(text, text, jsonb) from public;
revoke all on function public.my_sale_packs() from public;
revoke all on function public.my_sale_pack_data(text) from public;
revoke all on function public.withdraw_sale_pack(text) from public;
revoke all on function public.mark_sale_pack_sold(text) from public;
revoke all on function public.renew_sale_pack(text) from public;
revoke all on function public.sale_pack_public(text) from public;
revoke all on function public.report_sale_pack(text, text, text) from public;
revoke all on function public.owner_claim(text) from public;
revoke all on function public.is_app_owner() from public;
revoke all on function public.owner_sale_packs() from public;
revoke all on function public.owner_remove_sale_pack(text) from public;
revoke all on function public.owner_dismiss_sale_reports(text) from public;

grant execute on function public.publish_sale_pack(text, text, jsonb) to authenticated;
grant execute on function public.my_sale_packs() to authenticated;
grant execute on function public.my_sale_pack_data(text) to authenticated;
grant execute on function public.withdraw_sale_pack(text) to authenticated;
grant execute on function public.mark_sale_pack_sold(text) to authenticated;
grant execute on function public.renew_sale_pack(text) to authenticated;
grant execute on function public.sale_pack_public(text) to anon, authenticated;
grant execute on function public.report_sale_pack(text, text, text) to anon, authenticated;
grant execute on function public.owner_claim(text) to authenticated;
grant execute on function public.is_app_owner() to authenticated;
grant execute on function public.owner_sale_packs() to authenticated;
grant execute on function public.owner_remove_sale_pack(text) to authenticated;
grant execute on function public.owner_dismiss_sale_reports(text) to authenticated;

-- Expired and sold-and-gone packs are deleted hourly (their reports with them).
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('blacktop-sale-packs', '23 * * * *', 'delete from public.sale_packs where expires_at < now()');
  end if;
exception when others then
  raise notice 'pg_cron not available: expired sale packs are hidden but not deleted';
end;
$$;
