-- Run against a disposable database with auth.users/auth.uid, the invite tables
-- (docs/sql_invite_system.sql), the portfolio and signup-code migrations, and
-- 20261202000100_invite_code_write_guard.sql installed. Synthetic users only.
-- Every step rolls back. Any failed expectation raises and stops the run.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id) values
  ('00000000-0000-4000-8000-0000000000a1'),  -- uninvited user trying to self-invite
  ('00000000-0000-4000-8000-0000000000b2'),  -- user who redeems a real code
  ('00000000-0000-4000-8000-0000000000c3'),  -- invited user whose app keeps syncing
  ('00000000-0000-4000-8000-0000000000d4');  -- new account redeemed before any portfolio row exists
insert into public.codes(code, type, max_uses, is_active, expires_at)
  values ('LOCAL-TEST-01', 'invite', 5, true, now() + interval '1 day');
insert into public.user_portfolios(user_id, stocks, invited_by_code)
  values ('00000000-0000-4000-8000-0000000000c3', '{"investing":[],"watching":[],"sold":[]}', 'LEGIT-C3');

set local role authenticated;

-- 1. An uninvited user cannot mark their own row as invited (insert, upsert, update).
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a1', true);
do $$
begin
  begin
    insert into public.user_portfolios(user_id, stocks, invited_by_code)
      values (auth.uid(), '{"investing":[],"watching":[],"sold":[]}', 'SELF-MADE');
    raise exception 'self insert with invited_by_code accepted';
  exception when insufficient_privilege then null; end;

  -- A normal first sync without the column creates the row.
  insert into public.user_portfolios(user_id, stocks) values (auth.uid(), '{"investing":[],"watching":[],"sold":[]}');

  begin
    insert into public.user_portfolios(user_id, stocks, invited_by_code)
      values (auth.uid(), '{"investing":[],"watching":[],"sold":[]}', 'SELF-MADE')
      on conflict (user_id) do update set invited_by_code = excluded.invited_by_code;
    raise exception 'self upsert of invited_by_code accepted';
  exception when insufficient_privilege then null; end;

  begin
    update public.user_portfolios set invited_by_code = 'SELF-MADE-2' where user_id = auth.uid();
    raise exception 'self update of invited_by_code accepted';
  exception when insufficient_privilege then null; end;

  -- ON CONFLICT DO NOTHING must not sneak a value in either.
  delete from public.user_portfolios where user_id = auth.uid();
  begin
    insert into public.user_portfolios(user_id, stocks, invited_by_code)
      values (auth.uid(), '{}', 'SELF-MADE-3') on conflict (user_id) do nothing;
    raise exception 'self insert after delete accepted';
  exception when insufficient_privilege then null; end;

  if exists (select 1 from public.user_portfolios where user_id = auth.uid() and invited_by_code is not null) then
    raise exception 'uninvited row carries invited_by_code';
  end if;
end $$;

-- 2. An invited user's normal portfolio writes keep working.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000c3', true);
do $$
declare
  v_saved timestamptz;
  v_status text;
begin
  -- supabase-js upsert without the column (src/lib/portfolioSync.ts legacy path)
  insert into public.user_portfolios(user_id, stocks, daily_snapshots, portfolio_history, updated_at)
    values (auth.uid(), '{"investing":[{"symbol":"AAPL"}],"watching":[],"sold":[]}', '[]', '[]', now())
    on conflict (user_id) do update set stocks = excluded.stocks, daily_snapshots = excluded.daily_snapshots,
      portfolio_history = excluded.portfolio_history, updated_at = excluded.updated_at;
  -- upsert that re-sends the row's existing invitation value
  insert into public.user_portfolios(user_id, stocks, invited_by_code)
    values (auth.uid(), '{"investing":[{"symbol":"MSFT"}],"watching":[],"sold":[]}', 'LEGIT-C3')
    on conflict (user_id) do update set stocks = excluded.stocks, invited_by_code = excluded.invited_by_code;
  -- plain update of other columns, and an update that sets the same value
  update public.user_portfolios set stocks = '{"investing":[],"watching":[{"symbol":"NVDA"}],"sold":[]}' where user_id = auth.uid();
  update public.user_portfolios set invited_by_code = 'LEGIT-C3' where user_id = auth.uid();
  -- CAS save path used by the logged-in sync (save_user_portfolio_if_current_v2)
  select updated_at into v_saved from public.user_portfolios where user_id = auth.uid();
  select save_status into v_status from public.save_user_portfolio_if_current_v2(
    auth.uid(), '{"investing":[],"watching":[],"sold":[{"symbol":"TSLA"}]}', '[]', '[]', v_saved);
  if v_status <> 'ok' then raise exception 'CAS save failed: %', v_status; end if;
  if (select invited_by_code from public.user_portfolios where user_id = auth.uid()) <> 'LEGIT-C3' then
    raise exception 'normal sync changed invited_by_code';
  end if;

  -- The invited user still cannot swap or clear the code.
  begin
    update public.user_portfolios set invited_by_code = 'OTHER' where user_id = auth.uid();
    raise exception 'invited user swapped invited_by_code';
  exception when insufficient_privilege then null; end;
  begin
    update public.user_portfolios set invited_by_code = null where user_id = auth.uid();
    raise exception 'invited user cleared invited_by_code';
  exception when insufficient_privilege then null; end;
end $$;

-- 3. First-time CAS insert (no row yet) still works for a brand-new user.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b2', true);
do $$
declare v_status text;
begin
  select save_status into v_status from public.save_user_portfolio_if_current_v2(
    auth.uid(), '{"investing":[],"watching":[],"sold":[]}', '[]', '[]', null);
  if v_status <> 'ok' then raise exception 'first CAS insert failed: %', v_status; end if;
  if has_function_privilege('authenticated', 'public.apply_signup_code(text,uuid)', 'EXECUTE') then
    raise exception 'browser role can run apply_signup_code';
  end if;
end $$;

-- 4. The server path (service_role → apply_signup_code) still records the invitation.
reset role;
set local role service_role;
do $$
declare v_result jsonb;
begin
  v_result := public.apply_signup_code('local-test-01', '00000000-0000-4000-8000-0000000000b2');
  if (v_result->>'applied') is distinct from 'true' then raise exception 'apply_signup_code failed: %', v_result; end if;
  if (select invited_by_code from public.user_portfolios where user_id = '00000000-0000-4000-8000-0000000000b2') <> 'LOCAL-TEST-01' then
    raise exception 'apply_signup_code did not record the invitation';
  end if;
  -- idempotent retry after a lost response
  v_result := public.apply_signup_code('LOCAL-TEST-01', '00000000-0000-4000-8000-0000000000b2');
  if (v_result->>'applied') is distinct from 'true' then raise exception 'idempotent retry failed: %', v_result; end if;
  -- new account with no portfolio row yet: the function creates it
  v_result := public.apply_signup_code('LOCAL-TEST-01', '00000000-0000-4000-8000-0000000000d4');
  if (v_result->>'applied') is distinct from 'true' then raise exception 'new-row signup failed: %', v_result; end if;
  if (select invited_by_code from public.user_portfolios where user_id = '00000000-0000-4000-8000-0000000000d4') <> 'LOCAL-TEST-01' then
    raise exception 'new-row signup did not record the invitation';
  end if;
end $$;

-- 5. After redemption the browser role still cannot change the server-written code.
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b2', true);
do $$
begin
  update public.user_portfolios set stocks = '{"investing":[],"watching":[],"sold":[]}' where user_id = auth.uid();
  begin
    update public.user_portfolios set invited_by_code = 'SELF-MADE' where user_id = auth.uid();
    raise exception 'redeemed code overwritten by browser role';
  exception when insufficient_privilege then null; end;
end $$;

-- 6. Catalog: trigger installed and enabled, function not callable by browser roles.
reset role;
do $$
begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.user_portfolios'::regclass
      and tgname = 'user_portfolios_invitation_guard' and tgenabled = 'O') then
    raise exception 'guard trigger missing or disabled';
  end if;
  if has_function_privilege('authenticated', 'public.guard_user_portfolio_invitation()', 'EXECUTE')
    or has_function_privilege('anon', 'public.guard_user_portfolio_invitation()', 'EXECUTE') then
    raise exception 'guard function directly executable by browser roles';
  end if;
end $$;
select 'invite_code_write_guard: all expectations passed' as result;
rollback;
