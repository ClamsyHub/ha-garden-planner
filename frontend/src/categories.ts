import { label, t } from "./i18n";
import { text, type Entity, type Language } from "./types";
const defaults = ["vegetables", "herbs", "flowers", "fruit", "other"];
export function categoryLabel(
  value: string,
  records: Entity[],
  language: Language,
): string {
  if (!value) return t(language, "optional");
  const record = records.find((r) => text(r, "category_value") === value);
  const name = text(record, "name");
  return name && !(name === value && defaults.includes(value))
    ? name
    : label(language, value);
}
export function categoryOptions(records: Entity[], language: Language) {
  return records
    .map((r) => ({
      value: text(r, "category_value"),
      label: categoryLabel(text(r, "category_value"), records, language),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, language));
}
