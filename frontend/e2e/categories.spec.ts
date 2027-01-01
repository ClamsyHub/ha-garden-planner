import { test, expect, type Page } from "@playwright/test";

test.afterEach(async ({ page, request }) => {
  const session = new URL(page.url()).searchParams.get("session");
  if (session)
    await request.post(`/__test_api/${session}`, {
      data: { operation: "close_test_session" },
    });
});
async function open(page: Page, role = "admin") {
  const session = `categories-${Math.random().toString(36).slice(2)}`;
  await page.goto(`/?session=${session}&role=${role}&host=1`);
  await expect(
    page.getByRole("heading", { name: "Übersicht", exact: true }),
  ).toBeVisible();
  const api = async (
    operation: string,
    parameters: Record<string, unknown>,
  ) => {
    const response = await page.request.post(`/__test_api/${session}`, {
      data: { operation, parameters, role: "admin", host: true },
    });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  return { api, session };
}
async function settings(page: Page) {
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Einstellungen", exact: true })
    .click();
  await page
    .locator(".settings-menu")
    .getByRole("button", { name: "Pflanzenkategorien", exact: true })
    .click();
  return page.getByRole("region", { name: "Pflanzenkategorien", exact: true });
}

test("manage categories, preserve renamed assignments and block occupied deletion", async ({
  page,
}, testInfo) => {
  const { api } = await open(page);
  let section = await settings(page);
  await section
    .getByRole("button", { name: "Kategorie anlegen", exact: true })
    .click();
  const editor = page.locator("#editor-dialog");
  await editor
    .getByLabel("Name *", { exact: true })
    .fill("Beeren und Sträucher");
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await section
    .getByRole("button", {
      name: "Bearbeiten: Beeren und Sträucher",
      exact: true,
    })
    .click();
  await editor.getByLabel("Name *", { exact: true }).fill("Beerenobst");
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  const categories = await api("list", { table: "plant_categories" });
  const category = categories.find(
    (c: { data: { name: string } }) => c.data.name === "Beerenobst",
  );
  const plant = await api("create", {
    table: "plants",
    data: { name: "Jostabeere", category: category.data.category_value },
  });
  const archived = await api("create", {
    table: "plants",
    data: {
      name: "Archivierte Himbeere",
      category: category.data.category_value,
      archived: true,
    },
  });
  await page.reload();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Meine Pflanzen", exact: true })
    .click();
  const filter = page.getByRole("combobox", { name: "Kategorie", exact: true });
  await expect(
    filter.locator("option").filter({ hasText: "Beerenobst" }),
  ).toHaveCount(1);
  await filter.selectOption(category.data.category_value);
  await expect(page.locator(".catalog-card")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Pflanze anlegen", exact: true })
    .first()
    .click();
  await expect(
    editor
      .getByLabel("Kategorie", { exact: true })
      .locator("option")
      .filter({ hasText: "Beerenobst" }),
  ).toHaveCount(1);
  await editor.getByRole("button", { name: "Abbrechen", exact: true }).click();
  section = await settings(page);
  await section
    .getByRole("button", { name: "Löschen: Beerenobst", exact: true })
    .click();
  const dialog = page.locator("#delete-dialog");
  await expect(dialog.getByRole("alert")).toContainText("Jostabeere");
  await expect(dialog.getByRole("alert")).toContainText("Archivierte Himbeere");
  await expect(
    dialog.getByRole("button", { name: "Ja, endgültig löschen", exact: true }),
  ).toBeDisabled();
  await dialog.screenshot({
    path: testInfo.outputPath("occupied-category.png"),
  });
  await dialog.getByRole("button", { name: "Abbrechen", exact: true }).click();
  for (const row of [plant, archived])
    await api("update", {
      table: "plants",
      id: row.id,
      revision: row.revision,
      data: { category: "fruit" },
    });
  await page.reload();
  section = await settings(page);
  await section
    .getByRole("button", { name: "Löschen: Beerenobst", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Ja, endgültig löschen", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(section.getByText("Beerenobst", { exact: true })).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("readers can see categories but cannot manage them", async ({ page }) => {
  await open(page, "reader");
  const section = await settings(page);
  await expect(section.getByText("Gemüse", { exact: true })).toBeVisible();
  await expect(section.getByRole("button")).toHaveCount(0);
});

test("saving an unchanged translated default preserves its language-independent name", async ({
  page,
}) => {
  const { api } = await open(page);
  const section = await settings(page);
  await section
    .getByRole("button", { name: "Bearbeiten: Gemüse", exact: true })
    .click();
  const editor = page.locator("#editor-dialog");
  await expect(editor.getByLabel("Name *", { exact: true })).toHaveValue(
    "Gemüse",
  );
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  const category = await api("get", {
    table: "plant_categories",
    id: "vegetables",
  });
  expect(category.data.name).toBe("vegetables");
});
