-- Structural security checks, run with `supabase test db` (pgTAP).
-- Behavioural isolation tests with real accounts live in tests/isolation.test.ts.
begin;
create extension if not exists pgtap with schema extensions;

select plan(11);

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

select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') $$,
  'anonymous visitors cannot execute any function in public'
);

select ok(
  not has_column_privilege('authenticated', 'public.mail_accounts', 'user_id', 'update')
    and not has_column_privilege('authenticated', 'public.mail_accounts', 'id', 'update')
    and not has_column_privilege('authenticated', 'public.mail_messages', 'user_id', 'insert'),
  'mail rows cannot be given to another owner'
);

select ok(
  not has_column_privilege('authenticated', 'public.mail_messages', 'subject', 'update')
    and not has_column_privilege('authenticated', 'public.mail_messages', 'folder_id', 'update'),
  'stored message metadata is read-only for clients except flags'
);

select ok(
  not has_table_privilege('authenticated', 'private.mail_credentials', 'select'),
  'encrypted mail credentials are not readable through table privileges'
);

select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef
       and p.proname not in ('consume_rate_limit', 'mail_credentials_get', 'mail_credentials_set') $$,
  'only the reviewed functions run with elevated rights (security definer)'
);

select * from finish();
rollback;
