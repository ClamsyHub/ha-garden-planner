import { test, expect } from "@playwright/test";
import type { AiProgress } from "../src/types";

test.afterEach(async ({ page, request }) => {
  const session = new URL(page.url()).searchParams.get("session");
  if (session)
    await request.post(`/__test_api/${session}`, {
      data: { operation: "close_test_session" },
    });
});

for (const duplicate of [false, true]) {
  test(
    duplicate
      ? "AI duplicate names the existing plant"
      : "AI steps track backend stages and unsubscribe",
    async ({ page }) => {
      await page.goto(
        `/?session=progress-${Math.random().toString(36).slice(2)}`,
      );
      await page.waitForFunction(
        () => !!customElements.get("garden-ai-plants"),
      );
      await page.evaluate(() => {
        const element = document.createElement(
          "garden-ai-plants",
        ) as HTMLElement & { api: unknown; hass: unknown };
        const profile = {
          token: "ready",
          plant: {
            name: "Waldmeister",
            botanical_name: "Galium odoratum",
            category: "herbs",
          },
          windows: [],
          neighbors: { good: [], bad: [] },
          warnings: "",
        };
        const state = {
          progress: (_value: AiProgress) => {},
          resolve: () => {},
          reject: () => {},
          stopped: 0,
        };
        element.api = {
          subscribeAiProgress: async (
            _token: string,
            callback: (value: AiProgress) => void,
          ) => {
            state.progress = callback;
            return async () => {
              state.stopped++;
            };
          },
          command: async (operation: string) => {
            if (operation === "ai_config")
              return {
                ai_entity: "ai_task.synthetic",
                region_country: "DE",
                region_locality: "Test town",
              };
            if (operation === "ai_identify")
              return {
                token: "choice",
                status: "unique",
                candidates: [
                  {
                    name: "Waldmeister",
                    botanical_name: "Galium odoratum",
                    description: "Synthetic",
                  },
                ],
                message: "Bitte auswählen",
              };
            if (operation === "ai_prepare")
              return new Promise((resolve, reject) => {
                state.resolve = () => resolve(profile);
                state.reject = () =>
                  reject({
                    code: "plant_exists",
                    translation_placeholders: { name: "Galium odoratum" },
                  });
              });
            throw new Error("Unexpected operation");
          },
        };
        element.hass = {};
        document.body.replaceChildren(element);
        Object.assign(window, { progressTest: state });
      });
      const host = page.locator("garden-ai-plants");
      await host
        .getByRole("button", {
          name: "Pflanze mit KI vorbereiten",
          exact: true,
        })
        .click();
      const dialog = host.getByRole("dialog");
      await dialog
        .getByRole("checkbox", { name: "Gewächshaus", exact: true })
        .uncheck();
      await dialog
        .getByRole("checkbox", { name: "Vorziehen", exact: true })
        .uncheck();
      await dialog
        .getByLabel("Pflanzenname", { exact: true })
        .fill("Waldmeister");
      await dialog
        .getByRole("button", { name: "Pflanze suchen", exact: true })
        .click();
      await dialog.getByRole("button", { name: /→ Waldmeister/ }).click();
      await page.evaluate(() => {
        (
          window as unknown as {
            progressTest: { progress(value: AiProgress): void };
          }
        ).progressTest.progress({
          step: 2,
          total: 6,
          phase: "profile",
          environment: "",
          correction: false,
        });
      });
      const progress = dialog.locator("[data-ai-progress]");
      await expect(progress).toContainText(
        "Schritt 2 von 6: Pflanzensteckbrief",
      );
      await page.evaluate(() => {
        (
          window as unknown as {
            progressTest: { progress(value: AiProgress): void };
          }
        ).progressTest.progress({
          step: 3,
          total: 6,
          phase: "periods",
          environment: "outdoors",
          correction: true,
        });
      });
      await expect(progress).toContainText("Schritt 3 von 6");
      await expect(progress).toContainText("Freiland");
      await expect(progress).toContainText("korrigiert");
      await page.evaluate((duplicate) => {
        const state = (
          window as unknown as {
            progressTest: { resolve(): void; reject(): void };
          }
        ).progressTest;
        if (duplicate) state.reject();
        else state.resolve();
      }, duplicate);
      if (duplicate)
        await expect(dialog.getByRole("alert")).toHaveText(
          "Es gibt bereits eine Pflanze mit dem Namen „Galium odoratum“.",
        );
      else
        await expect(
          dialog.getByRole("heading", { name: "Waldmeister", exact: true }),
        ).toBeVisible();
      await expect(progress).toHaveCount(0);
      expect(
        await page.evaluate(
          () =>
            (window as unknown as { progressTest: { stopped: number } })
              .progressTest.stopped,
        ),
      ).toBe(1);
    },
  );
}

test("manual duplicate names the existing plant and preserves inputs", async ({
  page,
}) => {
  await page.goto(
    `/?demo=1&session=duplicate-${Math.random().toString(36).slice(2)}`,
  );
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Meine Pflanzen", exact: true })
    .click();
  const name = (
    await page.locator(".catalog-card h2").first().innerText()
  ).trim();
  await page
    .getByRole("button", { name: "Pflanze anlegen", exact: true })
    .click();
  const editor = page.locator("#editor-dialog");
  await editor.getByLabel("Name *", { exact: true }).fill(name);
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).toBeVisible();
  await expect(editor.getByRole("alert")).toContainText(
    `Es gibt bereits eine Pflanze mit dem Namen „${name}“.`,
  );
  await expect(editor.getByLabel("Name *", { exact: true })).toHaveValue(name);
});
