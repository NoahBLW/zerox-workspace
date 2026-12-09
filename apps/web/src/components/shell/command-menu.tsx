"use client";

import { ACCENT_COLORS, THEME_PREFERENCES, type AccentColor, type ThemePreference } from "@repo/core/preferences";
import type { ShortcutId } from "@repo/core/shortcuts";
import { CommandGroup, CommandItem, CommandPalette } from "@repo/ui/command-palette";
import { ArrowUpRight, Check, Globe, Keyboard, Monitor, Moon, PanelLeft, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { setAccentColor, setThemePreference, useAccentColor, useThemePreference } from "@/lib/client-preferences";
import { setLocaleChoice, useLocaleChoice, type LocaleChoice } from "@/lib/locale-preference";
import { ALL_NAV } from "@/lib/navigation-items";
import { useShortcutKeys } from "@/lib/use-shortcut-keys";

const THEME_ICONS: Record<ThemePreference, typeof Sun> = { system: Monitor, light: Sun, dark: Moon };
const THEME_COMMANDS = { system: "themeSystem", light: "themeLight", dark: "themeDark" } as const;
const LOCALE_COMMANDS: Record<LocaleChoice, "languageAuto" | "languageEn" | "languageDe"> = {
  auto: "languageAuto",
  en: "languageEn",
  de: "languageDe",
};

/**
 * The ⌘K command palette. Every command here is real and runs immediately;
 * modules that are not built yet are reachable but say so on arrival.
 */
export function CommandMenu({
  open,
  onOpenChange,
  run,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  run: (id: ShortcutId) => void;
}) {
  const t = useTranslations();
  const router = useRouter();
  const keys = useShortcutKeys();
  const theme = useThemePreference();
  const accent = useAccentColor();
  const localeChoice = useLocaleChoice();

  const perform = (action: () => void) => () => {
    onOpenChange(false);
    action();
  };
  const selected = (active: boolean) => (active ? <Check aria-hidden className="text-inherit" /> : null);

  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      label={t("Palette.label")}
      placeholder={t("Palette.placeholder")}
      emptyText={t("Palette.empty")}
    >
      <CommandGroup heading={t("Palette.groups.navigation")}>
        {ALL_NAV.map((item) => {
          const Icon = item.icon;
          return (
            <CommandItem
              key={item.id}
              value={`go ${item.id} ${t(`Nav.${item.id}`)}`}
              icon={<Icon aria-hidden />}
              shortcut={keys(item.shortcut)}
              onSelect={perform(() => router.push(item.href))}
            >
              {t(`Palette.commands.${item.shortcut}`)}
            </CommandItem>
          );
        })}
      </CommandGroup>

      <CommandGroup heading={t("Palette.groups.view")}>
        <CommandItem
          value="toggle sidebar"
          icon={<PanelLeft aria-hidden />}
          shortcut={keys("toggleSidebar")}
          onSelect={perform(() => run("toggleSidebar"))}
        >
          {t("Palette.commands.toggleSidebar")}
        </CommandItem>
      </CommandGroup>

      <CommandGroup heading={t("Palette.groups.appearance")}>
        {THEME_PREFERENCES.map((option) => {
          const Icon = THEME_ICONS[option];
          return (
            <CommandItem
              key={option}
              value={`appearance theme ${option} ${t(`Palette.commands.${THEME_COMMANDS[option]}`)}`}
              icon={<Icon aria-hidden />}
              onSelect={perform(() => setThemePreference(option))}
            >
              <span className="flex items-center justify-between gap-2">
                {t(`Palette.commands.${THEME_COMMANDS[option]}`)}
                {selected(theme === option)}
              </span>
            </CommandItem>
          );
        })}
      </CommandGroup>

      <CommandGroup heading={t("Palette.groups.accent")}>
        {ACCENT_COLORS.map((color: AccentColor) => (
          <CommandItem
            key={color}
            value={`accent color ${color} ${t(`Settings.accent.${color}`)}`}
            icon={
              <span
                aria-hidden
                className="size-3.5 rounded-full shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.25)]"
                style={{ backgroundColor: `var(--zx-swatch-${color})` }}
              />
            }
            onSelect={perform(() => setAccentColor(color))}
          >
            <span className="flex items-center justify-between gap-2">
              {t("Palette.commands.accent", { color: t(`Settings.accent.${color}`) })}
              {selected(accent === color)}
            </span>
          </CommandItem>
        ))}
      </CommandGroup>

      <CommandGroup heading={t("Palette.groups.language")}>
        {(["auto", "en", "de"] as const).map((choice) => (
          <CommandItem
            key={choice}
            value={`language ${choice} ${t(`Palette.commands.${LOCALE_COMMANDS[choice]}`)}`}
            icon={<Globe aria-hidden />}
            onSelect={perform(() => void setLocaleChoice(choice))}
          >
            <span className="flex items-center justify-between gap-2">
              {t(`Palette.commands.${LOCALE_COMMANDS[choice]}`)}
              {selected(localeChoice === choice)}
            </span>
          </CommandItem>
        ))}
      </CommandGroup>

      <CommandGroup heading={t("Palette.groups.help")}>
        <CommandItem
          value="keyboard shortcuts help"
          icon={<Keyboard aria-hidden />}
          shortcut={keys("shortcuts")}
          onSelect={perform(() => run("shortcuts"))}
        >
          {t("Palette.commands.shortcuts")}
        </CommandItem>
        <CommandItem
          value="website home"
          icon={<ArrowUpRight aria-hidden />}
          onSelect={perform(() => router.push("/"))}
        >
          {t("Palette.commands.website")}
        </CommandItem>
      </CommandGroup>
    </CommandPalette>
  );
}
