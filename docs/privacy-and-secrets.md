# Privacy and secrets in this repository

This repository is public. It may contain **only** source code, documentation, database schemas, public assets and synthetic test data. A `.gitignore` is the first line of defence, not the only one.

## Never commit

Personal e-mail addresses · mail content · chat histories · OAuth tokens · credentials · API keys · app-specific passwords · private keys · session data · device pairing tokens · database exports · private documents · personal workspace data · logs with personal information · local configuration containing secrets.

## Layers of protection

| Layer             | When                        | What it checks                                                                                                                                     |
| ----------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.gitignore`      | always                      | Env files (except `.env.example`), keys, certificates, databases, dumps, exports, mail files, logs, `.vercel`, `.supabase`, companion runtime data |
| `pre-commit` hook | every commit                | `scripts/privacy-check.mjs --staged` on the **staged** content, then `gitleaks git --pre-commit --staged`                                          |
| `pre-push` hook   | every push                  | gitleaks over the commits being pushed, privacy check of commit metadata (author e-mails must be noreply), privacy check of all tracked files      |
| CI                | every push and pull request | gitleaks over the full history, privacy check of all tracked files and of pull-request commit metadata                                             |

The privacy check blocks:

- forbidden file types (env files, keys, databases, dumps, exports, mail files, logs),
- files over 3 MB,
- e-mail addresses outside the reserved example domains (`example.com`, `.test`, `.invalid`, …) and GitHub noreply addresses,
- absolute home-directory paths, which leak local usernames,
- any term from a local, private denylist in `.git/info/private-denylist` (never committed, never printed in findings).

The hooks fail closed: without gitleaks installed, commits and pushes are blocked.

## Test and demo data

Only synthetic data: `example.com` addresses, invented names, generated content. Production data is never exported into fixtures or seeds.

Mail tests and screenshots use a local GreenMail server in Docker with throwaway mailboxes at `.test` addresses, created per test and never connected to a real provider. Google and Microsoft sign-in is tested against a local fake of their OAuth endpoints and mail APIs (`packages/integrations/src/mail/testing`) with invented mailboxes and placeholder client ids; no real OAuth client or token is used in tests. The development credentials key is random per machine and lives only in the git-ignored `apps/web/.env.local`.

## Mail data in the running app

What the app keeps, and why, is described in [architecture › Mail](architecture.md#mail): message metadata and a short preview, never bodies or attachments; app-specific passwords and OAuth tokens encrypted with a server key that is not in the database; nothing sent to AI providers. Server logs record error codes only — never addresses, subjects or server responses.

## If a secret was ever pushed

Treat it as compromised. **Rotate it first** (revoke the key, issue a new one), then remove it from history. A later commit that deletes the secret does not un-publish it: clones, forks, caches and the Git object store still contain it.

## Rules for AI-assisted development

The same rules apply to coding agents and are recorded in [`CLAUDE.md`](../CLAUDE.md): inspect staged files before every commit, never write real personal data into code, tests, fixtures or docs, and never weaken or bypass the hooks.
