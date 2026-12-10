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
| `GOOGLE_CLIENT_ID`             | for Google sign-in  | 0.3.1 | OAuth client of your Google Cloud project (Gmail API). Without it, Gmail uses an app password.    |
| `GOOGLE_CLIENT_SECRET`         | for Google sign-in  | 0.3.1 | Its client secret. Server-only.                                                                   |
| `MICROSOFT_CLIENT_ID`          | for Outlook         | 0.3.1 | Application (client) ID of your Microsoft Entra app registration (Graph).                         |
| `MICROSOFT_CLIENT_SECRET`      | for Outlook         | 0.3.1 | Its client secret value. Server-only; Microsoft lets it expire after at most 24 months.           |
| `MAIL_OAUTH_TEST_SERVER`       | never in production | 0.3.1 | Tests only: the local fake provider (`http://127.0.0.1:<port>`); Vercel production ignores it.    |

Server-side secrets (added in later phases) are never prefixed with `NEXT_PUBLIC_`, so they cannot end up in the browser bundle.

## Mail (since 0.3.0)

Generate the key once and keep it stable and secret — it never goes into the repository or the database:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Set it as `CREDENTIALS_KEY` (on Vercel: a sensitive environment variable for Production). If the key changes or is lost, stored mail passwords can no longer be decrypted and every account has to be reconnected; if it ever leaks, replace it and ask everyone to create new app-specific passwords.

Mail servers are reached from the server, never from the browser. Your host must allow outbound connections to IMAP (993/143) and SMTP (465/587).

## Signing in with Google and Microsoft (since 0.3.1)

Optional. Each instance uses its **own** OAuth clients; both are free to create. The redirect URLs are fixed paths on your domain — replace `https://mail.example.com` with your instance's address, and add the `http://localhost:3000` variant if you also run it locally. Set the four variables as server-side (on Vercel: sensitive) environment variables and redeploy; the sign-in buttons appear only for providers that are configured.

### Google (Gmail API)

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project.
2. **APIs & Services → Library:** enable the **Gmail API**.
3. **Google Auth Platform → Branding:** app name, support e-mail, and your instance's domain as an authorized domain. **Audience:** _External_ for personal Gmail accounts (_Internal_ if only one Google Workspace organization uses the instance).
4. **Data Access → Add or remove scopes:** add `https://www.googleapis.com/auth/gmail.modify` (read, organize, send; it cannot delete mail permanently). It is the only scope the app requests.
5. **Clients → Create client:** type _Web application_, authorized redirect URI `https://mail.example.com/api/mail/oauth/google/callback`. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
6. **Audience → Test users:** add every Gmail address that should be able to connect (up to 100) while the app is in _Testing_.

**Verification.** `gmail.modify` is a _restricted_ scope. Google states that authorizations of an app in _Testing_ expire after seven days, so people will be asked to **Sign In Again** weekly (Settings › Mail Accounts shows the button). Making the app available to any Gmail user requires Google's OAuth verification; for restricted scopes that includes a security assessment by a third party, which is not free. A personal or team instance can stay in _Testing_; _Internal_ apps of a Workspace organization need no verification. Without any of this, Gmail still works over IMAP with an app password.

### Microsoft (Outlook.com, Hotmail, Microsoft 365)

1. In the [Microsoft Entra admin center](https://entra.microsoft.com/) → **App registrations → New registration**. App registrations live in a Microsoft Entra directory; a personal Microsoft account without one can get it with a free Azure account.
2. **Supported account types:** _Accounts in any organizational directory and personal Microsoft accounts_. **Redirect URI:** platform _Web_, `https://mail.example.com/api/mail/oauth/microsoft/callback`.
3. **API permissions → Add a permission → Microsoft Graph → Delegated:** `Mail.ReadWrite`, `Mail.Send`, `User.Read`, `offline_access`. People grant them when they sign in.
4. **Certificates & secrets → New client secret.** Copy the secret's _value_ into `MICROSOFT_CLIENT_SECRET` and the _Application (client) ID_ from the overview into `MICROSOFT_CLIENT_ID`. Note the expiry date and replace the secret before it runs out; until then, sign-ins and token refreshes fail.

Personal accounts can consent right away. Work or school accounts of other organizations may be blocked from consenting to apps of unverified publishers, depending on their administrators' settings; publisher verification needs a Microsoft partner account.

**Removing an account** deletes its stored tokens. For Google, the app also revokes the grant; Microsoft offers no revocation for this kind of app, so people end the access under _account.live.com/consent/Manage_ (personal accounts) or _myapps.microsoft.com_ (work accounts).

## Coming with later phases

- **Phase 5:** point the Connect companion at your instance URL during pairing.

## Operator checklist

- Separate development, preview and production environments, each with its own database and keys.
- Never copy production data into development or test fixtures.
- Rotate any credential that was ever exposed — deleting it in a later commit does not un-publish it.
