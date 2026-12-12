import { html, nothing, type TemplateResult } from "lit";

// Sort before rendering: never move DOM nodes managed by Lit or change values.
// Keep the empty choice first. Compare the displayed, translated text.
const parsed = new WeakMap<TemplateStringsArray, TemplateStringsArray[]>();
const collators = new Map<string, Intl.Collator>();
function optionTemplates(value: unknown): TemplateResult[] {
  if (Array.isArray(value)) return value.flatMap(optionTemplates);
  if (!value || typeof value !== "object" || !("strings" in value)) return [];
  const template = value as TemplateResult;
  const marker = (i: number) => `\u0001${i}\u0002`;
  const source = template.strings.reduce(
    (s, part, i) => s + (i ? marker(i - 1) : "") + part,
    "",
  );
  const chunks =
    source.match(/<option\b[\s\S]*?<\/option>|\u0001\d+\u0002/g) ?? [];
  let cache = parsed.get(template.strings);
  if (!cache) {
    cache = [];
    parsed.set(template.strings, cache);
  }
  return chunks.flatMap((chunk, index) => {
    if (!chunk.startsWith("<option"))
      return optionTemplates(template.values[Number(chunk.slice(1, -1))]);
    const indices = [...chunk.matchAll(/\u0001(\d+)\u0002/g)].map((m) =>
      Number(m[1]),
    );
    const strings = (cache![index] ??= Object.assign(
      chunk.split(/\u0001\d+\u0002/g),
      { raw: chunk.split(/\u0001\d+\u0002/g) },
    ) as unknown as TemplateStringsArray);
    return [html(strings, ...indices.map((i) => template.values[i]))];
  });
}
function optionText(template: TemplateResult): {
  label: string;
  empty: boolean;
} {
  const value = (v: unknown): string =>
    v === nothing || v == null || typeof v === "boolean"
      ? ""
      : Array.isArray(v)
        ? v.map(value).join("")
        : String(v);
  const source = template.strings.reduce(
    (s, part, i) => s + (i ? value(template.values[i - 1]) : "") + part,
    "",
  );
  return {
    label: source
      .slice(source.indexOf(">") + 1, source.lastIndexOf("</option>"))
      .trim(),
    empty: /\bvalue=(?:""|''|\s|>)/.test(source),
  };
}
export function alphabeticalOptions(
  template: TemplateResult,
  language: string,
): TemplateResult[] {
  let collator = collators.get(language);
  if (!collator) {
    collator = new Intl.Collator(language, {
      numeric: true,
      sensitivity: "base",
    });
    collators.set(language, collator);
  }
  return optionTemplates(template)
    .map((template) => ({ template, ...optionText(template) }))
    .sort(
      (a, b) =>
        Number(b.empty) - Number(a.empty) || collator.compare(a.label, b.label),
    )
    .map((v) => v.template);
}
