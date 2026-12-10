# Installation (development)

This guide sets up a local development environment. To run your own production instance, see [self-hosting](self-hosting.md).

## Requirements

| Tool         | Version                        | Why                                                               |
| ------------ | ------------------------------ | ----------------------------------------------------------------- |
| Node.js      | 24 or newer (`.nvmrc` pins 26) | Runtime and build                                                 |
| npm          | bundled with Node              | Workspaces and scripts                                            |
| git          | any recent                     | Source control and hooks                                          |
| gitleaks     | 8.x                            | Secret scanning in the git hooks — commits are blocked without it |
| Docker       | any recent                     | Runs the local Supabase stack                                     |
| Supabase CLI | 3.x                            | Local database, migrations, type generation                       |

Install gitleaks from its [releases](https://github.com/gitleaks/gitleaks/releases) (verify the checksum) or your package manager (`brew install gitleaks`, `pacman -S gitleaks`, `scoop install gitleaks`).

## Setup

```bash
git clone <repository-url> zerox-workspace
cd zerox-workspace
npm install
npm run db:start      # local Supabase in Docker; applies supabase/migrations
npm run db:env        # writes apps/web/.env.local for the local stack
npm run dev
```

Sign-up e-mails are caught locally by Mailpit: <http://127.0.0.1:54324>. After changing the schema, run `npm run db:reset` (re-applies migrations) and `npm run db:types` (regenerates `packages/types/src/database.ts`).

`npm install` runs `scripts/install-git-hooks.mjs`, which points git at `.githooks/`. Check it with `git config core.hooksPath` (expected: `.githooks`).

Open <http://localhost:3000> for the landing page and <http://localhost:3000/app> for the app.

## Use a noreply commit address

Commit metadata is public. Configure the repository to use your GitHub noreply address (find it under GitHub → Settings → Emails):

```bash
git config user.email "<id>+<username>@users.noreply.github.com"
```

The pre-push hook rejects commits whose author or committer address is not a noreply address.

## Optional: a private denylist

Add personal terms (your real name, personal addresses) to `.git/info/private-denylist`, one per line. The pre-commit hook blocks any staged file that contains them. The file lives inside `.git/`, so it is never committed itself.

## Tests

```bash
npm test                                   # unit tests
npm run test:db                            # database security + isolation (needs db:start)
npm run mail:start                         # GreenMail test mail server in Docker (127.0.0.1 only)
npm run test:mail                          # IMAP/SMTP integration tests (needs mail:start)
npx playwright install chromium --only-shell   # once, from apps/web
npm run test:e2e                           # builds the app, then runs browser tests (needs db:start and mail:start)
```

`npm run db:env` also writes a random development `CREDENTIALS_KEY` and allows the local test mail server. To try mail by hand, start GreenMail, then add an account in the app with any `@example.test` address created through GreenMail's API (`http://127.0.0.1:3080/api/user`), server `127.0.0.1`, IMAP port 3993 and SMTP port 3465. Never connect a real mailbox to a development database.

## Troubleshooting

| Symptom                                     | Fix                                                                                                                  |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `pre-commit: gitleaks is not installed`     | Install gitleaks (see above) and retry. Do not bypass the hook.                                                      |
| `privacy-check: blocked`                    | The message names the file and line. Replace real data with `example.com` addresses or remove the file.              |
| Playwright cannot launch a browser on Linux | Run `npx playwright install --with-deps chromium` (needs sudo for system libraries) or use a supported distribution. |
| Port 3000 is in use                         | `npm run dev -- --port 3001`                                                                                         |
