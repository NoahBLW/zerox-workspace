# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub: **Security → Report a vulnerability** on this repository. Do not open a public issue, pull request or discussion for security problems.

Include what you found, how to reproduce it, and the impact you expect. You will get an acknowledgement as soon as possible; fixes are released before details are published.

## Supported versions

The project is pre-1.0. Only the latest commit on `main` and the current production deployment receive security fixes.

## Scope

In scope: the web app, the companion (once released), the database policies and the build and release pipeline in this repository.
Out of scope: third-party services (Vercel, Supabase, mail and AI providers) — report those to the respective vendor.

## Security model (summary)

- Strict per-user isolation, enforced in the database with Row Level Security and again in server code (from phase 2).
- Integration credentials are encrypted at rest and never sent to the browser.
- Received mail and attachments are untrusted data and never trigger actions on their own; sending or deleting mail always needs explicit confirmation.
- The desktop companion only performs allowlisted operations over an outbound connection; it is not a remote-access tool.
- Strict Content-Security-Policy and security headers on every response.
- Secret scanning (gitleaks) and a personal-data gate on every commit, push and CI run.

If a secret is ever exposed, it is treated as compromised and rotated — removing it from the repository alone is not sufficient.

Details: [architecture](docs/architecture.md) · [privacy and secrets](docs/privacy-and-secrets.md).
