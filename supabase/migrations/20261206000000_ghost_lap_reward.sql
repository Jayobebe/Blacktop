-- Ghost Lap (the arcade racer) pays RPM for SwitchBack like Hit Heavy and Petrol Head:
-- the same shared allowance (40 a day across the games, 5 a game, 15 for a best, 20 s apart).
create or replace function public.cw_arcade_reward(_game text, _best boolean) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare u uuid := auth.uid(); a public.cw_accounts%rowtype; earned integer; amount integer;
begin
  if u is null then raise exception 'Sign in required'; end if;
  if _game is null or _game not in('hit-heavy','petrol-head','ghost-lap') then raise exception 'Invalid game'; end if;
  insert into public.cw_accounts(user_id) values(u) on conflict do nothing;
  perform public.cw_daily_topup(u);
  select * into a from public.cw_accounts where user_id=u for update;
  earned := case when a.arcade_day = current_date then a.arcade_rpm else 0 end;
  if earned >= 40 or a.last_arcade_reward > now() - interval '20 seconds' then
    return jsonb_build_object('rpm',0,'balance',a.balance,'left',greatest(0,40-earned));
  end if;
  amount := least(40 - earned, case when coalesce(_best,false) then 15 else 5 end);
  update public.cw_accounts set balance=balance+amount, arcade_day=current_date, arcade_rpm=earned+amount, last_arcade_reward=now()
    where user_id=u returning balance into a.balance;
  return jsonb_build_object('rpm',amount,'balance',a.balance,'left',40-earned-amount);
end $$;
revoke all on function public.cw_arcade_reward(text,boolean) from public, anon;
grant execute on function public.cw_arcade_reward(text,boolean) to authenticated;
