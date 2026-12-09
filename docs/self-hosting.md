# Self-hosting

ZeroX Workspace is designed so that anyone can run an independent instance — with their own hosting, their own database and their own provider credentials — without depending on the maintainers' public deployment.

> **Current state (phase 1):** the app has no accounts or database yet, so self-hosting means deploying the web app. The database, OAuth and companion steps below are added as the corresponding phases ship; each step will be marked with the version that introduces it.

## Option A: Vercel (free Hobby plan works for personal use)

1. Fork the repository.
2. In Vercel, **Add New → Project**, import your fork.
3. Set **Root Directory** to `apps/web`. Vercel detects Next.js and installs dependencies from the repository root (npm workspaces).
4. Add environment variables (Project → Settings → Environment Variables) — see [Environment](#environment). Use separate values for _Preview_ and _Production_.
5. Deploy. Pushes to `main` deploy to production; other branches get preview deployments.

Note: Vercel's Hobby plan is for personal, non-commercial use. Check the current plan limits before relying on scheduled jobs.

### Deploying without the Git integration

If the Git integration is unavailable, deploy from the command line. `npm run deploy:prod` (or `deploy:preview`) creates a clean snapshot of the current commit with `git archive` and uploads only those files, so no local env files or build output can leak. Production deploys require a clean working tree on `main` that matches `origin/main`. Requires a logged-in Vercel CLI and `vercel link`.

## Option B: Any Node.js server

```bash
npm ci
npm run build
NODE_ENV=production npm run start -- --port 3000
```

Run it behind a reverse proxy that terminates TLS (Caddy, nginx, Traefik). The app sets its own security headers; do not strip them in the proxy.

## Environment

| Variable               | Required    | Since | Purpose                                                                       |
| ---------------------- | ----------- | ----- | ----------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL` | recommended | 0.1.0 | Public base URL for metadata. On Vercel it defaults to the production domain. |

Server-side secrets (added in later phases) are never prefixed with `NEXT_PUBLIC_`, so they cannot end up in the browser bundle.

## Coming with later phases

- **Phase 2:** create a Supabase project (free tier), run the migrations in `supabase/`, configure auth redirect URLs, set the Supabase URL/keys and the token-encryption key.
- **Phase 3:** create your own Google Cloud OAuth client (Gmail API) and Microsoft Entra app registration (Graph), with your instance's redirect URLs. Google requires OAuth verification before a public app can request Gmail scopes for arbitrary users; a personal instance can stay in "testing" mode with listed test users.
- **Phase 5:** point the Connect companion at your instance URL during pairing.

## Operator checklist

- Separate development, preview and production environments, each with its own database and keys.
- Never copy production data into development or test fixtures.
- Rotate any credential that was ever exposed — deleting it in a later commit does not un-publish it.
