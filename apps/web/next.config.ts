import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

/**
 * Security headers for every response. The Content-Security-Policy for pages is
 * set per request by the proxy (src/proxy.ts, src/lib/csp.ts): signed-in pages
 * get a nonce, static pages a fixed policy. API responses never render HTML and
 * get the strictest possible policy below.
 */
const apiContentSecurityPolicy = "default-src 'none'; frame-ancestors 'none'";

/**
 * Received HTML mail, shown in a sandboxed iframe on the app's own pages
 * (app/api/mail/messages/[id]/body). No scripts, no forms, no frames, no
 * network access except inline (data:) images — and remote images only when
 * the person chose Load Remote Images. `sandbox` also applies when the
 * document is opened directly; allow-same-origin without allow-scripts only
 * lets the app measure the document's height.
 */
const mailBodyPolicy = (remoteImages: boolean) =>
  [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `img-src data:${remoteImages ? " https:" : ""}`,
    "font-src data:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
    "sandbox allow-popups allow-popups-to-escape-sandbox allow-same-origin",
  ].join("; ");
const mailBodyPath = "/api/mail/messages/:id/body";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  reactCompiler: true,
  // Workspace packages ship TypeScript source; Next compiles them like app code.
  transpilePackages: ["@repo/ui", "@repo/core", "@repo/types", "@repo/integrations"],
  // Mail protocol libraries run on the server only and are loaded from node_modules as they are.
  serverExternalPackages: ["imapflow", "nodemailer"],
  // The build type-checks app code only; tests are type-checked by `npm run typecheck`.
  typescript: { tsconfigPath: "tsconfig.build.json" },
  headers() {
    return Promise.resolve([
      { source: "/:path*", headers: securityHeaders },
      { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: apiContentSecurityPolicy }] },
      // Later entries override earlier ones for the same header.
      {
        source: mailBodyPath,
        headers: [
          { key: "Content-Security-Policy", value: mailBodyPolicy(false) },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
      {
        source: mailBodyPath,
        has: [{ type: "query", key: "images", value: "remote" }],
        headers: [{ key: "Content-Security-Policy", value: mailBodyPolicy(true) }],
      },
    ]);
  },
  redirects() {
    // Mail is the app's home, as in Apple Mail; until it ships, that page says so.
    return Promise.resolve([{ source: "/app", destination: "/app/inbox", permanent: false }]);
  },
};

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

export default withNextIntl(nextConfig);
