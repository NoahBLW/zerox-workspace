# Installation (development)

This guide sets up a local development environment. To run your own production instance, see [self-hosting](self-hosting.md).

## Requirements

| Tool     | Version                        | Why                                                               |
| -------- | ------------------------------ | ----------------------------------------------------------------- |
| Node.js  | 24 or newer (`.nvmrc` pins 26) | Runtime and build                                                 |
| npm      | bundled with Node              | Workspaces and scripts                                            |
| git      | any recent                     | Source control and hooks                                          |
| gitleaks | 8.x                            | Secret scanning in the git hooks — commits are blocked without it |

Install gitleaks from its [releases](https://github.com/gitleaks/gitleaks/releases) (verify the checksum) or your package manager (`brew install gitleaks`, `pacman -S gitleaks`, `scoop install gitleaks`).

## Setup

```bash
git clone <repository-url> zerox-workspace
cd zerox-workspace
npm install
cp .env.example apps/web/.env.local
npm run dev
```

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
npx playwright install chromium --only-shell   # once, from apps/web
npm run test:e2e                           # builds the app, then runs browser tests
```

## Troubleshooting

| Symptom                                     | Fix                                                                                                                  |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `pre-commit: gitleaks is not installed`     | Install gitleaks (see above) and retry. Do not bypass the hook.                                                      |
| `privacy-check: blocked`                    | The message names the file and line. Replace real data with `example.com` addresses or remove the file.              |
| Playwright cannot launch a browser on Linux | Run `npx playwright install --with-deps chromium` (needs sudo for system libraries) or use a supported distribution. |
| Port 3000 is in use                         | `npm run dev -- --port 3001`                                                                                         |
