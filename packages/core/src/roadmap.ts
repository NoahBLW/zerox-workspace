/**
 * Delivery phases and module availability — the single source the UI uses to
 * decide what it may present as working. A module is only `available` once
 * the code behind it exists and is tested; everything else is shown as
 * planned, never as a functioning placeholder.
 */

export const PHASE_KEYS = [
  "foundation",
  "accounts",
  "mail",
  "assistant",
  "connect",
  "smartMail",
  "projects",
  "hardening",
] as const;

export type PhaseKey = (typeof PHASE_KEYS)[number];
export type PhaseStatus = "done" | "inProgress" | "planned";

export interface Phase {
  readonly number: number;
  readonly key: PhaseKey;
  readonly status: PhaseStatus;
}

const STATUS: Record<PhaseKey, PhaseStatus> = {
  foundation: "inProgress",
  accounts: "planned",
  mail: "planned",
  assistant: "planned",
  connect: "planned",
  smartMail: "planned",
  projects: "planned",
  hardening: "planned",
};

export const PHASES: readonly Phase[] = PHASE_KEYS.map((key, index) => ({
  number: index + 1,
  key,
  status: STATUS[key],
}));

export const MODULES = {
  inbox: { phase: "mail", available: false },
  chat: { phase: "assistant", available: false },
  projects: { phase: "projects", available: false },
  agents: { phase: "projects", available: false },
  settings: { phase: "foundation", available: true },
} as const satisfies Record<string, { phase: PhaseKey; available: boolean }>;

export type ModuleId = keyof typeof MODULES;

export function phase(key: PhaseKey): Phase {
  const found = PHASES.find((p) => p.key === key);
  if (!found) throw new Error(`Unknown phase: ${key}`);
  return found;
}

export function completedPhaseCount(): number {
  return PHASES.filter((p) => p.status === "done").length;
}
