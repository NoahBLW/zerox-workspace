/**
 * Every table that holds data owned by a user must appear here and in the export
 * route (src/app/api/account/export/route.ts). tests/isolation.test.ts compares
 * this list with the database, so a new table cannot be forgotten silently.
 */
export const EXPORTED_TABLES = ["profiles", "mail_accounts", "mail_folders", "mail_messages"] as const;
