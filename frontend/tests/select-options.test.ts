import { describe, it, expect } from "vitest";
import { html, type TemplateResult } from "lit";
import { alphabeticalOptions } from "../src/select-options";
const label = (v: TemplateResult) =>
  v.strings
    .reduce((s, p, i) => s + (i ? String(v.values[i - 1] ?? "") : "") + p, "")
    .split(">")
    .slice(1)
    .join(">")
    .replace("</option>", "")
    .trim();
describe("translated dropdown choices", () => {
  it("sorts mixed static and dynamic options by label, retaining empty choice and selected values", () => {
    const values = [
      { id: "z", name: "Äpfel" },
      { id: "a", name: "Zucchini" },
    ];
    const result = alphabeticalOptions(
      html`<option value="">Alle</option>
        ${values.map((v) => html`<option value=${v.id} .selected=${v.id === "a"}>${v.name}</option>`)}
        <option value="b">Birne</option>`,
      "de",
    );
    expect(result.map(label)).toEqual(["Alle", "Äpfel", "Birne", "Zucchini"]);
    expect(result[3]!.values).toEqual(["a", true, "Zucchini"]);
    expect(values.map((v) => v.name)).toEqual(["Äpfel", "Zucchini"]);
  });
  it("keeps fresh values with stable templates across renders and uses natural numbers", () => {
    const template = (name: string) =>
      html`${[html`<option value="1">${name}</option>`, html`<option value="2">Topf 2</option>`]}`;
    expect(alphabeticalOptions(template("Topf 10"), "de").map(label)).toEqual([
      "Topf 2",
      "Topf 10",
    ]);
    expect(alphabeticalOptions(template("Topf 1"), "de").map(label)).toEqual([
      "Topf 1",
      "Topf 2",
    ]);
  });
});
