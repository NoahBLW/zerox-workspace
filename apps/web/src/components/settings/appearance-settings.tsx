"use client";

import { ACCENT_COLORS, THEME_PREFERENCES } from "@repo/core/preferences";
import { FormGroup, FormRow } from "@repo/ui/form-group";
import { SegmentedControl } from "@repo/ui/segmented-control";
import { SwatchPicker } from "@repo/ui/swatch-picker";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { setAccentColor, setThemePreference, useAccentColor, useThemePreference } from "@/lib/client-preferences";

const ICONS = { system: <Monitor aria-hidden />, light: <Sun aria-hidden />, dark: <Moon aria-hidden /> };

/**
 * Appearance defaults to "System" (HIG › Dark Mode). An explicit Light/Dark
 * override exists because people use one browser for several contexts; it is
 * a deliberate, documented trade-off against the HIG advice.
 */
export function AppearanceSettings() {
  const t = useTranslations("Settings");
  const theme = useThemePreference();
  const accent = useAccentColor();

  return (
    <FormGroup title={t("appearance.heading")}>
      <FormRow label={t("appearance.label")} description={t("appearance.description")}>
        <SegmentedControl
          label={t("appearance.label")}
          value={theme}
          onValueChange={setThemePreference}
          options={THEME_PREFERENCES.map((value) => ({ value, label: t(`appearance.${value}`), icon: ICONS[value] }))}
        />
      </FormRow>
      <FormRow label={t("accent.label")} description={t("accent.description")}>
        <SwatchPicker
          label={t("accent.label")}
          value={accent}
          onValueChange={setAccentColor}
          swatches={ACCENT_COLORS.map((value) => ({
            value,
            label: t(`accent.${value}`),
            color: `var(--zx-swatch-${value})`,
          }))}
        />
      </FormRow>
    </FormGroup>
  );
}
