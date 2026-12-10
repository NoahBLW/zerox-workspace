/** Display helpers for mail lists and headers. Locale-aware, no server data. */

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes < 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** As in Mail: time today, "Yesterday", weekday this week, otherwise a short date. */
export function formatListDate(iso: string, locale: string, yesterday: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (sameDay(date, now)) return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(date);
  const previous = new Date(now);
  previous.setDate(now.getDate() - 1);
  if (sameDay(date, previous)) return yesterday;
  const days = (now.getTime() - date.getTime()) / 86_400_000;
  if (days < 6 && days > 0) return new Intl.DateTimeFormat(locale, { weekday: "long" }).format(date);
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric", year: "2-digit" }).format(date);
}

export function formatFullDate(iso: string | null, locale: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short" }).format(date);
}

export function formatAddress(a: { name: string | null; address: string }): string {
  if (!a.name) return a.address;
  return /[",<>@]/.test(a.name) ? `"${a.name.replace(/"/g, "")}" <${a.address}>` : `${a.name} <${a.address}>`;
}

export function displayName(a: { name: string | null; address: string | null } | null | undefined): string {
  return a?.name?.trim() || a?.address || "";
}
