import type { routing } from "./i18n/routing";
import type messages from "../messages/en.json";

// Type-safe translations: t("Nav.inbox") is checked against messages/en.json.
declare module "next-intl" {
  interface AppConfig {
    Locale: (typeof routing.locales)[number];
    Messages: typeof messages;
  }
}
