# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the project uses [Semantic Versioning](https://semver.org/) from 1.0.

## [Unreleased]

## [0.3.1] — 2026-12-10 — Phase 3, part 2: Gmail and Outlook with Google and Microsoft sign-in

### Added

- Sign in with Google for Gmail (Gmail API, scope `gmail.modify`) and with Microsoft for Outlook.com, Hotmail and Microsoft 365 (Microsoft Graph, delegated `Mail.ReadWrite`, `Mail.Send`, `User.Read`). Authorization code flow with PKCE and a sealed, short-lived state cookie; tokens are exchanged and refreshed on the server and stored encrypted like passwords. Gmail keeps the app-password route as an alternative.
- Gmail labels and Outlook folders (also nested ones) in the sidebar; incremental sync through Gmail's history and Graph's change times; reading, attachments, flags, archive, trash, Move To, replies and drafts through the APIs.
- Settings › Mail Accounts shows how an account is connected and offers **Sign In Again** when a provider no longer accepts the sign-in; removing a Google account revokes the grant.
- Operator guide for creating the Google Cloud OAuth client and the Microsoft Entra app registration, including Google's verification rules for restricted scopes.
- Tests: OAuth, Gmail and Graph adapters against a local fake of both providers (PKCE, wrong secrets, missing scopes, token refresh, history expiry, immutable ids); database checks for the new columns and functions; end-to-end tests of both sign-ins in the browser, including a refused consent.

### Fixed

- Gmail messages appeared twice in conversations, Flagged and search across mailboxes, because Gmail lists them in the Inbox and in All Mail. Views across folders now show each message once (also for Gmail over IMAP).

## [0.3.0] — 2026-12-10 — Phase 3, part 1: Mail with iCloud and IMAP

Phase 3 is in progress: IMAP accounts work end to end; Gmail sign-in with Google and Outlook follow.

### Added

- Mail accounts over IMAP/SMTP: iCloud Mail (also with custom domains, detected by MX records), Gmail with an app password, and any provider with encrypted IMAP and SMTP. Settings are detected from the address (known providers, MX and SRV records) and can be edited; the connection is tested with the real servers before anything is stored.
- Step-by-step instructions for app-specific passwords in the account assistant; the app never asks for an Apple Account password.
- Unified inbox in three columns (mailboxes in the sidebar, message list, reader) that becomes one pane at a time on narrow windows; All Inboxes, Flagged and every folder of every account.
- Reading with conversations (Message-ID/References), plain text and HTML mail, attachments as downloads, read status, flags, Archive, Move to Trash and Move To with Undo, and replies, Reply All, forwarding and drafts in the composer (plain text, attachments up to 4 MB).
- Search by prefix over sender, subject and preview, across all mailboxes or the current one.
- Bounded, incremental sync (UIDVALIDITY, UIDNEXT, CONDSTORE) on open, every three minutes while the app is visible, and on request; older mail loads in batches.
- Settings › Mail Accounts: check a connection, update the password or sender name, remove an account (mail on the provider's servers is not touched). A mail step in the setup assistant.
- Security: credentials encrypted with AES-256-GCM and an application key outside the database, bound to their account; SSRF protection for user-entered servers (public addresses and encrypted mail ports only, connection to the checked address); received HTML sanitized and shown in a sandboxed frame without scripts and with its own Content-Security-Policy; remote images blocked until requested; rate limits on connecting, syncing and sending.
- Data export now includes mail accounts, folders and message metadata, read page by page.
- Tests: unit tests for encryption, network guard, provider detection, threading and sanitizing; integration tests against a real IMAP/SMTP server (GreenMail in Docker, synthetic mailboxes); database isolation and pgTAP checks for every mail table and function; an end-to-end test of the whole mail flow including accessibility.

### Changed

- The inbox is available; the roadmap marks phase 3 as in progress.
- Increased-contrast appearance: stronger red for destructive and draft labels.

## [0.2.0] — 2026-12-09 — Phase 2: Accounts and setup

### Added

- Accounts with Supabase Auth: sign-up with e-mail confirmation, sign-in, sign-out, password reset; actionable error messages in German and English; open-redirect-safe return paths.
- Database schema with Row Level Security and least-privilege grants: profiles (created by trigger, removed by cascade), per-account rate limits in a non-exposed schema, secure default privileges for future tables.
- Setup assistant: name and workspace name, appearance and language, data summary; skippable and shown once.
- Settings: account (name, workspace name, sign out), data export as JSON, account deletion with password confirmation and a completion page.
- Appearance, accent and language sync with the account across devices, with conflict handling for unsaved and in-flight changes.
- Per-request nonce Content-Security-Policy for signed-in pages; strict CSP for API responses.
- Optional sign-up allowlist (`SIGNUP_MODE=allowlist`).
- Tests: pgTAP security checks, two-account isolation tests through the public API, E2E for the full account lifecycle with real confirmation e-mails (local Mailpit).
- Local development stack (`npm run db:start`, `db:env`, `db:reset`, `db:types`) and generated database types in `packages/types`.

## [0.1.0] — 2026-12-09 — Phase 1: Foundation

### Added

- Monorepo with npm workspaces: `apps/web`, `packages/ui`, `packages/core`.
- Design system: semantic color tokens for light, dark and increased contrast with seven accent colors, all text pairs contrast-tested (WCAG 2.2 AA); type scale adapted from the macOS text styles; Radix-based components (button, icon button, tooltip, menu, dialog, select, segmented control, swatch picker, command palette, keyboard shortcut caps, empty state, form rows).
- App shell: resizable and collapsible sidebar (remembered per browser), overlay sidebar on narrow windows, toolbar, skip link.
- Command palette (⌘K / Ctrl K) and keyboard shortcuts, including two-key navigation and a shortcut reference (?).
- Settings: appearance (System/Light/Dark), accent color, language (automatic, German, English).
- German and English UI with locale detection from the browser and no URL prefix.
- Honest "not available yet" states for Inbox, Chat, Projects and Agents, driven by the roadmap table.
- Landing page with project status, principles and roadmap.
- Security headers including a strict Content-Security-Policy.
- Privacy gate (`scripts/privacy-check.mjs`), gitleaks configuration, pre-commit and pre-push hooks, CI with secret scanning, typecheck, lint, unit, build and E2E/accessibility jobs.
- Documentation: architecture, installation, self-hosting, design system, performance measurements, privacy and secrets, roadmap.
- Production deployment on Vercel (<https://zerox-workspace.vercel.app>) and `npm run deploy:prod`, which deploys a clean `git archive` snapshot of the pushed `main` while the Git integration is unavailable.
