import { test, expect } from "vitest";
import { categoryLabel, categoryOptions } from "../src/categories";
import type { Entity } from "../src/types";
test("category labels translate defaults and preserve custom names and stable values", () => {
  const defaults = {
    id: "vegetables",
    revision: 1,
    created_at: "2026-01-01T00:00:00+00:00",
    updated_at: "2026-01-01T00:00:00+00:00",
    data: { name: "vegetables", category_value: "vegetables" },
  } as Entity;
  const custom = {
    id: "custom",
    revision: 1,
    created_at: "2026-01-01T00:00:00+00:00",
    updated_at: "2026-01-01T00:00:00+00:00",
    data: { name: "Beerenobst", category_value: "category_123" },
  } as Entity;
  expect(categoryLabel("vegetables", [defaults], "de")).toBe("Gemüse");
  expect(categoryLabel("vegetables", [defaults], "en")).toBe("Vegetables");
  expect(categoryLabel("category_123", [custom], "de")).toBe("Beerenobst");
  expect(categoryOptions([custom], "de")).toEqual([
    { value: "category_123", label: "Beerenobst" },
  ]);
  expect(categoryLabel("Legacy label", [], "de")).toBe("Legacy label");
});
