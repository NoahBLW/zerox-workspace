# Architecture

This document explains how ZeroX Workspace is built and why. It is written to be read top to bottom by someone new to the code. Sections marked **(planned)** describe designs for later phases; they are decisions, not features.

## System context

```mermaid
flowchart LR
  subgraph Device["Your computer"]
    Browser["Browser<br/>(web app)"]
    Connect["Connect companion<br/>(planned, phase 5)"]
    Local["Ollama · LM Studio · Herdr"]
    Connect -- "allowlisted calls only" --> Local
  end
  subgraph Cloud["Hosting (Vercel, or your own server)"]
    Web["Next.js app<br/>apps/web"]
  end
  subgraph Data["Supabase"]
    Auth["Auth"]
    DB["Postgres + Row Level Security"]
    RT["Realtime channels"]
  end
  Providers["Mail and AI providers<br/>(Gmail, Graph, IMAP, OpenAI, Anthropic …)"]

  Browser <--> Web
  Web <--> Auth
  Web <--> DB
  Web <--> Providers
  Connect -- "outbound connection only" --> RT
  Web <--> RT
```

## Principles

1. **Honest software.** A feature is shown as available only when it works. Availability comes from one table in code ([`packages/core/src/roadmap.ts`](../packages/core/src/roadmap.ts)); the UI never decides it on its own.
2. **Private by default.** User data stays isolated per account, AI processing of mail is opt-in, and the repository never contains personal data ([privacy and secrets](privacy-and-secrets.md)).
3. **Platform quality.** The UI follows Apple's Human Interface Guidelines as design principles: semantic colors, system fonts, keyboard-first, accessible ([design system](design-system.md)).
4. **Small surface, clear seams.** Logic that is not about rendering lives in framework-free packages so the web app and the desktop companion can share it.

## Monorepo

npm workspaces, no extra build orchestrator yet.

| Path                    | Role                                                                        | Status  |
| ----------------------- | --------------------------------------------------------------------------- | ------- |
| `apps/web`              | Next.js app: public landing page and the app under `/app`                   | phase 1 |
| `packages/ui`           | Design tokens, theme CSS, accessible components on Radix UI                 | phase 1 |
| `packages/core`         | Pure TypeScript: product identity, preferences, keyboard shortcuts, roadmap | phase 1 |
| `packages/types`        | Shared types, including types generated from the database schema            | phase 2 |
| `supabase/`             | SQL migrations, Row Level Security policies, seed with synthetic data       | phase 2 |
| `packages/integrations` | Mail (and later AI) provider adapters: IMAP, SMTP, sanitizing, encryption   | phase 3 |
| `apps/connect`          | Desktop companion (Tauri)                                                   | phase 5 |

Folders are created in the phase that fills them; empty placeholder packages would only suggest progress that does not exist.

Workspace packages export **TypeScript source** (`"exports": { "./*": "./src/*.ts" }`) and Next.js compiles them (`transpilePackages`). There is no separate build step for packages, so a change in `packages/ui` shows up immediately in the app. Imports use subpaths (`@repo/ui/button`, `@repo/core/shortcuts`) so each file is its own entry point and unused components never reach the bundle.

The internal scope `@repo/*` is deliberately neutral: renaming the product does not touch a single import.

## Web app

### Rendering and routing

- **App Router, Server Components by default.** Pages render on the server; only interactive parts (shell, palette, settings controls) are Client Components.
- **Static where possible, dynamic where personal.** The landing page and pages without personal content (sign-up, forgot password) are pre-rendered once per language and served from the CDN. Everything behind sign-in (`/app`, `/setup`) is rendered per request, because it shows the person's own data.
- **Locale without URL prefix.** URLs are `/app/inbox`, not `/de/app/inbox`. The Next.js 16 _proxy_ (formerly middleware, [`src/proxy.ts`](../apps/web/src/proxy.ts)) reads the `NEXT_LOCALE` cookie — or the browser's `Accept-Language` when no explicit choice exists — and rewrites internally to `/[locale]/…`. The cookie is only set when someone picks a language in Settings, so "Automatic" stays automatic.
- **Translations** use next-intl with typed keys (`messages/en.json` is the type source). Only the app layout ships translations to the browser; the landing page renders on the server and loads no i18n client code.

### Preferences without flicker

Theme, accent color and sidebar state live in `localStorage` on each device. A small inline script in `<head>` ([`preferences-script.ts`](../apps/web/src/lib/preferences-script.ts)) applies them to `<html>` _before the first paint_, so there is no flash of the wrong theme and no layout shift when the sidebar width is restored. After hydration a tiny external store ([`client-preferences.ts`](../apps/web/src/lib/client-preferences.ts)) exposes the values to React through `useSyncExternalStore`, keeps tabs and the OS appearance in sync, and re-applies them after navigations in case React re-rendered `<html>`.

Values read from storage are untrusted: every read goes through a parser in `packages/core/src/preferences.ts` that falls back to a default instead of throwing.

**Sync with the account.** Theme, accent and language are also stored in the profile, so they follow the person across devices ([`preferences-bridge.tsx`](../apps/web/src/components/preferences-bridge.tsx)). Two writers (device and account) need a rule for who wins on page load:

1. A change made on this device that the server has not confirmed (offline, interrupted by a reload) is marked _pending_; the device wins and the save is retried.
2. Each confirmed save returns the profile's server timestamp. If the page was rendered from an older profile — e.g. it was requested while that save was still in flight — the device keeps its values.
3. Otherwise the account wins, so a new device looks like the others.

Both timestamps come from the database clock, so device clock skew cannot reorder changes. The sidebar width stays per device on purpose: screens differ.

### Keyboard

All shortcuts live in one table ([`packages/core/src/shortcuts.ts`](../packages/core/src/shortcuts.ts)) with a binding per platform family (⌘ on Apple devices, Ctrl elsewhere). The same table drives the key handler, the shortcut reference dialog, the command palette hints and the tooltips, so they cannot drift apart. The matcher is pure and unit-tested: it handles two-key sequences (G then I), ignores single-key shortcuts while you type, never hijacks IME composition, and keeps working on non-Latin keyboard layouts.

### Security baseline

Every response carries `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options` and HSTS ([`next.config.ts`](../apps/web/next.config.ts)) and a Content-Security-Policy built per request by the proxy ([`csp.ts`](../apps/web/src/lib/csp.ts)):

- **Signed-in pages** get a fresh nonce per request: only scripts carrying it (Next.js stamps it onto its own) or the known SHA-256 hash of the preferences script run; `'strict-dynamic'` lets those load the app's code chunks. Injected markup cannot execute script.
- **Pre-rendered pages** (landing, sign-up) cannot carry a per-request nonce; they allow inline scripts but nothing from other origins, no eval, no framing.
- **API responses** get `default-src 'none'`.

Server Actions are protected against cross-site requests by Next.js' origin check; the data export only answers same-origin requests (`Sec-Fetch-Site`).

## Accounts and data

**Authentication** uses Supabase Auth with e-mail and password ([`(auth)/actions.ts`](<../apps/web/src/app/[locale]/(auth)/actions.ts>)). Sessions live in HTTP-only cookies (`@supabase/ssr`); the browser never talks to Supabase directly, so no Supabase key is part of any client bundle. E-mail links (confirmation, password reset) land on [`/api/auth/confirm`](../apps/web/src/app/api/auth/confirm/route.ts), which supports both Supabase link formats.

**Two gates for every protected page:**

1. The proxy refreshes the session cookie and verifies the token (`getClaims`, signature check). Signed-out visitors are redirected to sign-in with a return path; the return path is validated against open redirects ([`safeNextPath`](../apps/web/src/lib/auth-paths.ts)).
2. Every page, Server Action and Route Handler checks the session again on the server ([`server/auth.ts`](../apps/web/src/lib/server/auth.ts)). Sensitive operations (account deletion) re-check against the auth server and require the password.

**Tenant isolation in the database.** The tenant is the account. Every table is protected by Row Level Security with policies on `(select auth.uid())`; on top of that, privileges are least-privilege: anonymous visitors have none, signed-in users may only `select` and `update` specific columns of their own profile. Profiles are created by a trigger and removed by cascade, so clients never insert or delete. Internal tables (rate limits) live in a `private` schema that the Data API does not expose. A migration revokes Supabase's default grants for everything created later, so a new table is closed until a migration opens exactly what it needs.

Verified by tests, not assumed:

- [`supabase/tests/database/security.test.sql`](../supabase/tests/database/security.test.sql) (pgTAP): RLS on every public table, no anonymous grants, no access to `private`, protected columns.
- [`tests/db/isolation.test.ts`](../tests/db/isolation.test.ts): two real accounts try to read, change, insert and delete each other's rows through the public API — every attempt must fail; also checks that the data export covers every exposed table.
- E2E tests cover sign-up with the real confirmation e-mail, setup, sign-in errors, open-redirect attempts, password reset, export and deletion.

**Rate limiting.** Supabase Auth rate-limits sign-in, sign-up and e-mails. App operations (profile writes, export, account deletion) use a per-account counter in the database ([`consume_rate_limit`](../supabase/migrations/20261209190200_rate_limits.sql)), because serverless functions share no memory.

**Validation.** Zod validates every input that reaches the server ([`validation.ts`](../apps/web/src/lib/validation.ts)) and returns translation keys, never free text. Client-only preference parsing uses tiny hand-written guards to keep the schema library out of every page.

**Export and deletion** are features. The export returns everything stored for the account as JSON; deletion asks for the password, removes the auth user (which cascades to all rows) and confirms completion on a dedicated page. A still-valid token of a deleted account is ended cleanly instead of failing.

**Integration credentials** (app-specific passwords now, OAuth refresh tokens and API keys later) are encrypted with an application key before they are stored and never reach the browser — see [Mail](#mail).

**Sign-up policy.** `SIGNUP_MODE=allowlist` limits sign-up to listed addresses. It exists because Supabase's built-in mail service delivers only to the project's own team; without a custom SMTP server, strangers could sign up but never receive their confirmation e-mail.

## Mail

Phase 3 connects mail accounts in two ways: **IMAP/SMTP with a password** (iCloud Mail with app-specific passwords, Gmail with an app password, any provider with encrypted IMAP/SMTP) and **a provider API with OAuth sign-in** (Gmail through the Gmail API, Outlook.com and Microsoft 365 through Microsoft Graph).

**Where the code lives.** `packages/integrations/src/mail` holds the protocol layer, free of web framework code: `imap.ts` (ImapFlow), `smtp.ts` (Nodemailer), `gmail.ts` and `graph.ts` (the two APIs behind one `ApiMailbox` interface in `api-mailbox.ts`), `oauth.ts` (authorization code flow with PKCE, refresh, revocation), `providers.ts` (detection), `network-guard.ts`, `secrets.ts`, `sanitize.ts`, `threads.ts`. The web app adds the database layer (`apps/web/src/lib/server/mail`, with `backend.ts` as the one place that chooses IMAP or API per account), JSON route handlers under `/api/mail` and the client (`components/mail`, TanStack Query). Routes never call a protocol directly, so reading, flags, moving, sending and drafts behave the same for every account.

**What is stored.** Per account: address, server names, ports and status. Per folder: sync state (UIDVALIDITY, UIDNEXT, HIGHESTMODSEQ, whether older history is complete). Per message: sender, recipients, subject, date, a preview of at most 300 characters, flags and threading ids. **Bodies and attachments are not stored**; they are read from the mail server when a message is opened (a two-minute in-memory cache spares the second round trip for the HTML frame). All tables have Row Level Security on `user_id`, composite foreign keys keep a message from ever pointing at another person's folder, and clients may only change flags.

**Credentials.** The password is checked against the real IMAP and SMTP servers before anything is saved, then encrypted with AES-256-GCM using `CREDENTIALS_KEY` (server-only, never in the database). The account id is authenticated data, so a ciphertext copied to another row does not decrypt. Ciphertexts live in the non-exposed `private` schema and are reachable only through two owner-checked functions. OAuth tokens (refresh token, access token, expiry) are stored exactly the same way.

**Signing in with Google or Microsoft.** "Continue with Google/Microsoft" is a link to `/api/mail/oauth/{provider}/start`, which only answers the app's own pages (`Sec-Fetch-Site`), creates a random `state` and a PKCE verifier, seals both with the signed-in person's id into an encrypted, HttpOnly, `SameSite=Lax` cookie limited to `/api/mail/oauth` for ten minutes, and redirects to the provider. The callback accepts the answer only with that cookie, for the same person, with a matching `state` (constant-time comparison), then exchanges the code on the server with the client secret and the verifier. The browser never sees a token. The mailbox address comes from the provider (Gmail profile, Graph `/me`), not from the browser; "Sign In Again" must return the same address. Return paths are an allow list, so the flow cannot be used as an open redirect. Requested scopes are the narrowest that cover the features: `gmail.modify` (no permanent deletion) and Graph's `Mail.ReadWrite`, `Mail.Send`, `User.Read`, `offline_access`; a sign-in without the mail permission is refused with an explanation. Access tokens are refreshed shortly before they expire or when an API rejects one, and the new tokens are stored; a revoked grant marks the account with "Sign In Again". Removing an account revokes the Google grant.

**Provider APIs.** Gmail has labels, not folders: Inbox, Sent, Drafts, Spam and Trash map to system labels, user labels appear as folders, and "All Mail" (everything outside Spam and Trash) is the archive, as in Gmail's own IMAP view. Archiving removes the Inbox label; Trash uses `messages.trash`. Graph is asked for immutable ids, so a message keeps its id when it moves, and special folders are found by their well-known names. Messages from both are stored with the provider's id (`remote_id`) instead of an IMAP UID; a check constraint allows exactly one of the two. Sending and drafts use the same MIME builder as SMTP, uploaded to the provider, which files the message in Sent itself and removes Bcc from delivered copies. Gmail threads by Message-ID headers like IMAP; Outlook messages are grouped by Outlook's conversation id, which is never written into a header. Where a message appears in several places (Gmail's Inbox and All Mail), views across folders and conversations show it once.

**Server-side request forgery.** People can type any server name. Every connection resolves the name once, refuses private, loopback, link-local and other reserved addresses (all of them, if a name has several) and connects to exactly the address it checked, with the host name kept for TLS verification. Only encrypted mail ports are accepted (IMAP 993/143 with mandatory STARTTLS, SMTP 465/587). A local test server can be allowed in development and CI (`MAIL_ALLOW_LOCAL_TEST_SERVER`, loopback only); production deployments ignore the setting.

**Untrusted content.** Received mail is data, never instructions: nothing in a message triggers an action, and nothing is sent or deleted without a click. HTML is sanitized (no scripts, handlers, forms, frames or `javascript:` links) and rendered from its own route into an iframe whose sandbox has no `allow-scripts`; the route's Content-Security-Policy allows no network access except `data:` images, and remote images only after Load Images. Attachments are always downloads (`application/octet-stream`, `nosniff`), streamed so the 4.5 MB response limit of serverless functions does not apply.

**Sync without a daemon.** Serverless functions are short-lived and IMAP has no push to them, so sync is incremental and bounded: new UIDs since the last run (at most 250 per folder and call, oldest first; `more` asks for another call), flag changes through CONDSTORE where the server supports it, removals by comparing the stored UID range, and a fresh start when UIDVALIDITY changes. The first sync stores the newest 150 messages per folder; older ones load in batches of 100 at the end of the list. Special folders sync automatically, others when opened. Sync runs when the app opens, every three minutes while it is visible, and on request. There is deliberately no server-side schedule yet: the free Vercel plan allows one cron run per day, and a schedule that logs in to mailboxes without the person present is a decision for phase 6 (mail intelligence), together with Gmail push (Pub/Sub) and Graph change notifications.

**Sync through the APIs.** Same plan, different change feeds: the newest 150 messages first, then Gmail's mailbox history from the stored history id (new messages, label changes, deletions; an expired position starts the folder over) and, for Graph, every message changed since the last run (`lastModifiedDateTime`, which covers new mail, moves and read or flag changes) plus a comparison of the ids in the stored date range to find removals. Each call is bounded and reports `more`.

**Sent copies.** Some providers file messages sent over SMTP in Sent themselves (Gmail always, others sometimes). After sending, the app looks for the Message-ID in Sent and appends the copy only if it is missing, which avoids both duplicates and gaps without per-provider guesses. Bcc recipients never appear in the message that is sent; the Sent copy keeps them, as in Mail.

**Limits, stated plainly.** Requests to serverless functions are limited to 4.5 MB, so attachments in the composer are capped at 4 MB in total; Graph accepts at most 4 MB per request and MIME is base64-encoded, so Outlook messages can be about 2.9 MB in total. Search covers what is stored (sender, subject, preview), not full bodies. The composer writes plain text. The Gmail and Graph adapters are tested against a local fake of both APIs (`packages/integrations/src/mail/testing`), including the OAuth redirects in the browser; how they behave with real Google and Microsoft accounts depends on the operator's OAuth clients and is checked on the live instance.

## AI providers (planned, phase 4)

A provider interface (`listModels`, `streamChat`, capability flags) with adapters for OpenAI-compatible APIs, Anthropic, Ollama and LM Studio. Keys belong to the user and are stored encrypted. Paid APIs are optional; the app works with local models only. Phase 4 starts with research into officially supported ways to use existing ChatGPT or Claude subscriptions; without one, the app offers links that open the providers' own web chats and never presents them as automatable providers. No unofficial APIs, session tokens or scraping.

## Connect companion (planned, phase 5)

A small Tauri app (Rust core, system web view) for Windows, macOS and Linux:

- **Pairing:** the web app shows a short-lived one-time code; the companion exchanges it for a device credential stored in the OS keychain. Devices are listed and revocable in Settings.
- **Transport:** the companion opens an _outbound_ authenticated connection (e.g. a private Realtime channel). No router port forwarding, no local API exposed to the internet.
- **Allowlist, not proxy:** it only performs named operations (list models, stream a chat completion to a detected Ollama/LM Studio, read Herdr status). No arbitrary HTTP, no shell commands, no file access outside what the user grants.
- **Transparency:** Settings shows which data is processed locally and what reaches the cloud.

## Herdr integration (planned, phase 7)

Read-only first: workspaces, tabs and panes, detected agents (Claude Code, Codex), their state and notifications, via Herdr's documented socket API through the companion. Controlling actions come later and always require explicit confirmation. The capabilities of the installed Herdr version are checked at runtime rather than assumed.

## Decisions and trade-offs

| Decision                                       | Why                                                                                                                                              | Trade-off                                                                                                         |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| npm workspaces, no Turborepo                   | Zero extra tooling for contributors; Node ≥ 25 no longer ships Corepack, so pnpm would be an extra install                                       | No task caching yet; can be added without restructuring                                                           |
| TypeScript 6.0, not 7.0                        | typescript-eslint supports TypeScript < 6.1; type-aware linting matters more than the native compiler's speed today                              | Revisit when typescript-eslint supports TS 7                                                                      |
| ESLint 10 with `eslint-plugin-jsx-a11y-x`      | ESLint 9 is end-of-life; the original jsx-a11y plugin does not support ESLint 10, the eslint-community fork does                                 | A young fork; covered by axe-core tests in E2E as a second net                                                    |
| Explicit Light/Dark setting                    | People often share one browser across contexts; the requirement asks for it                                                                      | Apple advises against app-level appearance settings, so "System" is the default and the override sits in Settings |
| Locale without URL prefix                      | Clean URLs for an app; static rendering kept via proxy rewrite                                                                                   | Search engines see one URL per page; acceptable for an app, revisited for the marketing site if needed            |
| Inter only as a fallback font                  | Native system fonts on Apple and Windows; Inter where Linux has no reliable UI font                                                              | Typography differs slightly between platforms, by design                                                          |
| Hand-written guards for client preferences     | Keeps Zod out of the client bundle (~30 KiB gzip)                                                                                                | Two validation styles; Zod remains the rule at server boundaries                                                  |
| The tenant is the account (no workspace table) | One person, one workspace — the product's model; every table keys on `user_id` and RLS stays simple and auditable                                | Shared workspaces would need a membership table and a migration of policies                                       |
| The browser never talks to Supabase            | No Supabase key in client bundles, one place (the server) to validate input and enforce rate limits                                              | Realtime features (phase 5) will need a narrowly scoped client channel                                            |
| Nonce CSP only for per-request pages           | Static pages cannot carry a per-request nonce; keeping them static keeps them fast                                                               | Static pages allow inline scripts; they render no user data                                                       |
| Password re-entry before account deletion      | An unattended signed-in browser must not be enough to destroy an account                                                                         | One more step for the person deleting                                                                             |
| Mail bodies are not stored                     | Less personal data at rest; the mail server stays the source of truth                                                                            | Opening a message needs a round trip to the mail server; full-text search covers previews only                    |
| Sync driven by the open app                    | No credentials used without the person present; fits the free hosting plan                                                                       | New mail appears when the app is open; push and schedules come with phase 6                                       |
| Gmail API and Graph instead of IMAP with OAuth | Labels, history ids and immutable ids are richer than IMAP; Outlook.com no longer accepts IMAP passwords; one sign-in covers reading and sending | Two more adapters to maintain; IMAP with an app password stays available for Gmail without an OAuth client        |
| A fake provider for tests                      | Every OAuth redirect, token exchange and API call runs in CI without real accounts, secrets or personal data                                     | A fake can differ from the real API; the live instance is the final check                                         |
