"use client";

import { FormGroup, FormRow } from "@repo/ui/form-group";
import { Select } from "@repo/ui/select";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { setLocaleChoice, useLocaleChoice } from "@/lib/locale-preference";

export function LanguageSettings() {
  const t = useTranslations("Settings.language");
  const choice = useLocaleChoice();
  const labelId = useId();

  return (
    <FormGroup title={t("heading")}>
      <FormRow label={t("label")} labelId={labelId} description={t("description")}>
        <Select
          label={t("label")}
          labelledBy={labelId}
          value={choice}
          onValueChange={(choice) => void setLocaleChoice(choice)}
          options={[
            { value: "auto", label: t("auto") },
            { value: "de", label: t("de") },
            { value: "en", label: t("en") },
          ]}
        />
      </FormRow>
    </FormGroup>
  );
}
