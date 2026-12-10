# ZeroX Workspace

An open-source personal workspace for mail, AI and software projects — keyboard-first, private by design, and self-hostable.

> **Status: in development.** Phases 1 (foundation) and 2 (accounts) of 8 are complete, and phase 3 (mail) is under way: iCloud Mail, Gmail (sign-in with Google or an app password), Outlook (sign-in with Microsoft) and other IMAP accounts work end to end. Google and Microsoft sign-in need the operator's own OAuth clients ([self-hosting](docs/self-hosting.md#signing-in-with-google-and-microsoft-since-031)). Live preview: <https://zerox-workspace.vercel.app>. AI chat, the desktop companion and projects follow in later phases — see the [roadmap](docs/roadmap.md). Nothing in the app is presented as working before it is.
>
> "ZeroX Workspace" is a working title. The product name lives in one file ([`packages/core/src/product.ts`](packages/core/src/product.ts)) so it can change before the public launch.

| Light                                                                                                          | Dark                                                                             |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| ![Inbox with a message open, light appearance](docs/screenshots/inbox-light.png)                               | ![Inbox with a message open, dark appearance](docs/screenshots/inbox-dark.png)   |
| ![Replying to a message](docs/screenshots/compose-light.png)                                                   | ![Command palette, dark appearance](docs/screenshots/command-palette-dark.png)   |
| ![Adding a mail account: address, or sign-in with Google or Microsoft](docs/screenshots/add-account-light.png) | ![Adding a mail account, dark appearance](docs/screenshots/add-account-dark.png) |

All screenshots show invented people at reserved `.test` addresses on a local test mail server.

## What it will be

- **Unified inbox** for Gmail, iCloud, Outlook and any IMAP/SMTP account, in a three-column layout.
- **AI workspace** with providers you connect yourself — local models through Ollama or LM Studio, or your own API keys.
- **Mail intelligence** (opt-in): categories, summaries, reply drafts, deadline detection — with the AI _you_ choose, never by default.
- **Connect**, a small desktop companion that links local AI and [Herdr](https://herdr.dev) coding agents to the web app without opening ports.
- **Projects** with tasks, documents, notes, linked mail and live agent status.

## What works today

- Mail: iCloud Mail (with app-specific passwords, also on custom domains), Gmail through the Gmail API with Google sign-in (or IMAP with an app password), Outlook.com and Microsoft 365 through Microsoft Graph with Microsoft sign-in, and any IMAP/SMTP account; All Inboxes, Flagged and every folder; conversations, reading HTML mail in a sandbox, attachments, flags, Archive and Trash with Undo, reply, forward, drafts, search. Passwords and OAuth tokens are encrypted; message bodies are not stored.
- Accounts: sign-up with e-mail confirmation, sign-in, password reset, setup assistant, data export and account deletion.
- Strict per-account isolation enforced in the database (Row Level Security) and tested with two real accounts.

- App shell modeled on macOS: resizable, collapsible sidebar; overlay sidebar on narrow windows; toolbar; skip link.
- Command palette (<kbd>⌘K</kbd> / <kbd>Ctrl K</kbd>) and full keyboard navigation (<kbd>G</kbd> then <kbd>I</kbd>, <kbd>?</kbd> for all shortcuts).
- Settings: appearance (System/Light/Dark), accent color, language (German/English, or automatic from the browser).
- Design system with semantic color tokens whose contrast is verified by tests in every appearance.
- Landing page with the honest project status.
- Security headers (CSP, frame denial), privacy gate and secret scanning on every commit, push and CI run.

## Tech stack

Next.js 16 (App Router, React 19, React Compiler) · TypeScript 6 (strict) · Tailwind CSS 4 · Radix UI · Lucide · next-intl · Supabase (Auth, Postgres with Row Level Security) · Zod · Vitest · pgTAP · Playwright + axe-core · ESLint 10 · gitleaks.
Mail: ImapFlow, Nodemailer, sanitize-html, TanStack Query and TanStack Virtual; integration tests against GreenMail. Planned: Tauri for the companion.

## Getting started

Requirements: Node.js 24 or newer (see `.nvmrc`), npm, Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development) for the local database, and [gitleaks](https://github.com/gitleaks/gitleaks#installing) for the git hooks.

```bash
git clone <repository-url> zerox-workspace
cd zerox-workspace
npm install          # also activates the git hooks in .githooks/
npm run db:start     # local Supabase in Docker
npm run db:env       # writes apps/web/.env.local for it
npm run dev          # http://localhost:3000
```

| Command                 | What it does                                                    |
| ----------------------- | --------------------------------------------------------------- |
| `npm run dev`           | Development server                                              |
| `npm run build`         | Production build of the web app                                 |
| `npm run check`         | Typecheck, lint, format check, unit tests, privacy check, build |
| `npm test`              | Unit tests (Vitest)                                             |
| `npm run test:e2e`      | End-to-end and accessibility tests (Playwright, axe-core)       |
| `npm run mail:start`    | Local GreenMail test mail server for mail tests (Docker)        |
| `npm run test:mail`     | IMAP/SMTP integration tests against the local test server       |
| `npm run screenshots`   | Regenerates `docs/screenshots`                                  |
| `npm run secrets:scan`  | gitleaks over history and working tree                          |
| `npm run privacy:check` | Personal-data gate over all tracked files                       |

More: [installation](docs/installation.md) · [self-hosting](docs/self-hosting.md) · [architecture](docs/architecture.md) · [design system](docs/design-system.md) · [performance](docs/performance.md) · [privacy and secrets](docs/privacy-and-secrets.md).

## Repository layout

```
apps/web            Next.js web app: landing page and the app
packages/ui         Design system: tokens, theme, accessible components (Radix UI)
packages/core       Framework-independent logic: product identity, preferences, shortcuts, roadmap
packages/integrations  Mail protocol layer: IMAP, SMTP, provider detection, encryption, sanitizing
docs/               Technical documentation and screenshots
scripts/            Repository tooling (privacy gate, git hook installer)
.githooks/          pre-commit and pre-push safety checks
```

Also `packages/types` (generated database types), `supabase/` (migrations, pgTAP tests) and `tests/db/` (isolation tests). `apps/connect` (companion) is added in the phase that needs it — see [architecture](docs/architecture.md#monorepo).

## Privacy

This repository is public. It contains source code, documentation, schemas and synthetic test data only. Every commit and push runs a privacy gate and gitleaks; CI repeats both. See [privacy and secrets](docs/privacy-and-secrets.md) and [SECURITY.md](SECURITY.md).

## Contributing

Contributions are welcome — please read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## License

[MIT](LICENSE)
