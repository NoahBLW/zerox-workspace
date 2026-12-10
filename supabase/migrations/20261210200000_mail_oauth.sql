-- Mail accounts reached through a provider API (Gmail API, Microsoft Graph) with OAuth.
--
-- Such accounts have no IMAP/SMTP settings and their messages have no IMAP UID:
-- they are identified by the provider's own id (remote_id). Folders keep the
-- provider's folder or label id and an opaque sync position. OAuth tokens are
-- stored like passwords: encrypted by the application, in private.mail_credentials.

alter table public.mail_accounts
  add constraint mail_accounts_oauth_providers check (auth_method = 'password' or provider in ('gmail', 'outlook'));

alter table public.mail_folders
  add column remote_id text check (remote_id is null or char_length(remote_id) between 1 and 512),
  add column sync_token text check (sync_token is null or char_length(sync_token) between 1 and 512);

alter table public.mail_messages
  alter column uid drop not null,
  add column remote_id text check (remote_id is null or char_length(remote_id) between 1 and 512),
  -- Exactly one identity: an IMAP UID or a provider id.
  add constraint mail_messages_one_identity check (num_nonnulls(uid, remote_id) = 1),
  add constraint mail_messages_folder_remote_id unique (folder_id, remote_id);

-- Encrypted OAuth token sets are larger than passwords (Microsoft access tokens are a few kilobytes).
alter table private.mail_credentials drop constraint mail_credentials_payload_check;
alter table private.mail_credentials
  add constraint mail_credentials_payload_check check (char_length(payload) between 1 and 16384);

grant insert (remote_id, sync_token) on table public.mail_folders to authenticated;
grant update (remote_id, sync_token) on table public.mail_folders to authenticated;
grant insert (remote_id) on table public.mail_messages to authenticated;

-- Bulk helpers for API accounts. SECURITY INVOKER, like the IMAP ones: RLS and column grants apply.
create function public.mail_apply_remote_flags(p_folder_id uuid, p_flags jsonb)
returns integer
language sql
set search_path = ''
as $$
  with changes as (
    select f ->> 'remoteId' as remote_id,
      (f ->> 'seen')::boolean as seen,
      (f ->> 'flagged')::boolean as flagged,
      (f ->> 'draft')::boolean as draft
    from jsonb_array_elements(p_flags) f
  ), updated as (
    update public.mail_messages m
    set is_seen = c.seen, is_flagged = c.flagged, is_draft = c.draft
    from changes c
    where m.folder_id = p_folder_id
      and m.remote_id = c.remote_id
      and (m.is_seen, m.is_flagged, m.is_draft) is distinct from (c.seen, c.flagged, c.draft)
    returning 1
  )
  select count(*)::integer from updated;
$$;

-- Removes stored messages received since p_since that the provider no longer lists in the folder.
create function public.mail_prune_remote(p_folder_id uuid, p_since timestamptz, p_existing text[])
returns integer
language sql
set search_path = ''
as $$
  with removed as (
    delete from public.mail_messages
    where folder_id = p_folder_id
      and remote_id is not null
      and received_at >= p_since
      and not (remote_id = any (p_existing))
    returning 1
  )
  select count(*)::integer from removed;
$$;

revoke execute on function public.mail_apply_remote_flags(uuid, jsonb) from public, anon;
revoke execute on function public.mail_prune_remote(uuid, timestamptz, text[]) from public, anon;
grant execute on function public.mail_apply_remote_flags(uuid, jsonb) to authenticated;
grant execute on function public.mail_prune_remote(uuid, timestamptz, text[]) to authenticated;
