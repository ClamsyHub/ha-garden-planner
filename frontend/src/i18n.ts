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
/** Localized static prose with numbered placeholders for dynamic values. */
export function phrase(
  language: Language,
  german: string,
  english: string,
  values: readonly unknown[] = [],
): string {
  const pattern =
    language === "de"
      ? german
      : language === "en"
        ? english
        : (translatedText(language, "phrases", english) ?? english);
  return pattern.replace(/\{(\d+)\}/g, (original, index: string) =>
    Number(index) < values.length ? String(values[Number(index)]) : original,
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
const importErrorTranslations: Record<string, string> = {
  "Import file checksum does not match.":
    "Die Prüfsumme der Importdatei stimmt nicht überein.",
  "Invalid export envelope.": "Ungültige Struktur der Exportdatei.",
  "Unsupported exchange format version.":
    "Nicht unterstützte Version des Austauschformats.",
  "Unsupported exchange schema version.":
    "Nicht unterstützte Version des Datenschemas.",
  "Import contains unknown tables.": "Der Import enthält unbekannte Tabellen.",
  "Import must include every known table.":
    "Der Import muss alle erforderlichen Tabellen enthalten.",
  "Each import table must be a list.":
    "Jede Importtabelle muss eine Liste sein.",
  "Too many imported records.": "Zu viele importierte Datensätze.",
  "Invalid imported record envelope.": "Ungültige Datensatzstruktur.",
  "Duplicate record ID in import.": "Doppelte Datensatz-ID in der Importdatei.",
  "Unknown or missing record fields.":
    "Unbekannte oder fehlende Datensatzfelder.",
  "Expected a positive integer revision.":
    "Eine positive ganzzahlige Datensatzversion wird erwartet.",
  "Expected a timezone-aware timestamp.":
    "Ein Zeitstempel mit Zeitzone wird erwartet.",
  "Germination temperature bounds must be ordered.":
    "Die Keimtemperaturen müssen aufsteigend geordnet sein.",
  "Invalid month/day boundary.": "Ungültige Monats- oder Tagesgrenze.",
  "The uploaded file is not valid JSON.":
    "Die hochgeladene Datei enthält kein gültiges JSON.",
  "Imported variety belongs to a different plant.":
    "Die importierte Sorte gehört zu einer anderen Pflanze.",
  "Harvest context disagrees with its culture.":
    "Die Ernteangaben stimmen nicht mit der Kultur überein.",
  "Imported task relationships disagree.":
    "Die Verknüpfungen der importierten Aufgabe stimmen nicht überein.",
  "Only one layout per location is supported.":
    "Pro Standort ist nur eine Beetform zulässig.",
  "Imported planting and culture disagree.":
    "Beetbelegung und Kultur stimmen nicht überein.",
  "Imported categories must have unique values.":
    "Importierte Kategorien müssen eindeutige Werte haben.",
  "Imported plant category is missing.":
    "Die Kategorie einer importierten Pflanze fehlt.",
  "Choose another existing plant as neighbor.":
    "Als Nachbar muss eine andere vorhandene Pflanze gewählt werden.",
  "Neighbor relationships must be reciprocal.":
    "Nachbarschaftsbeziehungen müssen gegenseitig sein.",
  "Each culture requires one matching initial event.":
    "Jede Kultur benötigt genau ein passendes Anfangsereignis.",
  "Import conflict decisions no longer match the preview.":
    "Die Konfliktentscheidungen passen nicht mehr zur Vorschau.",
  "Invalid import conflict decisions.": "Ungültige Konfliktentscheidungen.",
  "Import exceeds 20 MiB.": "Die Datei überschreitet 20 MiB.",
  "JSON import exceeds the 256 MiB limit.":
    "Der JSON-Import überschreitet 256 MiB.",
  "Invalid import mode.": "Ungültiges Importverfahren.",
  "The import file has not been fully uploaded.":
    "Die Importdatei wurde nicht vollständig hochgeladen.",
  "Imported bed planting lacks family history.":
    "Der importierten Beetbelegung fehlen Angaben zur früheren Pflanzenfamilie.",
  "Imported culture lacks its historical snapshot.":
    "Der importierten Kultur fehlen historische Daten.",
  "Replace import requires explicit confirmation.":
    "Das Ersetzen der Daten erfordert eine ausdrückliche Bestätigung.",
  "Invalid import chunk encoding.": "Ungültige Kodierung des Dateiteils.",
  "Unexpected import chunk or upload position.":
    "Unerwarteter Dateiteil oder falsche Uploadposition.",
  "Import chunk exceeds the declared file size.":
    "Der Dateiteil überschreitet die angegebene Dateigröße.",
};
function importErrorText(language: Language, message: string): string {
  const context = message.match(/^([a-z_]+\[\d+\](?: \(.*?\))?): (.*)$/s);
  const detail = context?.[2] ?? message;
  const exact = importErrorTranslations[detail];
  let reason = exact ? phrase(language, exact, detail) : "";
  if (!reason) {
    const patterns: [RegExp, string, string][] = [
      [
        /^([a-z_]+) must be a finite number\.$/,
        "{0} muss eine endliche Zahl sein.",
        "{0} must be a finite number.",
      ],
      [
        /^([a-z_]+) must not be negative\.$/,
        "{0} darf nicht negativ sein.",
        "{0} must not be negative.",
      ],
      [
        /^([a-z_]+) must be an integer\.$/,
        "{0} muss eine ganze Zahl sein.",
        "{0} must be an integer.",
      ],
      [
        /^([a-z_]+) must not exceed ([a-z_]+)\.$/,
        "{0} darf {1} nicht überschreiten.",
        "{0} must not exceed {1}.",
      ],
      [
        /^([a-z_]+) must not be null\.$/,
        "{0} muss angegeben werden.",
        "{0} must not be null.",
      ],
      [
        /^([a-z_]+) must not be empty\.$/,
        "{0} darf nicht leer sein.",
        "{0} must not be empty.",
      ],
      [
        /^([a-z_]+) must be boolean\.$/,
        "{0} muss ein Ja-/Nein-Wert sein.",
        "{0} must be boolean.",
      ],
      [
        /^([a-z_]+) must be text of at most (\d+) characters\.$/,
        "{0} muss Text mit höchstens {1} Zeichen sein.",
        "{0} must be text of at most {1} characters.",
      ],
      [
        /^Unsupported ([a-z_]+)\.$/,
        "Nicht unterstützter Wert für {0}.",
        "Unsupported {0}.",
      ],
    ];
    for (const [pattern, german, english] of patterns) {
      const match = detail.match(pattern);
      if (match) {
        reason = phrase(
          language,
          german,
          english,
          match.slice(1).map((field) => label(language, field)),
        );
        break;
      }
    }
  }
  if (
    !reason &&
    detail.startsWith("Import contains a dangling relationship:")
  ) {
    reason =
      phrase(
        language,
        "Der Import enthält eine Verknüpfung zu einem fehlenden Datensatz.",
        "Import contains a dangling relationship.",
      ) +
      " " +
      detail.split(": ").slice(1).join(": ");
  }
  // Preserve unrecognised diagnostics for issue reports without hiding the localized error.
  if (!reason)
    reason =
      t(language, "invalid_data") +
      " " +
      phrase(language, "Technischer Hinweis", "Technical detail") +
      ": " +
      detail;
  return (
    phrase(
      language,
      "Importprüfung fehlgeschlagen.",
      "Import validation failed.",
    ) +
    " " +
    (context ? context[1] + ": " : "") +
    reason
  );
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
    return importErrorText(language, error.message);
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
