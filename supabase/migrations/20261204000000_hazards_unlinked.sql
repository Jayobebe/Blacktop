-- Hazard reports and "Still there?" answers, no longer stored against an account.
--
-- - A report has no reporter. The phone makes it up a random key, keeps it, and sends only the key's
--   SHA-256; deleting the report later takes the key itself. Nobody else has it, the server included.
-- - An answer keeps a fingerprint instead of an account: SHA-256 of the account, the report and a random
--   salt that goes when the report does. It can only say "this account has answered this one already",
--   which is what stops one rider clearing a report by answering twice.
-- - The ration is a count an account a day, with no times (the shared rate limiter keeps the moment of
--   the first, which against a report's own time would say whose it was). Gone the next day.
--
-- Safe to run twice. Run it before publishing the app. An app that hasn't updated carries on: it reports
-- and answers as before, it just can't take back its own report.

-- Who reported what goes.
alter table public.hazards add column if not exists owner_key text;
alter table public.hazards add column if not exists salt uuid not null default gen_random_uuid();
alter table public.hazards drop column if exists reporter_id;

-- Who answered what becomes the fingerprint.
alter table public.hazard_votes add column if not exists voter text;
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'hazard_votes' and column_name = 'voter_id') then
    update public.hazard_votes v
       set voter = encode(sha256(convert_to(v.voter_id::text || v.hazard_id::text || h.salt::text, 'utf8')), 'hex')
      from public.hazards h where h.id = v.hazard_id;
    alter table public.hazard_votes drop constraint if exists hazard_votes_pkey;
    alter table public.hazard_votes drop column voter_id;
    -- When it was answered isn't needed, and would narrow down who by.
    alter table public.hazard_votes drop column if exists created_at;
    delete from public.hazard_votes where voter is null;
    alter table public.hazard_votes alter column voter set not null;
    alter table public.hazard_votes add primary key (hazard_id, voter);
  end if;
end;
$$;

create table if not exists public.hazard_ration (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default current_date,
  reports integer not null default 0,
  answers integer not null default 0,
  primary key (user_id, day)
);
alter table public.hazard_ration enable row level security;
revoke all on public.hazard_ration from public, anon, authenticated;

-- One more report or answer today; false once the day's are used.
create or replace function public.hazard_ration_ok(_answer boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reports integer;
  v_answers integer;
begin
  if auth.uid() is null then return false; end if;
  insert into public.hazard_ration as r (user_id, reports, answers)
  values (auth.uid(), case when _answer then 0 else 1 end, case when _answer then 1 else 0 end)
  on conflict (user_id, day) do update
     set reports = r.reports + excluded.reports, answers = r.answers + excluded.answers
  returning r.reports, r.answers into v_reports, v_answers;
  return v_reports <= 20 and v_answers <= 200;
end;
$$;
revoke all on function public.hazard_ration_ok(boolean) from public, anon, authenticated;

-- mine and my_vote stay in the answer for apps that haven't updated; the phone knows its own.
create or replace function public.hazards_in_bbox(_west double precision, _south double precision, _east double precision, _north double precision)
returns table (
  id uuid, kind text, lat double precision, lng double precision, heading real,
  created_at timestamptz, expires_at timestamptz, confirmations integer, denials integer,
  mine boolean, my_vote boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select h.id, h.kind, h.lat, h.lng, h.heading, h.created_at, h.expires_at, h.confirmations, h.denials,
         false, null::boolean
  from public.hazards h
  where auth.uid() is not null
    and h.expires_at > now()
    and h.lat between _south and _north
    and h.lng between _west and _east
    -- Guard against a whole-planet query.
    and (_north - _south) <= 2 and (_east - _west) <= 3
  order by h.created_at desc
  limit 500
$$;

-- _id and _key are the phone's: the report's own id (so it can tell a new report from one that joined
-- another's) and the SHA-256 of the key that takes it back.
drop function if exists public.report_hazard(text, double precision, double precision, real);
create or replace function public.report_hazard(
  _kind text, _lat double precision, _lng double precision, _heading real default null,
  _id uuid default null, _key text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_dlat double precision := 50.0 / 110540;
  v_dlng double precision := 50.0 / (111320 * greatest(cos(radians(_lat)), 0.01));
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if _key is not null and _key !~ '^[0-9a-f]{64}$' then raise exception 'bad key'; end if;
  if not public.hazard_ration_ok(false) then raise exception 'rate limited'; end if;

  -- The same kind within 50 m of a live report confirms it instead of making another.
  select h.id into v_id
  from public.hazards h
  where h.kind = _kind
    and h.expires_at > now()
    and h.lat between _lat - v_dlat and _lat + v_dlat
    and h.lng between _lng - v_dlng and _lng + v_dlng
  order by h.created_at desc
  limit 1;
  if v_id is not null then
    update public.hazards
       set confirmations = confirmations + 1,
           expires_at = greatest(expires_at, now() + public.hazard_ttl(_kind))
     where id = v_id;
    return v_id;
  end if;

  insert into public.hazards (id, kind, lat, lng, heading, owner_key, expires_at)
  values (coalesce(_id, gen_random_uuid()), _kind, _lat, _lng, _heading, _key, now() + public.hazard_ttl(_kind))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.vote_hazard(_id uuid, _still_there boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_h public.hazards%rowtype;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not public.hazard_ration_ok(true) then raise exception 'rate limited'; end if;
  select * into v_h from public.hazards where id = _id and expires_at > now();
  if not found then return; end if;

  insert into public.hazard_votes (hazard_id, voter, still_there)
  values (_id, encode(sha256(convert_to(auth.uid()::text || _id::text || v_h.salt::text, 'utf8')), 'hex'), _still_there)
  on conflict (hazard_id, voter) do nothing;
  if not found then return; end if; -- already answered

  if _still_there then
    update public.hazards
       set confirmations = confirmations + 1,
           expires_at = greatest(expires_at, now() + public.hazard_ttl(kind))
     where id = _id;
  else
    update public.hazards
       set denials = denials + 1,
           expires_at = case when denials + 1 >= 2 and denials + 1 > confirmations then now() else expires_at end
     where id = _id;
  end if;
end;
$$;

-- Take back a report: whoever holds its key.
drop function if exists public.remove_my_hazard(uuid);
create or replace function public.remove_my_hazard(_id uuid, _key text default null)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.hazards
   where id = _id and _key is not null and owner_key = encode(sha256(convert_to(_key, 'utf8')), 'hex');
$$;

revoke all on function public.hazards_in_bbox(double precision, double precision, double precision, double precision) from public, anon;
revoke all on function public.report_hazard(text, double precision, double precision, real, uuid, text) from public, anon;
revoke all on function public.vote_hazard(uuid, boolean) from public, anon;
revoke all on function public.remove_my_hazard(uuid, text) from public, anon;
grant execute on function public.hazards_in_bbox(double precision, double precision, double precision, double precision) to authenticated;
grant execute on function public.report_hazard(text, double precision, double precision, real, uuid, text) to authenticated;
grant execute on function public.vote_hazard(uuid, boolean) to authenticated;
grant execute on function public.remove_my_hazard(uuid, text) to authenticated;

-- The old ration's rows, which had times on them.
delete from public.edge_rate_limits where bucket in ('hazard-report', 'hazard-vote');

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('blacktop-hazard-ration', '7 1 * * *', 'delete from public.hazard_ration where day < current_date');
  end if;
exception when others then
  raise notice 'pg_cron not available: old ration rows stay';
end;
$$;
