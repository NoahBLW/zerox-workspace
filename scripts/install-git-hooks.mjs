#!/usr/bin/env node
// Points git at the versioned hooks in .githooks/ so every clone gets the
// pre-commit and pre-push safety checks after `npm install`.
// Runs as the npm `prepare` script; it must never fail an install, because
// CI and Vercel install the project without a .git directory or without git.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

if (process.env.CI || process.env.VERCEL) process.exit(0);
if (!existsSync(".git")) process.exit(0);

try {
  execFileSync("git", ["config", "core.hooksPath", ".githooks"], { stdio: "ignore" });
  console.log("git hooks: using .githooks (pre-commit privacy + secret checks, pre-push scan)");
} catch {
  console.warn("git hooks: could not configure core.hooksPath; run `git config core.hooksPath .githooks`");
}
