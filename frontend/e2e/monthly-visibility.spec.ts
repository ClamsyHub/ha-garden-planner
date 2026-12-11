import { test, expect, type Page } from "@playwright/test";

test.afterEach(async ({ page, request }) => {
  const session = new URL(page.url()).searchParams.get("session");
  if (session)
    await request.post(`/__test_api/${session}`, {
      data: { operation: "close_test_session" },
    });
});
async function open(page: Page) {
  await page.clock.setFixedTime(new Date("2026-11-06T10:00:00Z"));
  const session = `monthly-${Math.random().toString(36).slice(2)}`;
  await page.goto(`/?session=${session}&host=1&role=reader`);
  await expect(
    page.getByRole("heading", { name: "Übersicht", exact: true }),
  ).toBeVisible();
  async function api(
    operation: string,
    parameters: Record<string, unknown>,
    role = "admin",
  ) {
    const response = await page.request.post(`/__test_api/${session}`, {
      data: { operation, parameters, host: true, role },
    });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  const plant = await api("create", {
    table: "plants",
    data: { name: "Monatsfilter-Test" },
  });
  for (const activity of ["prune", "care"])
    await api("create", {
      table: "growing_windows",
      data: {
        plant_id: plant.id,
        activity,
        environment: "outdoors",
        start_month: 11,
        start_day: 1,
        end_month: 11,
        end_day: 30,
        notes: "Notizen bleiben verfügbar",
      },
    });
  await page.reload();
  await expect(page.locator(".overview-window")).toHaveCount(2);
  return { api, session };
}

test("monthly hiding persists, filters reversibly and stays private", async ({
  page,
}, testInfo) => {
  const { api } = await open(page);
  const filter = page.getByRole("combobox", { name: "Anzeige", exact: true });
  const rows = page.locator(".overview-window");
  const prune = rows.filter({
    has: page.locator(".badge", { hasText: "Rückschnitt" }),
  });
  await expect(filter).toHaveValue("visible");
  await prune.getByRole("button", { name: "Ausblenden", exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(
    page.getByText("Wird gespeichert …", { exact: true }),
  ).toHaveCount(0);
  await filter.selectOption("all");
  await expect(rows).toHaveCount(2);
  await expect(prune).toHaveClass(/monthly-is-hidden/);
  await filter.selectOption("hidden");
  await expect(rows).toHaveCount(1);
  await expect(
    prune.getByRole("button", { name: "Einblenden", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(filter).toHaveValue("visible");
  await expect(rows).toHaveCount(1);
  await page
    .locator("section.panel")
    .filter({
      has: page.getByRole("heading", {
        name: "Das ist diesen Monat möglich",
        exact: true,
      }),
    })
    .screenshot({ path: testInfo.outputPath("monthly-filter.png") });
  const other = await api("get_monthly_visibility", {}, "admin");
  expect(other.hidden).toEqual([]);
  await filter.selectOption("hidden");
  await prune.getByRole("button", { name: "Einblenden", exact: true }).click();
  await expect(rows).toHaveCount(0);
  await expect(
    page.getByText("Keine passenden Einträge gefunden.", { exact: true }),
  ).toBeVisible();
  await filter.selectOption("visible");
  await expect(rows).toHaveCount(2);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("failed monthly save restores entry and reports error", async ({
  page,
}) => {
  await open(page);
  await page.route("**/__test_api/**", async (route) => {
    if (route.request().postDataJSON().operation === "set_monthly_visibility")
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ code: "storage_error" }),
      });
    else await route.continue();
  });
  const rows = page.locator(".overview-window");
  await rows
    .first()
    .getByRole("button", { name: "Ausblenden", exact: true })
    .click();
  await expect(rows).toHaveCount(2);
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(
    rows.first().getByRole("button", { name: "Ausblenden", exact: true }),
  ).toBeEnabled();
});
