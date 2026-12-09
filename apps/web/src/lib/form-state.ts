import type { AuthErrorKey } from "./auth-errors";
import type { FieldErrors } from "./validation";

/**
 * Result of a form Server Action. Messages are translation keys; the client
 * resolves them, so wording lives in messages/*.json only.
 */
export type FormErrorKey =
  AuthErrorKey | "signupInviteOnly" | "linkExpired" | "passwordIncorrect" | "rateLimitedAction" | "saveFailed";

export type FormState =
  | { status: "idle" }
  | { status: "error"; fieldErrors?: FieldErrors; formError?: FormErrorKey; values?: Record<string, string> }
  | { status: "success"; values?: Record<string, string> };

export const IDLE: FormState = { status: "idle" };
