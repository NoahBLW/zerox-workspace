# Contributing

Thanks for helping. This project values working software, honest scope and careful handling of personal data.

## Before you start

1. Read the [architecture](docs/architecture.md) and the [design system](docs/design-system.md).
2. Set up the project with the [installation guide](docs/installation.md), including gitleaks and a noreply commit address.
3. For anything larger than a small fix, open an issue first to agree on the approach.

## Ground rules

- **No fake features.** Do not add UI that looks functional but is not. Unbuilt modules stay marked as planned (`packages/core/src/roadmap.ts`).
- **No personal data.** Use synthetic data only (`example.com`, invented names). Never commit real mail, tokens, keys, exports or logs. The hooks and CI will block it — do not bypass them with `--no-verify`.
- **Accessibility is a requirement.** Keyboard access, visible focus, labels for icon-only controls, 4.5:1 text contrast. New color tokens need a contrast test.
- **Every UI string in both languages.** Add keys to `apps/web/messages/en.json` and `de.json`; a test enforces parity.
- **Security first.** Validate server inputs, keep secrets server-side, treat received mail as untrusted.

## Workflow

```bash
git switch -c feat/short-description
# … make changes …
npm run check          # typecheck, lint, format, unit tests, privacy check, build
npm run test:e2e       # browser and accessibility tests
```

Commits use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `chore:`, `test:`, `refactor:`). Keep commits focused; explain _why_ in the body when it is not obvious.

Pull requests should describe the change, link the issue, include screenshots for UI changes (light and dark), and pass CI.

## Code style

- TypeScript strict mode, no `any` without a comment explaining why.
- Prettier formats, ESLint (type-aware, React Hooks, jsx-a11y, Next.js) lints — both run in CI.
- Server Components by default; add `"use client"` only where interaction needs it.
- Shared logic goes to `packages/core` (no React, no DOM), shared UI to `packages/ui`.

## License

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
