#!/usr/bin/env node
/**
 * Privacy gate for a public repository.
 *
 * gitleaks finds credentials. This script covers what gitleaks does not:
 * personal data and files that must never be published, even if they are
 * not "secrets" in the technical sense.
 *
 *   node scripts/privacy-check.mjs --staged            files staged for commit (pre-commit hook)
 *   node scripts/privacy-check.mjs --all               every tracked file (CI, `npm run privacy:check`)
 *   node scripts/privacy-check.mjs --commits A..B      author/committer metadata of commits (pre-push hook)
 *
 * Checks
 *   1. Forbidden paths: env files, keys, databases, dumps, exports, mail files, logs.
 *   2. Oversized files (likely data, not source).
 *   3. Real e-mail addresses. Only synthetic domains (RFC 2606/6761) and GitHub
 *      noreply addresses are allowed in content.
 *   4. Absolute home-directory paths, which leak local usernames.
 *   5. A private, local-only denylist in .git/info/private-denylist (one literal
 *      term per line, e.g. your real name or personal address). It lives inside
 *      .git/, so it can never be committed itself.
 *   6. Commit metadata: author and committer e-mails must be noreply addresses.
 *
 * Exit code 1 blocks the commit or push. Findings never print a denylisted term.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const MAX_FILE_BYTES = 3 * 1024 * 1024;

const FORBIDDEN_PATHS = [
  { re: /(^|\/)\.env(\.(?!example$)[^/]*)?$/, why: "environment file (only .env.example may be committed)" },
  { re: /\.(pem|key|p8|p12|pfx|jks|keystore|kdbx)$/i, why: "private key or certificate store" },
  { re: /(^|\/)id_(rsa|ecdsa|ed25519)(\.pub)?$/, why: "SSH key" },
  { re: /(^|\/)(credentials|client_secret|service-account|oauth)[^/]*\.json$/i, why: "credentials file" },
  { re: /\.(sqlite3?|db|db-journal|db-wal|db-shm|dump|bak|backup)$/i, why: "database file or dump" },
  { re: /\.sql\.gz$/i, why: "database dump" },
  { re: /(^|\/)\.(vercel|supabase)\//, why: "hosting/backend tool state (contains project and auth data)" },
  { re: /(^|\/)(exports|data-exports|backups|user-data)\//, why: "data export directory" },
  { re: /\.(eml|emlx|mbox|msg|pst)$/i, why: "mail data", allowIf: /(^|\/)fixtures\/synthetic\// },
  { re: /\.log$/i, why: "log file (may contain personal data)" },
];

// Domains reserved for documentation and testing (RFC 2606, RFC 6761) plus
// GitHub's noreply domain. Every other address in content is treated as real.
const ALLOWED_EMAIL_DOMAIN =
  /(^|\.)(example\.(com|org|net)|example|test|invalid|localhost|users\.noreply\.github\.com)$/i;
const ALLOWED_EMAILS = new Set(["git@github.com"]);
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g;
const ASSET_SUFFIX = /\.(png|jpe?g|gif|svg|webp|avif|ico)$/i;

const HOME_PATH = /(?:\/home\/|\/Users\/|[A-Z]:\\Users\\)([A-Za-z0-9._-]+)/g;
const PLACEHOLDER_USERS = new Set(["user", "you", "me", "runner", "example", "username", "name", "USER", "shared"]);

const COMMIT_EMAIL_OK = /(@users\.noreply\.github\.com|^noreply@github\.com)$/i;

const args = process.argv.slice(2);
const mode = args.includes("--all") ? "all" : args.includes("--commits") ? "commits" : "staged";
const findings = [];

function git(gitArgs, opts = {}) {
  return execFileSync("git", gitArgs, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
}

function gitDir() {
  try {
    return git(["rev-parse", "--git-dir"]).trim();
  } catch {
    return null;
  }
}

function loadDenylist() {
  const dir = gitDir();
  if (!dir) return [];
  const file = path.join(dir, "info", "private-denylist");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length >= 3 && !l.startsWith("#"))
    .map((l) => l.toLowerCase());
}

function mask(term) {
  return term.length <= 4 ? "****" : `${term.slice(0, 2)}…${term.slice(-1)} (${term.length} chars)`;
}

function report(file, problem) {
  findings.push(`  ${file}: ${problem}`);
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

function checkPath(file) {
  for (const rule of FORBIDDEN_PATHS) {
    if (rule.re.test(file) && !(rule.allowIf && rule.allowIf.test(file))) {
      report(file, `forbidden file type — ${rule.why}`);
    }
  }
}

function checkContent(file, buf, denylist) {
  if (buf.length > MAX_FILE_BYTES) {
    report(file, `file is ${(buf.length / 1024 / 1024).toFixed(1)} MB (limit 3 MB) — data does not belong in the repo`);
  }
  if (buf.includes(0)) return; // binary: path and size checks only
  const text = buf.toString("utf8");

  for (const match of text.matchAll(EMAIL)) {
    const [address, domain] = match;
    if (ALLOWED_EMAILS.has(address.toLowerCase())) continue;
    if (ALLOWED_EMAIL_DOMAIN.test(domain) || ASSET_SUFFIX.test(domain)) continue;
    report(
      file,
      `line ${lineOf(text, match.index)}: e-mail address with real domain "@${domain}" — use an example.com address`,
    );
  }

  for (const match of text.matchAll(HOME_PATH)) {
    if (PLACEHOLDER_USERS.has(match[1])) continue;
    report(file, `line ${lineOf(text, match.index)}: absolute home-directory path (leaks a local username)`);
  }

  const lower = text.toLowerCase();
  for (const term of denylist) {
    const at = lower.indexOf(term);
    if (at !== -1) report(file, `line ${lineOf(text, at)}: contains private denylisted term ${mask(term)}`);
  }
}

function checkStaged(denylist) {
  const out = git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]);
  const files = out.split("\0").filter(Boolean);
  for (const file of files) {
    checkPath(file);
    const lowerPath = file.toLowerCase();
    for (const term of denylist) if (lowerPath.includes(term)) report(file, `path contains private term ${mask(term)}`);
    const blob = execFileSync("git", ["show", `:${file}`], { maxBuffer: 64 * 1024 * 1024 });
    checkContent(file, blob, denylist);
  }
  return files.length;
}

function checkAll(denylist) {
  const files = git(["ls-files", "-z"]).split("\0").filter(Boolean);
  for (const file of files) {
    checkPath(file);
    if (!existsSync(file) || !statSync(file).isFile()) continue;
    checkContent(file, readFileSync(file), denylist);
  }
  return files.length;
}

function checkCommits(range, denylist) {
  const log = git(["log", "--format=%H%x00%ae%x00%ce%x00%B%x1e", range]);
  const commits = log
    .split("\x1e")
    .map((c) => c.trim())
    .filter(Boolean);
  for (const entry of commits) {
    const [sha, author, committer, message = ""] = entry.split("\0");
    const short = sha.slice(0, 8);
    for (const [role, email] of [
      ["author", author],
      ["committer", committer],
    ]) {
      if (!COMMIT_EMAIL_OK.test(email)) {
        report(
          `commit ${short}`,
          `${role} e-mail is not a GitHub noreply address — set \`git config user.email <id>+<login>@users.noreply.github.com\``,
        );
      }
    }
    const lower = message.toLowerCase();
    for (const term of denylist)
      if (lower.includes(term)) report(`commit ${short}`, `message contains private term ${mask(term)}`);
  }
  return commits.length;
}

const denylist = loadDenylist();
const range = mode === "commits" ? args[args.indexOf("--commits") + 1] : undefined;
if (mode === "commits" && !range) {
  console.error("privacy-check: --commits needs a revision range, e.g. origin/main..HEAD");
  process.exit(2);
}
const count =
  mode === "all" ? checkAll(denylist) : mode === "commits" ? checkCommits(range, denylist) : checkStaged(denylist);

if (findings.length > 0) {
  console.error(`\nprivacy-check: blocked — ${findings.length} finding(s) in ${mode} check:\n`);
  console.error(findings.join("\n"));
  console.error(
    "\nRemove the data (and rewrite history if it was ever committed). If a secret was ever pushed, treat it as compromised and rotate it — deleting it in a later commit is not enough.\n",
  );
  process.exit(1);
}

const scope = mode === "commits" ? "commit(s)" : "file(s)";
const extra =
  denylist.length > 0
    ? `, private denylist: ${denylist.length} term(s)`
    : ", no private denylist (.git/info/private-denylist)";
console.log(`privacy-check: ok — ${count} ${scope} checked (${mode}${extra})`);
