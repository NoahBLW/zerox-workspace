#!/usr/bin/env node
/**
 * Writes apps/web/.env.local for the LOCAL Supabase stack (`npm run db:start`).
 * The local keys are development defaults that only work against 127.0.0.1;
 * the file is git-ignored and blocked by the privacy check all the same.
 * Never point this at a hosted project.
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const status = JSON.parse(execFileSync("supabase", ["status", "--output", "json"], { encoding: "utf8" }));
const url = status.API_URL;
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
  console.error(`local-env: refusing to write keys for a non-local API URL (${url}).`);
  process.exit(1);
}

const target = "apps/web/.env.local";
const keep = existsSync(target)
  ? readFileSync(target, "utf8")
      .split("\n")
      .filter(
        (line) =>
          line &&
          !/^(SUPABASE_URL|SUPABASE_PUBLISHABLE_KEY|SUPABASE_SECRET_KEY|NEXT_PUBLIC_SITE_URL|MAIL_ALLOW_LOCAL_TEST_SERVER)=/.test(
            line,
          ),
      )
  : [];

const lines = [
  "# Local development only — written by `npm run db:env`. Never commit.",
  "NEXT_PUBLIC_SITE_URL=http://localhost:3000",
  `SUPABASE_URL=${url}`,
  `SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY}`,
  `SUPABASE_SECRET_KEY=${status.SECRET_KEY}`,
  // Lets the app connect to the GreenMail test server on this machine (npm run mail:start). Never in production.
  "MAIL_ALLOW_LOCAL_TEST_SERVER=true",
  ...keep.filter((line) => !line.startsWith("# Local development only")),
];
// A random development key for stored mail credentials, kept across runs so connected test accounts stay readable.
if (!lines.some((line) => line.startsWith("CREDENTIALS_KEY=")))
  lines.push(`CREDENTIALS_KEY=${randomBytes(32).toString("base64")}`);
writeFileSync(target, `${lines.join("\n")}\n`, { mode: 0o600 });
console.log(`local-env: wrote ${target} for ${url}`);
