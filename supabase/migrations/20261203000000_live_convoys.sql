-- Less kept on the server, part two. RUN THIS BEFORE PUBLISHING THE APP: the app now sends convoy
-- positions over a private channel this file teaches the rule about; opened before it, the channel is refused.
--
-- 1. A convoy's positions and speeds go over its own live channel (convoy-live:<id>, members only) and
--    are no longer written into convoy_members every few seconds. What's there is blanked.
-- 2. Blacktop World's country counts become a plain tally: how many, per country, tied to no account.
-- 3. Discord webhooks are kept on riders' phones. Each phone takes its own back and deletes the row;
--    whatever nobody came back for goes on 1 March 2027.
--
-- Safe to run twice.

-- 1 -------------------------------------------------------------------------------------------------
create or replace function public.convoy_id_from_topic(_topic text)
returns uuid
language plpgsql
immutable
set search_path = public
as $$
declare
  v_prefix text;
begin
  if _topic is null then return null; end if;
  foreach v_prefix in array array[
    'convoy-control:', 'convoy-live:', 'voice:', 'map-presence:', 'rescue-',
    'route-request-', 'regroup-', 'reactions-', 'prox-convoy:'
  ] loop
    if left(_topic, length(v_prefix)) = v_prefix then
      begin
        return substring(_topic from length(v_prefix) + 1)::uuid;
      exception when others then
        return null;
      end;
    end if;
  end loop;
  return null;
end;
$$;
revoke execute on function public.convoy_id_from_topic(text) from public;
grant execute on function public.convoy_id_from_topic(text) to authenticated, service_role;

update public.convoy_members
   set current_lat = null, current_lng = null, current_speed = 0, top_speed = 0, distance_driven = 0, stationary_time = 0
 where current_lat is not null or current_lng is not null
    or coalesce(current_speed, 0) <> 0 or coalesce(top_speed, 0) <> 0
    or coalesce(distance_driven, 0) <> 0 or coalesce(stationary_time, 0) <> 0;

-- 2 -------------------------------------------------------------------------------------------------
create table if not exists public.country_tally (
  country smallint primary key check (country between 1 and 999),
  riders bigint not null default 0 check (riders >= 0)
);
alter table public.country_tally enable row level security;
revoke all on public.country_tally from public, anon, authenticated;

-- What's been counted so far carries over, then who it was goes.
do $$
begin
  if to_regclass('public.profile_countries') is not null then
    insert into public.country_tally (country, riders)
    select c.country, count(*) from public.profile_countries c group by c.country
    on conflict (country) do update set riders = public.country_tally.riders + excluded.riders;
    drop table public.profile_countries;
  end if;
end;
$$;

-- One more in _to, one fewer in _from (either may be null). Rationed by account; the ration says only that
-- an account asked, never which country.
create or replace function public.tally_country(_to integer, _from integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if _to is not null and (_to < 1 or _to > 999) then raise exception 'unknown country'; end if;
  if _from is not null and (_from < 1 or _from > 999) then raise exception 'unknown country'; end if;
  if _to is not distinct from _from then return; end if;
  if not public.check_rate_limit('tally_country', 6, 86400) then raise exception 'too many'; end if;
  if _from is not null then
    update public.country_tally set riders = greatest(riders - 1, 0) where country = _from;
  end if;
  if _to is not null then
    insert into public.country_tally (country, riders) values (_to, 1)
    on conflict (country) do update set riders = public.country_tally.riders + 1;
  end if;
end;
$$;
revoke all on function public.tally_country(integer, integer) from public, anon;
grant execute on function public.tally_country(integer, integer) to authenticated;

create or replace function public.profile_country_counts()
returns table (country integer, riders bigint)
language sql
stable
security definer
set search_path = public
as $$
  select t.country::integer, t.riders from public.country_tally t where t.riders > 0 order by 2 desc, 1;
$$;
revoke all on function public.profile_country_counts() from public, anon;
grant execute on function public.profile_country_counts() to authenticated;

-- An app that hasn't updated still sends its country by the old name: counted, kept by nobody.
create or replace function public.set_profile_country(_country integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if _country is not null then perform public.tally_country(_country, null); end if;
end;
$$;
revoke all on function public.set_profile_country(integer) from public, anon;
grant execute on function public.set_profile_country(integer) to authenticated;

-- 3 -------------------------------------------------------------------------------------------------
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('blacktop-discord-gone', '11 4 1 3 *', 'delete from public.discord_integrations');
  end if;
exception when others then
  raise notice 'pg_cron not available: old webhooks stay until each phone takes its own';
end;
$$;
