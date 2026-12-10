# Roadmap

Built in eight phases. A phase is _done_ when its features work, its tests pass and it is deployed. The status shown in the app comes from [`packages/core/src/roadmap.ts`](../packages/core/src/roadmap.ts).

| #   | Phase                | Scope                                                                                                                                                             | Status      |
| --- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 1   | Foundation           | Monorepo, design system, app shell, command palette, settings (appearance, accent, language), CI, privacy gate and secret scanning, deployment                    | Done        |
| 2   | Accounts and setup   | Supabase Auth, per-user isolation with Row Level Security, settings sync, setup assistant, export and account deletion                                            | Done        |
| 3   | Unified inbox        | Gmail (API + OAuth), iCloud (IMAP/SMTP, app-specific passwords), Outlook (Graph), generic IMAP with auto-discovery; threads, compose, drafts, attachments, search | In progress |
| 4   | AI workspace         | Provider architecture, streaming chat, history, Markdown and code, model switching, saved prompts                                                                 | Planned     |
| 5   | Connect companion    | Desktop app for Windows/macOS/Linux; pairing, Ollama and LM Studio, local inference                                                                               | Planned     |
| 6   | Mail intelligence    | Opt-in categorization, priorities, summaries, reply drafts, deadline and invoice detection, rules, daily digest                                                   | Planned     |
| 7   | Projects and agents  | Projects, tasks (Kanban), documents, notes, automations, Herdr workspaces and agent status                                                                        | Planned     |
| 8   | Hardening and launch | Isolation and security tests, performance budgets, public demo with synthetic data, documentation, companion releases                                             | Planned     |

## Phase 3 in detail

| Part                                                                                                             | Status |
| ---------------------------------------------------------------------------------------------------------------- | ------ |
| iCloud and IMAP accounts: detection, app-specific passwords, encrypted credentials, connection test              | Done   |
| Unified inbox: mailboxes, list, reader, conversations, flags, archive and trash with Undo, search, attachments   | Done   |
| Composer: new message, reply, reply all, forward, drafts, attachments (plain text)                               | Done   |
| Gmail with Google sign-in (OAuth + Gmail API); needs a Google Cloud OAuth client and verification for public use | Done   |
| Outlook.com and Microsoft 365 (Microsoft Graph); needs a Microsoft Entra app registration                        | Done   |
| Formatted text in the composer, forwarding original attachments, server-side full-text search of message bodies  | Later  |

Background sync stays client-driven until a schedule is chosen in phase 6 (see [architecture](architecture.md#mail)).

## After every phase

Typecheck · lint · build · unit and E2E tests · secret scan · design review against the HIG · browser tests · documentation of results · traceable commits.
