-- Per-account rate limiting for expensive or sensitive operations
-- (data export, account deletion, settings writes).
--
-- Serverless functions keep no memory between requests, so counters live in
-- the database. Sign-in, sign-up and e-mail sending are rate-limited by
-- Supabase Auth itself.

create table private.rate_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null check (char_length(action) between 1 and 64),
  window_start timestamptz not null,
  count integer not null check (count >= 0),
  primary key (user_id, action)
);

-- Fixed-window counter for the calling account. Returns true while the call is
-- within the limit. Counts only the caller's own actions; it cannot read or
-- reset anyone else's counters.
create function public.consume_rate_limit(p_action text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_now timestamptz := now();
  v_count integer;
begin
  if v_user is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_limit < 1 or p_window_seconds < 1 or p_action is null or char_length(p_action) not between 1 and 64 then
    raise exception 'invalid rate limit arguments' using errcode = '22023';
  end if;

  insert into private.rate_limits as r (user_id, action, window_start, count)
  values (v_user, p_action, v_now, 1)
  on conflict (user_id, action) do update
    set window_start = case
          when r.window_start <= v_now - make_interval(secs => p_window_seconds) then v_now
          else r.window_start
        end,
        count = case
          when r.window_start <= v_now - make_interval(secs => p_window_seconds) then 1
          else r.count + 1
        end
  returning count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke execute on function public.consume_rate_limit(text, integer, integer) from public, anon;
grant execute on function public.consume_rate_limit(text, integer, integer) to authenticated;
