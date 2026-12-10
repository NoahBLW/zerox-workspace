import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const FAKE_MAIL_API_PORT = 3091;
// Set PLAYWRIGHT_BASE_URL to run the suites against a deployment instead of a local build.
// Against a deployment only the public, read-only tests run (tagged @public): the others
// create and delete synthetic accounts and require the local Supabase stack.
const externalBaseURL = process.env.PLAYWRIGHT_BASE_URL;

/**
 * End-to-end tests run against a production build (`next build && next start`),
 * so they exercise the same static output that is deployed.
 *
 *   npm run test:e2e      desktop + mobile suites
 *   npm run screenshots   regenerates docs/screenshots (synthetic UI only, no personal data)
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  ...(externalBaseURL ? { grep: /@public/ } : {}),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: externalBaseURL ?? `http://localhost:${PORT}`,
    locale: "en-US",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
      testIgnore: [/responsive\.spec/, /screenshots\.spec/],
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      testMatch: /responsive\.spec/,
    },
    {
      name: "screenshots",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
      testMatch: /screenshots\.spec/,
    },
  ],
  webServer: externalBaseURL
    ? undefined
    : [
        {
          // Stand-in for Google's and Microsoft's sign-in and mail APIs, with synthetic mailboxes.
          command: "node ../../packages/integrations/src/mail/testing/fake-mail-api.ts",
          port: FAKE_MAIL_API_PORT,
          reuseExistingServer: !process.env.CI,
          env: { FAKE_MAIL_API_PORT: String(FAKE_MAIL_API_PORT) },
        },
        {
          command: `npm run build && npm run start -- --port ${PORT}`,
          port: PORT,
          reuseExistingServer: !process.env.CI,
          timeout: 240_000,
          env: {
            NEXT_TELEMETRY_DISABLED: "1",
            // Test-only: the app's OAuth clients point at the fake provider (ignored on production deployments).
            MAIL_OAUTH_TEST_SERVER: `http://127.0.0.1:${FAKE_MAIL_API_PORT}`,
            GOOGLE_CLIENT_ID: "fake-google-client",
            GOOGLE_CLIENT_SECRET: "fake-google-secret",
            MICROSOFT_CLIENT_ID: "fake-microsoft-client",
            MICROSOFT_CLIENT_SECRET: "fake-microsoft-secret",
          },
        },
      ],
});
