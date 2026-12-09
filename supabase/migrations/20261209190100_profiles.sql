-- Profiles: one row per account, holding the personal workspace settings.
--
-- Tenant isolation: the tenant is the user. Every row belongs to exactly one
-- account (`id = auth.uid()`), enforced by Row Level Security below and again
-- in server code. Rows are created by a trigger when an account is created and
-- removed by cascade when it is deleted, so clients never insert or delete.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text
    check (display_name is null or char_length(display_name) between 1 and 80),
  workspace_name text
    check (workspace_name is null or char_length(workspace_name) between 1 and 80),
  -- null means "follow the browser language"
  locale text check (locale in ('en', 'de')),
  theme text not null default 'system' check (theme in ('system', 'light', 'dark')),
  accent text not null default 'blue'
    check (accent in ('blue', 'purple', 'pink', 'red', 'orange', 'green', 'graphite')),
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is 'Personal workspace settings, one row per account. Owner-only access via RLS.';

alter table public.profiles enable row level security;

-- Least privilege: anonymous visitors get nothing. Signed-in users may read rows
-- and change only the columns they own the meaning of — never id or timestamps.
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (display_name, workspace_name, locale, theme, accent, onboarding_completed_at)
  on table public.profiles to authenticated;

-- `(select auth.uid())` is evaluated once per statement instead of once per row.
create policy "Owners can read their profile"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "Owners can update their profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- Create the profile together with the account.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();
