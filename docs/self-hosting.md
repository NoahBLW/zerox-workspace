# Self-hosting

ZeroX Workspace is designed so that anyone can run an independent instance — with their own hosting, their own database and their own provider credentials — without depending on the maintainers' public deployment.

> **Current state (phase 2):** the web app with accounts. Mail, AI and companion steps are added as those phases ship.

## 1. Database: Supabase

Create a Supabase project (the free plan is enough), in a region close to your users.

- **On Vercel:** Storage → Create Database → Supabase. Vercel creates the project and adds its connection variables to your Vercel project automatically.
- **Elsewhere:** create the project on supabase.com and copy the URL and keys from Project Settings → API.

Apply the schema from this repository:

```bash
supabase db push --db-url "postgresql://…"   # the project's direct connection string
```

Then, in the Supabase dashboard under Authentication:

- **URL Configuration:** Site URL = your app URL; add `https://your-domain/**` to the redirect URLs.
- **Email:** confirmations on. The built-in mail service only delivers to your own team members; to let anyone sign up, configure a custom SMTP server (Authentication → SMTP), or keep `SIGNUP_MODE=allowlist`.
- **Passwords:** minimum length 8.

## Option A: Vercel (free Hobby plan works for personal use)

1. Fork the repository.
2. In Vercel, **Add New → Project**, import your fork.
3. Set **Root Directory** to `apps/web`. Vercel detects Next.js and installs dependencies from the repository root (npm workspaces).
4. Add environment variables (Project → Settings → Environment Variables) — see [Environment](#environment). Use separate values for _Preview_ and _Production_.
5. Deploy. Pushes to `main` deploy to production; other branches get preview deployments.

Note: Vercel's Hobby plan is for personal, non-commercial use. Check the current plan limits before relying on scheduled jobs.

### Deploying without the Git integration

With the Git integration, every push to `main` deploys production automatically. If it is unavailable, deploy from the command line. `npm run deploy:prod` (or `deploy:preview`) creates a clean snapshot of the current commit with `git archive` and uploads only those files, so no local env files or build output can leak. Production deploys require a clean working tree on `main` that matches `origin/main`. Requires a logged-in Vercel CLI and `vercel link`.

## Option B: Any Node.js server

```bash
npm ci
npm run build
NODE_ENV=production npm run start -- --port 3000
```

Run it behind a reverse proxy that terminates TLS (Caddy, nginx, Traefik). The app sets its own security headers; do not strip them in the proxy.

## Environment

| Variable                       | Required            | Since | Purpose                                                                                           |
| ------------------------------ | ------------------- | ----- | ------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`         | recommended         | 0.1.0 | Public base URL for metadata and e-mail links. On Vercel it defaults to the production domain.    |
| `SUPABASE_URL`                 | yes                 | 0.2.0 | Supabase project URL. `NEXT_PUBLIC_SUPABASE_URL` is accepted too.                                 |
| `SUPABASE_PUBLISHABLE_KEY`     | yes                 | 0.2.0 | Publishable (anon) key. `SUPABASE_ANON_KEY` is accepted too.                                      |
| `SUPABASE_SECRET_KEY`          | yes                 | 0.2.0 | Secret (service role) key, used only for account deletion. `SUPABASE_SERVICE_ROLE_KEY` works.     |
| `SIGNUP_MODE`                  | no                  | 0.2.0 | `open` (default) or `allowlist`.                                                                  |
| `SIGNUP_ALLOWLIST`             | no                  | 0.2.0 | Comma-separated addresses allowed to sign up in allowlist mode.                                   |
| `CREDENTIALS_KEY`              | for mail            | 0.3.0 | 32 random bytes, base64. Encrypts stored mail passwords. Without it, mail shows as not set up.    |
| `MAIL_ALLOW_LOCAL_TEST_SERVER` | never in production | 0.3.0 | `true` only for development and CI with the local GreenMail server; Vercel production ignores it. |

Server-side secrets (added in later phases) are never prefixed with `NEXT_PUBLIC_`, so they cannot end up in the browser bundle.

## Mail (since 0.3.0)

Generate the key once and keep it stable and secret — it never goes into the repository or the database:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Set it as `CREDENTIALS_KEY` (on Vercel: a sensitive environment variable for Production). If the key changes or is lost, stored mail passwords can no longer be decrypted and every account has to be reconnected; if it ever leaks, replace it and ask everyone to create new app-specific passwords.

Mail servers are reached from the server, never from the browser. Your host must allow outbound connections to IMAP (993/143) and SMTP (465/587).

## Coming with later phases

- **Phase 3, next part:** create your own Google Cloud OAuth client (Gmail API) and Microsoft Entra app registration (Graph), with your instance's redirect URLs. Google requires OAuth verification before a public app can request Gmail scopes for arbitrary users; a personal instance can stay in "testing" mode with listed test users.
- **Phase 5:** point the Connect companion at your instance URL during pairing.

## Operator checklist

- Separate development, preview and production environments, each with its own database and keys.
- Never copy production data into development or test fixtures.
- Rotate any credential that was ever exposed — deleting it in a later commit does not un-publish it.
