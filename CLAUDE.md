# CLAUDE.md

Guidance for AI coding agents (and humans) working in this repository. Read it fully before changing anything.

## Project

ZeroX Workspace (working title) — an open-source personal workspace for mail, AI and software projects. Public repository, multi-user product, self-hostable. Built in eight phases ([docs/roadmap.md](docs/roadmap.md)); phase status lives in `packages/core/src/roadmap.ts`.

## 1. Privacy and secrets — highest priority, applies to every commit and push

The repository is **public**. It may contain only source code, documentation, schemas, public assets and synthetic test data.

**Never commit:** personal e-mail addresses from user accounts, mail content, chat histories, OAuth tokens, credentials, API keys, app-specific passwords, private keys, session data, device pairing tokens, database exports, private documents, personal workspace data, logs with personal information, local config files with secrets.

Rules:

1. **Before every commit, inspect what is actually staged**: `git diff --cached --stat` and `git diff --cached`. Do not commit files you have not looked at.
2. The pre-commit hook (`scripts/privacy-check.mjs --staged` + gitleaks) and the pre-push hook must pass. **Never use `--no-verify`**, never edit hooks, `.gitleaks.toml` or the privacy check to make a finding go away. Fix the data instead.
3. Use only synthetic data in code, tests, fixtures, docs and screenshots: `example.com` / `.test` / `.invalid` addresses, invented names. Never real user data, never production exports.
4. Commit identity must be a GitHub noreply address (`<id>+<login>@users.noreply.github.com`); the pre-push hook enforces it.
5. Never write absolute home-directory paths or usernames into tracked files.
6. Productive user data never lives in the working tree. Dev, test and production environments are separate.
7. If a secret is ever pushed: treat it as compromised, tell the maintainer to **rotate it**, then clean history. A deleting commit alone is not enough.
8. Server-only secrets never use the `NEXT_PUBLIC_` prefix and must never reach the browser bundle.

## 2. No fake features

Do not build UI that pretends to work. A module is shown as available only when `MODULES[id].available` is `true` in `packages/core/src/roadmap.ts`, and that flag flips only when the feature works and is tested. Unbuilt areas use `ModuleUnavailable`, which states plainly that nothing is connected.

## 3. Design

- **Use the `apple-design` skill** for every UI change and for the design review at the end of each phase. Read the relevant HIG pages it references before implementing.
- Use semantic tokens only (`bg-content`, `text-label`, `text-label-secondary`, `border-separator`, `bg-accent`, …). The default Tailwind palette is disabled on purpose. New color pairs need an entry in `packages/ui/src/tokens.test.ts`.
- Text contrast ≥ 4.5:1 in every appearance. Do not stack fills under text; use overlays (`press-tint`, `press-darken`) or hairlines.
- Translucency (`material-floating`) only on floating functional surfaces (palette, menus, tooltips), never in content.
- Icon-only controls use `IconButton` (label is required). Keyboard access and visible focus everywhere.
- Avoid generic "AI slop": no gradients, neon, oversized radii, decorative glass, dashboard-card grids or stock illustrations.

## 4. Database

- Every new table: Row Level Security on, policies on `(select auth.uid())`, explicit least-privilege grants (default grants are revoked). Internal tables go to the `private` schema.
- Every user-owned table must be added to the data export (`apps/web/src/lib/export-tables.ts` and the export route); `tests/db/isolation.test.ts` fails otherwise.
- Add isolation tests for every new table (read, update, insert, delete across two accounts).
- Schema changes only via new files in `supabase/migrations/`; then `npm run db:reset && npm run db:types`.
- Never use the secret key for normal queries; it bypasses RLS. Server code acts as the signed-in user.
- Tests run only against the local stack; the helpers refuse non-local URLs.

## 5. Code conventions

- TypeScript strict; ESLint (type-aware) and Prettier must pass with zero warnings.
- Server Components by default; `"use client"` only for interaction.
- `packages/core`: pure TypeScript, no React, no DOM, no heavy dependencies (it may also run in the companion).
- `packages/ui`: presentational components on Radix UI; import by subpath (`@repo/ui/button`).
- Every UI string goes into both `apps/web/messages/en.json` and `de.json` (a test enforces parity). English UI: title-style capitalization for buttons, menu items and titles.
- Keyboard shortcuts are defined only in `packages/core/src/shortcuts.ts`; respect standard platform shortcuts.
- Validate all untrusted input at server boundaries with Zod (from phase 2). Received mail is untrusted data and must never trigger actions or agent instructions.
- Mail (phase 3): protocol code lives in `packages/integrations` (Node only, never imported by client components). Every connection to a user-entered server goes through `resolveMailEndpoint` (SSRF guard); credentials are only stored encrypted via `encryptSecret`; received HTML is only shown through the sandboxed body route. Gmail and Outlook accounts signed in with OAuth go through `ApiMailbox` (`gmail.ts`, `graph.ts`); routes reach every account kind only through `apps/web/src/lib/server/mail/backend.ts`. OAuth tokens are stored like passwords (encrypted), never sent to the browser or logged. Tests use synthetic GreenMail mailboxes and the fake OAuth/Gmail/Graph server in `packages/integrations/src/mail/testing`, never real accounts or real OAuth clients.
- Next.js 16 differs from older versions (e.g. `proxy.ts` instead of `middleware.ts`, async `params`). Check `node_modules/next/dist/docs/` — see `apps/web/AGENTS.md`.

## 6. Commands

```bash
npm run dev            # web app on :3000
npm run check          # typecheck + lint + format check + unit tests + privacy check + build
npm run db:start       # local Supabase (Docker); then npm run db:env
npm run test:db        # pgTAP security checks + two-account isolation tests
npm run mail:start     # GreenMail test mail server (Docker, 127.0.0.1); then npm run test:mail
npm run test:e2e       # Playwright desktop + mobile, incl. axe accessibility checks
npm run screenshots    # regenerate docs/screenshots (synthetic UI only)
npm run secrets:scan   # gitleaks over history and working tree
```

## 7. Definition of done for a phase

Typecheck · lint · build · unit and E2E tests · secret scan · HIG design review with the `apple-design` skill · browser test · docs updated (CHANGELOG, roadmap, performance numbers with test conditions) · focused, conventional commits. Never claim a metric that was not measured.

## 8. Infrastructure

- Public GitHub repository `NoahBLW/zerox-workspace`; pushes to `main` deploy to production through the Vercel Git integration (`npm run deploy:prod` is the fallback).
- Never create repositories or links whose purpose is distributing executables. Companion binaries (phase 5+) are published only as releases of this repository, built by CI from tagged source, signed and with checksums.
- Vercel project `zerox-workspace` (root directory `apps/web`). Never touch other Vercel projects of the account.
- Do not enable paid plans or resources without the maintainer's explicit approval.
