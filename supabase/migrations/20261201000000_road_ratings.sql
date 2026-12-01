-- Road ratings: how good a road is to ride, from the corner reports of riders who opt in
-- (Settings, Navigation, "Help rate roads"), shown to everyone on the map.
--
-- What's kept is a tally per small square of map (about 55 m): how many corners have been
-- rated there, the sum of their scores (the 0 to 100 of the ride's corner report), and the
-- sums of how far they turn and how tight they are. No account, no ride, no vehicle, no
-- speed, no direction of travel and no time: only the month the square was last added to.
-- The account is used only to bound how much it can send (the rate limiter's own row, as for
-- every limited function), never stored with any of it. The phone leaves out the start and
-- end of every ride before sending, so nobody's road home is among them, and a square is
-- only ever answered once it has three ratings.
--
-- Safe to run twice.

create table if not exists public.road_ratings(
  lat_i integer not null check (lat_i between -180000 and 180000),
  lng_i integer not null check (lng_i between -360000 and 360000),
  n integer not null default 0 check (n >= 0),
  score_sum bigint not null default 0,
  arc_sum bigint not null default 0,
  radius_sum bigint not null default 0,
  month date not null default date_trunc('month', now())::date,
  primary key (lat_i, lng_i));
create index if not exists road_ratings_lng on public.road_ratings(lng_i, lat_i);
alter table public.road_ratings enable row level security;
-- No policies: only the functions below read and write.
revoke all on public.road_ratings from public, anon, authenticated;

-- One ride's corners: [[lat_i, lng_i, score, arc, radius], ...], 300 at most. A square counts once a call.
create or replace function public.submit_road_ratings(_corners jsonb)
returns integer language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare
  done integer;
begin
  if auth.uid() is null then return 0; end if;
  if _corners is null or jsonb_typeof(_corners) <> 'array' or jsonb_array_length(_corners) > 300 then return 0; end if;
  -- More rides than anyone takes in a day.
  if not public.check_rate_limit('road_ratings', 12, 86400) then return 0; end if;
  -- Only lists of five numbers; checked first (materialized), so nothing else ever reaches a cast.
  with lists as materialized (
    select c from jsonb_array_elements(_corners) c
    where case when jsonb_typeof(c) <> 'array' then false
               when jsonb_array_length(c) <> 5 then false
               else not exists (select 1 from jsonb_array_elements(c) v where jsonb_typeof(v) <> 'number') end
  ), nums as materialized (
    select (c->>0)::numeric as a, (c->>1)::numeric as o, (c->>2)::numeric as s, (c->>3)::numeric as d, (c->>4)::numeric as r from lists
  ), given as (
    select distinct on (round(a), round(o)) round(a)::integer as lat_i, round(o)::integer as lng_i, round(s)::integer as score, round(d)::integer as arc, round(r)::integer as radius
    from nums
    where a between -180000 and 180000 and o between -360000 and 360000 and s between 0 and 100 and d between 25 and 720 and r between 10 and 1000
    order by round(a), round(o), s
  ), put as (
    insert into public.road_ratings as r (lat_i, lng_i, n, score_sum, arc_sum, radius_sum)
    select lat_i, lng_i, 1, score, arc, radius from given
    on conflict (lat_i, lng_i) do update set
      n = r.n + 1,
      score_sum = r.score_sum + excluded.score_sum,
      arc_sum = r.arc_sum + excluded.arc_sum,
      radius_sum = r.radius_sum + excluded.radius_sum,
      month = excluded.month
    returning 1
  )
  select count(*)::integer into done from put;
  return done;
end $function$;
revoke all on function public.submit_road_ratings(jsonb) from public, anon;
grant execute on function public.submit_road_ratings(jsonb) to authenticated;

-- The rated squares in a box half a degree across at most, best known first.
create or replace function public.road_ratings_in_bbox(_west double precision, _south double precision, _east double precision, _north double precision)
returns table(lat_i integer, lng_i integer, n integer, score integer, arc integer, radius integer)
language sql stable security definer set search_path to 'public','pg_temp' as $function$
  select r.lat_i, r.lng_i, r.n, round(r.score_sum::numeric / r.n)::integer, round(r.arc_sum::numeric / r.n)::integer, round(r.radius_sum::numeric / r.n)::integer
  from public.road_ratings r
  where _north - _south between 0 and 0.5 and _east - _west between 0 and 0.5
    and r.lat_i between floor(_south * 2000)::integer and floor(_north * 2000)::integer
    and r.lng_i between floor(_west * 2000)::integer and floor(_east * 2000)::integer
    and r.n >= 3
  order by r.n desc
  limit 3000
$function$;
revoke all on function public.road_ratings_in_bbox(double precision, double precision, double precision, double precision) from public, anon;
grant execute on function public.road_ratings_in_bbox(double precision, double precision, double precision, double precision) to authenticated;

-- Areas a tenth of a degree across (the map further out), in a box eight degrees across at most: how many
-- rated corners, and their mean score. An area is answered once it has ten.
create or replace function public.road_areas_in_bbox(_west double precision, _south double precision, _east double precision, _north double precision)
returns table(row_i integer, col_i integer, corners integer, score integer)
language sql stable security definer set search_path to 'public','pg_temp' as $function$
  select floor(r.lat_i / 200.0)::integer, floor(r.lng_i / 200.0)::integer, count(*)::integer, round(sum(r.score_sum)::numeric / sum(r.n))::integer
  from public.road_ratings r
  where _north - _south between 0 and 8 and _east - _west between 0 and 8
    and r.lat_i between floor(_south * 2000)::integer and floor(_north * 2000)::integer
    and r.lng_i between floor(_west * 2000)::integer and floor(_east * 2000)::integer
    and r.n >= 3
  group by 1, 2
  having count(*) >= 10
  limit 2000
$function$;
revoke all on function public.road_areas_in_bbox(double precision, double precision, double precision, double precision) from public, anon;
grant execute on function public.road_areas_in_bbox(double precision, double precision, double precision, double precision) to authenticated;

-- Monthly: squares nobody has ridden for two years go, so a road that has changed is rated afresh.
do $$
begin
  perform cron.schedule('blacktop-road-ratings-cleanup', '41 3 2 * *', $q$delete from public.road_ratings where month < (now() - interval '2 years')::date$q$);
exception when others then
  raise notice 'pg_cron not available: road ratings will not be tidied automatically';
end;
$$;
