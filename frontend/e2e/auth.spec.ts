import { test, expect } from "@playwright/test";
import type { Hass } from "../src/types";

test.afterEach(async ({ page, request }) => {
  const session = new URL(page.url()).searchParams.get("session");
  if (session)
    await request.post(`/__test_api/${session}`, {
      data: { operation: "close_test_session" },
    });
});

for (const status of [401, 403]) {
  test(`HTTP ${status} stops refresh bursts and manual retries`, async ({
    page,
  }) => {
    await page.goto(
      `/?demo=1&session=auth-${Math.random().toString(36).slice(2)}`,
    );
    await expect(
      page.getByRole("heading", { name: "Übersicht", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
    await page.locator("garden-planner-panel").evaluate(async (el, status) => {
      const panel = el as HTMLElement & {
        hass: Hass;
        updateComplete: Promise<boolean>;
        refresh(): Promise<void>;
      };
      const state = { calls: 0 };
      panel.hass = {
        ...panel.hass,
        fetchWithAuth: async () => {
          state.calls++;
          return new Response("Authentication failed", { status });
        },
      };
      Object.assign(window, { authTest: state });
      await panel.updateComplete;
      await Promise.all([panel.refresh(), panel.refresh(), panel.refresh()]);
    }, status);
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Weitere Anfragen wurden gestoppt" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Erneut versuchen", exact: true })
      .click();
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Weitere Anfragen wurden gestoppt" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { authTest: { calls: number } }).authTest.calls,
      ),
    ).toBe(1);
  });
}

test("plant condition and source fields use full-width rows on desktop and phone", async ({
  page,
}) => {
  await page.goto(
    `/?demo=1&session=fields-${Math.random().toString(36).slice(2)}`,
  );
  await expect(
    page.getByRole("heading", { name: "Übersicht", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await page.locator("garden-planner-panel").evaluate((el) => {
    const panel = el as HTMLElement & {
      tables: { plants: unknown[] };
      startEditor(table: string, record: unknown): void;
    };
    panel.startEditor("plants", panel.tables.plants[0]);
  });
  const dialog = page.locator("#editor-dialog");
  const fields = ["site", "light", "water", "frost", "source", "source_url"];
  let previousBottom = 0;
  for (const key of fields) {
    const field = dialog.locator(`#field-${key}`);
    if (["site", "light", "water", "frost"].includes(key))
      expect(await field.evaluate((el) => el.tagName)).toBe("TEXTAREA");
    const box = await field.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(previousBottom);
    previousBottom = box!.y + box!.height;
    await expect(field.locator("..")).toHaveClass(/wide/);
  }
  expect(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
});
