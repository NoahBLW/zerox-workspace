# Performance

Fast load times are a product requirement. This page records **measured** values and the conditions they were measured under. Numbers not listed here have not been measured.

## Targets

| Metric                                | Target   |
| ------------------------------------- | -------- |
| Lighthouse Performance (landing page) | ≥ 95     |
| Largest Contentful Paint              | < 2.5 s  |
| Interaction to Next Paint             | < 200 ms |
| Cumulative Layout Shift               | < 0.1    |

## Measurements

### 2026-12-09 — phase 1, production

Conditions: production deployment on Vercel (Hobby plan, static pages served from the CDN, `x-vercel-cache: HIT`), measured over the public internet from a workstation in Germany with Lighthouse 13.7.0 and Chrome 157 headless; mobile with default simulated throttling, desktop with `--preset=desktop`. The full Playwright suite (31 tests incl. axe-core) also passed against the deployment.

| Page            | Profile | Performance | Accessibility | Best practices | SEO     | FCP   | LCP   | TBT    | CLS | TTFB  |
| --------------- | ------- | ----------- | ------------- | -------------- | ------- | ----- | ----- | ------ | --- | ----- |
| `/`             | mobile  | 100         | 100           | 100            | 100     | 0.9 s | 0.9 s | 70 ms  | 0   | 20 ms |
| `/`             | desktop | 100         | 100           | 100            | 100     | 0.3 s | 0.3 s | 0 ms   | 0   | 20 ms |
| `/app/settings` | mobile  | 99          | 100           | 100            | 60 [^1] | 0.9 s | 0.9 s | 100 ms | 0   | 20 ms |

[^1]: The app is deliberately excluded from search engines (`noindex`), which Lighthouse scores as an SEO issue.

### 2026-12-09 — phase 1, local

Conditions: production build (`next build && next start`) on a local Linux workstation, Lighthouse 13.7.0 with Chrome 157 headless. _Mobile_ is Lighthouse's default mobile emulation with simulated throttling (slow 4G, 4× CPU slowdown); _desktop_ uses `--preset=desktop`. Local serving removes real network latency to a CDN, so production numbers can be slightly higher; the throttling simulation compensates for most of it.

| Page            | Profile | Performance | Accessibility | Best practices | SEO | FCP   | LCP   | TBT   | CLS |
| --------------- | ------- | ----------- | ------------- | -------------- | --- | ----- | ----- | ----- | --- |
| `/`             | mobile  | 100         | 100           | 100            | 100 | 0.8 s | 0.8 s | 60 ms | 0   |
| `/`             | desktop | 100         | 100           | 100            | 100 | 0.2 s | 0.2 s | 0 ms  | 0   |
| `/app/settings` | mobile  | 100         | 100           | 100            | —   | —     | 0.8 s | 90 ms | 0   |

JavaScript referenced by the HTML (gzip): landing page 180 KiB, `/app/settings` 277 KiB. About 157 KiB of that is the React 19 / Next.js 16 runtime shared by every page.

INP needs real interactions and is not part of a Lighthouse navigation run; it will be measured with field data once the app is deployed.

## How the numbers are achieved

- Every page is pre-rendered as static HTML per language; the only per-request work is the locale proxy.
- The landing page is a Server Component with no client code of its own and ships no translation runtime.
- Stored preferences are applied by an inline script before the first paint: no theme flash, no layout shift (CLS 0).
- System fonts on Apple and Windows devices; the Inter fallback is not preloaded, so those devices never download it.
- Client-side preference parsing avoids a schema library (−18 KiB on the landing page).
- Workspace packages are imported by subpath, so unused components are never bundled.

## Planned work

- Lazy-load the command palette and shortcut reference on first use (phase 8).
- Virtualized message lists, pagination and incremental sync for large inboxes (phase 3).
- Field measurement (Web Vitals) on the deployed app.

## Reproduce

```bash
npm run build && npm run start -- --port 3300      # in apps/web
npx lighthouse@13.7.0 http://localhost:3300/ --only-categories=performance,accessibility,best-practices,seo
```
