import deCatalog from "./locales/de.json" with { type: "json" };
import enCatalog from "./locales/en.json" with { type: "json" };
import { translatedText } from "./locale-catalog";
import { hostText } from "./host-i18n";
import type { Language } from "./types";

const de = deCatalog.ui;
const en = enCatalog.ui;
export type Key = keyof typeof de;
export function t(language: Language, key: string): string {
  const dict = language === "de" ? de : en;
  return (
    translatedText(language, "ui", key) ??
    dict[key as Key] ??
    hostText(language, key) ??
    key
  );
}
export function label(language: Language, value: string): string {
  const aliases: Record<string, string> = {
    soil: "soilTemperature",
    care: "careActivity",
    completed: "completedStatus",
    successful: "successful",
  };
  return t(language, aliases[value] ?? value);
}
export function errorText(language: Language, error: unknown): string {
  const code =
    error && typeof error === "object" && "code" in error
      ? String(error.code)
      : "";
  if (
    code === "invalid_import" &&
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return language === "de"
      ? `Importprüfung fehlgeschlagen. ${error.message}`
      : error.message;
  }
  if (code === "category_in_use") {
    const values = (
      error as { translation_placeholders?: { name?: string; plants?: string } }
    ).translation_placeholders;
    return t(language, "category_in_use")
      .replace("{name}", () => label(language, values?.name || ""))
      .replace("{plants}", () => values?.plants || "");
  }
  if (code === "plant_exists") {
    const placeholders =
      "translation_placeholders" in (error as object)
        ? (error as { translation_placeholders?: { name?: unknown } })
            .translation_placeholders
        : undefined;
    const name =
      typeof placeholders?.name === "string" ? placeholders.name : "";
    return name
      ? t(language, "plant_exists").replace("{name}", () => name)
      : t(language, "conflict");
  }
  const known = [
    "invalid_data",
    "not_found",
    "conflict",
    "storage_error",
    "unauthorized",
    "auth_required",
    "not_loaded",
  ];
  return t(language, known.includes(code) ? code : "unexpected");
}
