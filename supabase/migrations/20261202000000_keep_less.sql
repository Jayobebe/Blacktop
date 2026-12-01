-- Less kept on the server. Nothing here changes what the app can do.
--
-- 1. push_subscriptions.user_agent: the browser's name and version were stored with every device and
--    nothing has ever read them. Emptied, and the app no longer sends them.
-- 2. push_reminders: what a reminder says now stays on the phone (the server has an id that means nothing
--    and a time). The words already here for ones already sent go now, and sent ones two days after
--    (they were kept 90 days).
-- 3. world_locations: the globe has only ever been told whole degrees, so whole degrees are all that's kept.
-- 4. edge_rate_limits: a row an account per limited feature stayed for good, with when it was last used.
--    None is looked at after its window (a day at most): gone after two days.
--
-- Safe to run twice.

update public.push_subscriptions set user_agent = null where user_agent is not null;

update public.push_reminders set title = '', body = '', url = null where sent_at is not null;
delete from public.push_reminders where sent_at is not null and sent_at < now() - interval '2 days';

update public.world_locations set lat = round(lat), lng = round(lng) where lat <> round(lat) or lng <> round(lng);
-- Whatever an app that hasn't updated sends is rounded as it arrives.
create or replace function public.world_locations_whole_degrees()
returns trigger language plpgsql set search_path to 'public','pg_temp' as $function$
begin
  new.lat := round(new.lat);
  new.lng := round(new.lng);
  return new;
end $function$;
drop trigger if exists world_locations_whole_degrees on public.world_locations;
create trigger world_locations_whole_degrees before insert or update on public.world_locations
  for each row execute function public.world_locations_whole_degrees();

delete from public.edge_rate_limits where window_start < now() - interval '2 days';

do $$
begin
  perform cron.schedule('blacktop-keep-less', '23 4 * * *', $q$
    delete from public.edge_rate_limits where window_start < now() - interval '2 days';
    delete from public.push_reminders where sent_at is not null and sent_at < now() - interval '2 days';
  $q$);
exception when others then
  raise notice 'pg_cron not available: these are only tidied now';
end;
$$;
