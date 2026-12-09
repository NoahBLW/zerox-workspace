-- Structural security checks, run with `supabase test db` (pgTAP).
-- Behavioural isolation tests with real accounts live in tests/isolation.test.ts.
begin;
create extension if not exists pgtap with schema extensions;

select plan(6);

select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity $$,
  'every table in the exposed public schema has row level security enabled'
);

select is_empty(
  $$ select table_name from information_schema.role_table_grants
     where table_schema = 'public' and grantee = 'anon' $$,
  'anonymous visitors have no table privileges in public'
);

select ok(
  not has_schema_privilege('authenticated', 'private', 'usage'),
  'signed-in users cannot use the private schema'
);

select ok(
  not has_column_privilege('authenticated', 'public.profiles', 'id', 'update'),
  'profile ids cannot be changed by users'
);

select ok(
  not has_table_privilege('authenticated', 'public.profiles', 'insert')
    and not has_table_privilege('authenticated', 'public.profiles', 'delete'),
  'users cannot insert or delete profile rows directly'
);

select ok(
  not has_function_privilege('anon', 'public.consume_rate_limit(text, integer, integer)', 'execute'),
  'anonymous visitors cannot call the rate limiter'
);

select * from finish();
rollback;
