import { ACCENT_COLORS, LOCALES, THEME_PREFERENCES } from "@repo/core/preferences";
import { z } from "zod";

/**
 * Validation for every input that crosses into the server (Server Actions and
 * Route Handlers). Error messages are translation keys under `Validation.*`,
 * resolved in the UI, so the server never returns free text.
 */

const trimmed = z.string().transform((value) => value.trim());

export const emailSchema = trimmed
  .pipe(z.string().min(1, "emailRequired").max(254, "emailInvalid").pipe(z.email("emailInvalid")))
  .transform((value) => value.toLowerCase());

// bcrypt, which Supabase Auth uses, ignores bytes beyond 72.
export const newPasswordSchema = z
  .string()
  .min(8, "passwordTooShort")
  .max(72, "passwordTooLong")
  .refine((value) => value.trim().length > 0, "passwordTooShort");

export const currentPasswordSchema = z.string().min(1, "passwordRequired").max(72, "passwordTooLong");

const optionalName = trimmed.pipe(z.string().max(80, "nameTooLong")).transform((value) => value || null);

export const signInSchema = z.object({ email: emailSchema, password: currentPasswordSchema });
export const signUpSchema = z.object({ email: emailSchema, password: newPasswordSchema });
export const requestResetSchema = z.object({ email: emailSchema });
export const updatePasswordSchema = z
  .object({ password: newPasswordSchema, confirm: z.string() })
  .refine((data) => data.password === data.confirm, { message: "passwordMismatch", path: ["confirm"] });

export const profileSchema = z.object({ displayName: optionalName, workspaceName: optionalName });

export const preferencesSchema = z
  .object({
    theme: z.enum(THEME_PREFERENCES),
    accent: z.enum(ACCENT_COLORS),
    // "auto" follows the browser; stored as null
    locale: z.enum([...LOCALES, "auto"]).transform((value) => (value === "auto" ? null : value)),
  })
  .partial();

export const deleteAccountSchema = z.object({ password: currentPasswordSchema });

export type FieldErrors = Partial<Record<string, string>>;

/** A text value from form data; files or missing fields become "". */
export function formValue(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** Turns form data into a plain object and validates it; returns field-keyed message keys on failure. */
export function parseForm<T extends z.ZodType>(
  schema: T,
  formData: FormData,
  fields: string[],
): { ok: true; data: z.infer<T> } | { ok: false; fieldErrors: FieldErrors } {
  const raw = Object.fromEntries(fields.map((field) => [field, formValue(formData, field)]));
  const result = schema.safeParse(raw);
  if (result.success) return { ok: true, data: result.data };
  const fieldErrors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? "form");
    fieldErrors[field] ??= issue.message;
  }
  return { ok: false, fieldErrors };
}
