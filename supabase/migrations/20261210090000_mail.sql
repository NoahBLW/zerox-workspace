-- Mail: accounts, folders and message metadata.
--
-- What is stored: account settings, folder sync state and per-message metadata
-- (sender, subject, date, a short text preview, flags). Message bodies and
-- attachments are NOT stored; they are fetched from the mail server when a
-- message is opened. Credentials are encrypted by the application before they
-- reach the database and live in the non-exposed `private` schema.
--
-- Isolation: every row carries user_id; RLS limits access to the owner, and
-- composite foreign keys make it impossible to attach a message to a folder or
-- account of another person, even for the owner's own requests.

create table public.mail_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider text not null check (provider in ('icloud', 'imap', 'gmail', 'outlook')),
  auth_method text not null default 'password' check (auth_method in ('password', 'oauth')),
  email_address text not null check (char_length(email_address) between 3 and 254),
  display_name text check (display_name is null or char_length(display_name) between 1 and 80),
  sender_name text check (sender_name is null or char_length(sender_name) between 1 and 80),
  username text check (username is null or char_length(username) between 1 and 254),
  imap_host text check (imap_host is null or char_length(imap_host) between 1 and 253),
  -- Encrypted mail ports only. 3993/3465 are the local GreenMail test server's; the app's network guard
  -- refuses them (and every loopback address) outside development and CI.
  imap_port integer check (imap_port is null or imap_port in (993, 143, 3993)),
  smtp_host text check (smtp_host is null or char_length(smtp_host) between 1 and 253),
  smtp_port integer check (smtp_port is null or smtp_port in (465, 587, 3465)),
  saves_sent boolean not null default false,
  status text not null default 'active' check (status in ('active', 'error')),
  last_error text check (last_error is null or char_length(last_error) <= 64),
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, email_address)
);

create table public.mail_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  account_id uuid not null,
  path text not null check (char_length(path) between 1 and 512),
  name text not null check (char_length(name) between 1 and 256),
  role text check (role in ('inbox', 'sent', 'drafts', 'archive', 'trash', 'junk')),
  uid_validity bigint,
  uid_next bigint,
  -- MODSEQ is a 63-bit value; text keeps it exact through JSON, where numbers lose precision above 2^53.
  highest_modseq text check (highest_modseq is null or highest_modseq ~ '^[0-9]{1,20}$'),
  -- True once every older message of the folder has been synced (history is fetched in batches).
  history_complete boolean not null default false,
  last_synced_at timestamptz,
  unique (account_id, path),
  unique (id, account_id, user_id),
  foreign key (account_id, user_id) references public.mail_accounts (id, user_id) on delete cascade
);

create table public.mail_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  account_id uuid not null,
  folder_id uuid not null,
  uid bigint not null check (uid > 0),
  message_id text check (message_id is null or char_length(message_id) <= 998),
  thread_key text check (thread_key is null or char_length(thread_key) <= 998),
  in_reply_to text check (in_reply_to is null or char_length(in_reply_to) <= 998),
  subject text check (subject is null or char_length(subject) <= 998),
  from_name text check (from_name is null or char_length(from_name) <= 256),
  from_address text check (from_address is null or char_length(from_address) <= 254),
  to_addresses jsonb not null default '[]'::jsonb check (jsonb_typeof(to_addresses) = 'array'),
  cc_addresses jsonb not null default '[]'::jsonb check (jsonb_typeof(cc_addresses) = 'array'),
  sent_at timestamptz,
  received_at timestamptz not null,
  snippet text check (snippet is null or char_length(snippet) <= 300),
  is_seen boolean not null default false,
  is_flagged boolean not null default false,
  is_answered boolean not null default false,
  is_draft boolean not null default false,
  has_attachments boolean not null default false,
  size_bytes integer check (size_bytes is null or size_bytes >= 0),
  -- Full-text search over what is stored; 'simple' works for every language.
  search tsvector generated always as (
    to_tsvector(
      'simple',
      coalesce(subject, '') || ' ' || coalesce(from_name, '') || ' ' || coalesce(from_address, '') || ' ' ||
        coalesce(snippet, '')
    )
  ) stored,
  unique (folder_id, uid),
  foreign key (folder_id, account_id, user_id) references public.mail_folders (id, account_id, user_id) on delete cascade
);

create index mail_messages_user_received on public.mail_messages (user_id, received_at desc);
create index mail_messages_folder_received on public.mail_messages (folder_id, received_at desc);
create index mail_messages_thread on public.mail_messages (user_id, thread_key);
create index mail_messages_flagged on public.mail_messages (user_id, received_at desc) where is_flagged;
create index mail_messages_search on public.mail_messages using gin (search);
create index mail_folders_account on public.mail_folders (account_id);

create trigger mail_accounts_set_updated_at
  before update on public.mail_accounts
  for each row execute function private.set_updated_at();

-- Row Level Security: owners only.
alter table public.mail_accounts enable row level security;
alter table public.mail_folders enable row level security;
alter table public.mail_messages enable row level security;

create policy "Owners manage their mail accounts" on public.mail_accounts
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Owners manage their mail folders" on public.mail_folders
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Owners manage their mail messages" on public.mail_messages
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Least privilege: nothing for anonymous visitors; ids, owners and timestamps are never client-writable.
revoke all on table public.mail_accounts, public.mail_folders, public.mail_messages from anon, authenticated;

grant select, delete on table public.mail_accounts to authenticated;
grant insert (provider, auth_method, email_address, display_name, sender_name, username, imap_host, imap_port, smtp_host, smtp_port, saves_sent)
  on table public.mail_accounts to authenticated;
grant update (display_name, sender_name, username, imap_host, imap_port, smtp_host, smtp_port, saves_sent, status, last_error, last_synced_at)
  on table public.mail_accounts to authenticated;

grant select, delete on table public.mail_folders to authenticated;
grant insert (account_id, path, name, role, uid_validity, uid_next, highest_modseq, history_complete, last_synced_at)
  on table public.mail_folders to authenticated;
grant update (name, role, uid_validity, uid_next, highest_modseq, history_complete, last_synced_at)
  on table public.mail_folders to authenticated;

grant select, delete on table public.mail_messages to authenticated;
grant insert (
  account_id, folder_id, uid, message_id, thread_key, in_reply_to, subject, from_name, from_address, to_addresses,
  cc_addresses, sent_at, received_at, snippet, is_seen, is_flagged, is_answered, is_draft, has_attachments, size_bytes
) on table public.mail_messages to authenticated;
grant update (is_seen, is_flagged, is_answered, is_draft) on table public.mail_messages to authenticated;

-- Credentials: encrypted by the app (AES-256-GCM, key outside the database), stored where the Data API
-- cannot reach them, and readable only through owner-checked functions.
create table private.mail_credentials (
  account_id uuid primary key references public.mail_accounts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  payload text not null check (char_length(payload) between 1 and 8192),
  updated_at timestamptz not null default now()
);

create function public.mail_credentials_get(p_account_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select c.payload
  from private.mail_credentials c
  join public.mail_accounts a on a.id = c.account_id
  where c.account_id = p_account_id
    and a.user_id = (select auth.uid());
$$;

create function public.mail_credentials_set(p_account_id uuid, p_payload text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.mail_accounts where id = p_account_id and user_id = (select auth.uid())
  ) then
    raise exception 'mail account not found' using errcode = '42501';
  end if;
  insert into private.mail_credentials (account_id, user_id, payload)
  values (p_account_id, (select auth.uid()), p_payload)
  on conflict (account_id) do update set payload = excluded.payload, updated_at = now();
end;
$$;

revoke execute on function public.mail_credentials_get(uuid) from public, anon;
revoke execute on function public.mail_credentials_set(uuid, text) from public, anon;
grant execute on function public.mail_credentials_get(uuid) to authenticated;
grant execute on function public.mail_credentials_set(uuid, text) to authenticated;

-- Bulk helpers for sync. SECURITY INVOKER (the default): they run as the caller, so RLS and the
-- column grants above still decide what they may touch.
create function public.mail_apply_flags(p_folder_id uuid, p_flags jsonb)
returns integer
language sql
set search_path = ''
as $$
  with changes as (
    select (f ->> 'uid')::bigint as uid,
      (f ->> 'seen')::boolean as seen,
      (f ->> 'flagged')::boolean as flagged,
      (f ->> 'answered')::boolean as answered,
      (f ->> 'draft')::boolean as draft
    from jsonb_array_elements(p_flags) f
  ), updated as (
    update public.mail_messages m
    set is_seen = c.seen, is_flagged = c.flagged, is_answered = c.answered, is_draft = c.draft
    from changes c
    where m.folder_id = p_folder_id
      and m.uid = c.uid
      and (m.is_seen, m.is_flagged, m.is_answered, m.is_draft) is distinct from (c.seen, c.flagged, c.answered, c.draft)
    returning 1
  )
  select count(*)::integer from updated;
$$;

create function public.mail_prune_folder(p_folder_id uuid, p_min_uid bigint, p_max_uid bigint, p_existing bigint[])
returns integer
language sql
set search_path = ''
as $$
  with removed as (
    delete from public.mail_messages
    where folder_id = p_folder_id
      and uid between p_min_uid and p_max_uid
      and not (uid = any (p_existing))
    returning 1
  )
  select count(*)::integer from removed;
$$;

create function public.mail_folder_counts()
returns table (folder_id uuid, unread bigint, total bigint)
language sql
stable
set search_path = ''
as $$
  select m.folder_id, count(*) filter (where not m.is_seen), count(*)
  from public.mail_messages m
  group by m.folder_id;
$$;

revoke execute on function public.mail_apply_flags(uuid, jsonb) from public, anon;
revoke execute on function public.mail_prune_folder(uuid, bigint, bigint, bigint[]) from public, anon;
revoke execute on function public.mail_folder_counts() from public, anon;
grant execute on function public.mail_apply_flags(uuid, jsonb) to authenticated;
grant execute on function public.mail_prune_folder(uuid, bigint, bigint, bigint[]) to authenticated;
grant execute on function public.mail_folder_counts() to authenticated;
