#!/usr/bin/env node
/**
 * Deploys a clean snapshot of the current commit to Vercel with the Vercel CLI.
 *
 *   node scripts/deploy-snapshot.mjs           preview deployment
 *   node scripts/deploy-snapshot.mjs --prod    production deployment (main only, must be pushed)
 *
 * Why a snapshot: the snapshot is created with `git archive`, so it contains
 * exactly the committed files — no local env files, build output or other
 * untracked state can be uploaded. It is the fallback while the Git integration
 * cannot be used (see docs/self-hosting.md › Deploying without the Git integration);
 * with the integration connected, pushes deploy automatically instead.
 *
 * Requires: a linked project (`vercel link` creates .vercel/project.json) and a
 * logged-in Vercel CLI.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const prod = process.argv.includes("--prod");
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const fail = (message) => {
  console.error(`deploy-snapshot: ${message}`);
  process.exit(1);
};

if (git("status", "--porcelain"))
  fail("uncommitted changes — commit or stash them first, the snapshot must equal a commit.");
if (!existsSync(".vercel/project.json")) fail("project not linked — run `vercel link` first.");

const sha = git("rev-parse", "HEAD");
const branch = git("rev-parse", "--abbrev-ref", "HEAD");

if (prod) {
  if (branch !== "main") fail(`production deploys come from main, not "${branch}".`);
  git("fetch", "--quiet", "origin", "main");
  if (git("rev-parse", "origin/main") !== sha)
    fail("HEAD is not pushed to origin/main — push first so production matches the repository.");
}

const dir = mkdtempSync(path.join(tmpdir(), "zx-deploy-"));
try {
  const tar = path.join(dir, "snapshot.tar");
  const root = path.join(dir, "src");
  mkdirSync(root);
  git("archive", "--format=tar", "-o", tar, "HEAD");
  execFileSync("tar", ["-xf", tar, "-C", root]);
  rmSync(tar);
  cpSync(".vercel/project.json", path.join(root, ".vercel", "project.json"));

  console.log(`deploy-snapshot: ${prod ? "production" : "preview"} deployment of ${sha.slice(0, 7)} (${branch})`);
  const args = ["deploy", "--yes", "--meta", `commit=${sha}`, "--meta", "source=snapshot"];
  if (prod) args.push("--prod");
  execFileSync("vercel", args, { cwd: root, stdio: "inherit" });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
