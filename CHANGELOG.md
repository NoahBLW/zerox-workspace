# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the project uses [Semantic Versioning](https://semver.org/) from 1.0.

## [Unreleased]

## [0.1.0] — 2026-12-09 — Phase 1: Foundation

### Added

- Monorepo with npm workspaces: `apps/web`, `packages/ui`, `packages/core`.
- Design system: semantic color tokens for light, dark and increased contrast with seven accent colors, all text pairs contrast-tested (WCAG 2.2 AA); type scale adapted from the macOS text styles; Radix-based components (button, icon button, tooltip, menu, dialog, select, segmented control, swatch picker, command palette, keyboard shortcut caps, empty state, form rows).
- App shell: resizable and collapsible sidebar (remembered per browser), overlay sidebar on narrow windows, toolbar, skip link.
- Command palette (⌘K / Ctrl K) and keyboard shortcuts, including two-key navigation and a shortcut reference (?).
- Settings: appearance (System/Light/Dark), accent color, language (automatic, German, English).
- German and English UI with locale detection from the browser and no URL prefix.
- Honest "not available yet" states for Inbox, Chat, Projects and Agents, driven by the roadmap table.
- Landing page with project status, principles and roadmap.
- Security headers including a strict Content-Security-Policy.
- Privacy gate (`scripts/privacy-check.mjs`), gitleaks configuration, pre-commit and pre-push hooks, CI with secret scanning, typecheck, lint, unit, build and E2E/accessibility jobs.
- Documentation: architecture, installation, self-hosting, design system, performance measurements, privacy and secrets, roadmap.
- Production deployment on Vercel (<https://zerox-workspace.vercel.app>) and `npm run deploy:prod`, which deploys a clean `git archive` snapshot of the pushed `main` while the Git integration is unavailable.
