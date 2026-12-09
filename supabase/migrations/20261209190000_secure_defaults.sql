-- Secure defaults for everything created after this migration.
--
-- Supabase grants all privileges on new tables and functions in `public` to the
-- `anon` and `authenticated` roles. Row Level Security still protects rows, but
-- least privilege means no role gets access it was not explicitly given:
-- every later migration grants exactly what each table needs.

alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;

-- PostgreSQL grants EXECUTE on new functions to PUBLIC globally; that grant can only be
-- revoked globally, while the Supabase grants to anon/authenticated are per schema.
alter default privileges for role postgres
  revoke execute on functions from public;

alter default privileges for role postgres in schema public
  revoke execute on functions from anon, authenticated;

-- Internal tables live in `private`, which the Data API (PostgREST) does not expose.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Shared trigger function: keeps `updated_at` truthful regardless of what a client sends.
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
