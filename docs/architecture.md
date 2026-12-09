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
  subgraph Data["Supabase (planned, phase 2)"]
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

| Path                    | Role                                                                        | Status     |
| ----------------------- | --------------------------------------------------------------------------- | ---------- |
| `apps/web`              | Next.js app: public landing page and the app under `/app`                   | phase 1    |
| `packages/ui`           | Design tokens, theme CSS, accessible components on Radix UI                 | phase 1    |
| `packages/core`         | Pure TypeScript: product identity, preferences, keyboard shortcuts, roadmap | phase 1    |
| `packages/types`        | Shared types, including types generated from the database schema            | phase 2    |
| `supabase/`             | SQL migrations, Row Level Security policies, seed with synthetic data       | phase 2    |
| `packages/integrations` | Mail and AI provider adapters behind common interfaces                      | phases 3–4 |
| `apps/connect`          | Desktop companion (Tauri)                                                   | phase 5    |

Folders are created in the phase that fills them; empty placeholder packages would only suggest progress that does not exist.

Workspace packages export **TypeScript source** (`"exports": { "./*": "./src/*.ts" }`) and Next.js compiles them (`transpilePackages`). There is no separate build step for packages, so a change in `packages/ui` shows up immediately in the app. Imports use subpaths (`@repo/ui/button`, `@repo/core/shortcuts`) so each file is its own entry point and unused components never reach the bundle.

The internal scope `@repo/*` is deliberately neutral: renaming the product does not touch a single import.

## Web app

### Rendering and routing

- **App Router, Server Components by default.** Pages render on the server; only interactive parts (shell, palette, settings controls) are Client Components.
- **Static per locale.** Every page is pre-rendered at build time once per language (`generateStaticParams`). In phase 1 nothing depends on the request, so all pages are static HTML served from the CDN.
- **Locale without URL prefix.** URLs are `/app/inbox`, not `/de/app/inbox`. The Next.js 16 _proxy_ (formerly middleware, [`src/proxy.ts`](../apps/web/src/proxy.ts)) reads the `NEXT_LOCALE` cookie — or the browser's `Accept-Language` when no explicit choice exists — and rewrites internally to `/[locale]/…`. The cookie is only set when someone picks a language in Settings, so "Automatic" stays automatic.
- **Translations** use next-intl with typed keys (`messages/en.json` is the type source). Only the app layout ships translations to the browser; the landing page renders on the server and loads no i18n client code.

### Preferences without flicker

Theme, accent color and sidebar state are stored in `localStorage` until accounts exist. A small inline script in `<head>` ([`preferences-script.ts`](../apps/web/src/lib/preferences-script.ts)) applies them to `<html>` _before the first paint_, so there is no flash of the wrong theme and no layout shift when the sidebar width is restored. After hydration a tiny external store ([`client-preferences.ts`](../apps/web/src/lib/client-preferences.ts)) exposes the values to React through `useSyncExternalStore` and keeps tabs and the OS appearance in sync.

Values read from storage are untrusted: every read goes through a parser in `packages/core/src/preferences.ts` that falls back to a default instead of throwing.

### Keyboard

All shortcuts live in one table ([`packages/core/src/shortcuts.ts`](../packages/core/src/shortcuts.ts)) with a binding per platform family (⌘ on Apple devices, Ctrl elsewhere). The same table drives the key handler, the shortcut reference dialog, the command palette hints and the tooltips, so they cannot drift apart. The matcher is pure and unit-tested: it handles two-key sequences (G then I), ignores single-key shortcuts while you type, never hijacks IME composition, and keeps working on non-Latin keyboard layouts.

### Security baseline

Every response carries a Content-Security-Policy (`default-src 'self'`, no framing, no plugins, no eval), `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` and HSTS ([`next.config.ts`](../apps/web/next.config.ts)). Inline scripts are currently allowed because phase 1 serves only static pages; with authenticated, dynamic routes (phase 2) the policy moves to per-request nonces.

## Data and accounts (planned, phase 2)

- **Supabase Auth** for sign-up and sessions (`@supabase/ssr`, cookie-based, refreshed in the proxy).
- **Tenant isolation in the database.** Every table carries `user_id`; Row Level Security policies restrict every row to `auth.uid()`. Server code additionally checks ownership, so isolation does not depend on a single layer. Automated tests sign in as two users and assert that neither can read or change the other's rows.
- **Secrets at rest.** OAuth refresh tokens, app-specific passwords and API keys are encrypted with an application key before they are stored (envelope encryption; the key never reaches the browser bundle).
- **Export and deletion** are product features: a user can download all their data and delete their account, which removes every row and revokes stored tokens.
- **Zod** validates every input that crosses into the server (route handlers, server actions, webhook payloads). Client-only preference parsing uses tiny hand-written guards instead, to keep ~30 KiB of schema library out of every page.

## Mail and background work (planned, phases 3 and 6)

Serverless functions are short-lived, so the web host is never used as a daemon:

- **Gmail** via the official API with OAuth and incremental sync (history IDs); push notifications through Google Cloud Pub/Sub where configured, otherwise sync on open and on a schedule.
- **Outlook** via Microsoft Graph with change notifications (webhooks) and delta queries.
- **iCloud and other IMAP accounts** via IMAP/SMTP with app-specific passwords; IMAP has no push to serverless functions, so sync runs incrementally (UID/MODSEQ) on open and on a schedule.
- **Scheduling** uses durable jobs rather than long-running processes. The free Vercel plan limits cron frequency, so frequent schedules will run from the database side (e.g. Supabase scheduled functions) or through a workflow engine — the exact choice is made and documented in phase 3.
- **Untrusted content.** Received mail and attachments are data, never instructions: HTML mail renders in a sandboxed frame with its own strict CSP, and AI output derived from mail can suggest actions but never sends or deletes without explicit confirmation.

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

| Decision                                   | Why                                                                                                                 | Trade-off                                                                                                         |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| npm workspaces, no Turborepo               | Zero extra tooling for contributors; Node ≥ 25 no longer ships Corepack, so pnpm would be an extra install          | No task caching yet; can be added without restructuring                                                           |
| TypeScript 6.0, not 7.0                    | typescript-eslint supports TypeScript < 6.1; type-aware linting matters more than the native compiler's speed today | Revisit when typescript-eslint supports TS 7                                                                      |
| ESLint 10 with `eslint-plugin-jsx-a11y-x`  | ESLint 9 is end-of-life; the original jsx-a11y plugin does not support ESLint 10, the eslint-community fork does    | A young fork; covered by axe-core tests in E2E as a second net                                                    |
| Explicit Light/Dark setting                | People often share one browser across contexts; the requirement asks for it                                         | Apple advises against app-level appearance settings, so "System" is the default and the override sits in Settings |
| Locale without URL prefix                  | Clean URLs for an app; static rendering kept via proxy rewrite                                                      | Search engines see one URL per page; acceptable for an app, revisited for the marketing site if needed            |
| Inter only as a fallback font              | Native system fonts on Apple and Windows; Inter where Linux has no reliable UI font                                 | Typography differs slightly between platforms, by design                                                          |
| Hand-written guards for client preferences | Keeps Zod out of the client bundle (~30 KiB gzip)                                                                   | Two validation styles; Zod remains the rule at server boundaries                                                  |
