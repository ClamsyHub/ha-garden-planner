import { test, expect } from "@playwright/test";
import type { Hass } from "../src/types";

test.afterEach(async ({ page, request }) => {
  const session = new URL(page.url()).searchParams.get("session");
  if (session)
    await request.post(`/__test_api/${session}`, {
      data: { operation: "close_test_session" },
    });
});
for (const kind of ["plant", "prune"] as const)
  test(`editor AI ${kind} preview waits for explicit save`, async ({
    page,
  }) => {
    await page.goto(
      `/?demo=1&session=editor-ai-${Math.random().toString(36).slice(2)}`,
    );
    await expect(
      page.getByRole("heading", { name: "Übersicht", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
    await page.locator("garden-planner-panel").evaluate((el, kind) => {
      const panel = el as HTMLElement & {
        hass: Hass;
        api: {
          command: (
            op: string,
            params?: Record<string, unknown>,
          ) => Promise<unknown>;
        };
        tables: { plants: { id: string; data: Record<string, unknown> }[] };
        startEditor: (table: string, record?: unknown, seed?: object) => void;
      };
      const state = { writes: 0, resolve: () => {} };
      const original = panel.api.command.bind(panel.api);
      panel.api.command = async (op, params) => {
        if (op === "ai_editor_image")
          return new Promise((resolve) => {
            state.resolve = () =>
              resolve({ url: "/ai_task/image/synthetic.png" });
          });
        if (op === "update" || op === "create") state.writes++;
        return original(op, params);
      };
      panel.hass = {
        ...panel.hass,
        fetchWithAuth: async (path, init) => {
          if (path === "/api/garden_planner/exchange") {
            const session = new URL(location.href).searchParams.get("session");
            return fetch(`/__test_api/${session}`, {
              ...init,
              body: JSON.stringify({
                ...JSON.parse(String(init?.body)),
                role: "admin",
                demo: true,
              }),
            });
          }

          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 32;
          canvas.getContext("2d")!.fillRect(0, 0, 32, 32);
          const blob = await new Promise<Blob>((resolve) =>
            canvas.toBlob((b) => resolve(b!), "image/png"),
          );
          return new Response(blob, { status: 200 });
        },
      };
      const plant = panel.tables.plants[0]!;
      if (kind === "plant") panel.startEditor("plants", plant);
      else
        panel.startEditor("growing_windows", undefined, {
          plant_id: plant.id,
          activity: "prune",
          environment: "outdoors",
          start_month: 3,
          start_day: 1,
          end_month: 4,
          end_day: 30,
          notes: "Abgestorbene Triebe direkt am Ansatz entfernen.",
        });
      Object.assign(window, { editorAiTest: state });
    }, kind);
    const dialog = page.locator("#editor-dialog");
    if (kind === "plant") {
      const area = dialog.locator(".image-editor");
      const upload = area.getByRole("button", {
        name: "Bild hochladen",
        exact: true,
      });
      await expect(upload).toBeVisible();
      expect(
        await area.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
      const png = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 32;
        canvas.getContext("2d")!.fillRect(0, 0, 32, 32);
        return canvas.toDataURL("image/png").split(",")[1]!;
      });
      const [chooser] = await Promise.all([
        page.waitForEvent("filechooser"),
        upload.click(),
      ]);
      await chooser.setFiles({
        name: "manual-photo.png",
        mimeType: "image/png",
        buffer: Buffer.from(png, "base64"),
      });
      await expect(area.locator("img")).toHaveCount(1);
      expect(
        await area.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
      await area.screenshot({
        path: test.info().outputPath("image-editor.png"),
      });
    }

    await dialog
      .getByRole("button", {
        name:
          kind === "plant"
            ? "✧ Pflanzenbild mit KI erzeugen (API-Kosten)"
            : "✧ Rückschnittskizze mit KI ergänzen (API-Kosten)",
        exact: true,
      })
      .click();
    await expect(
      dialog.getByRole("button", { name: "Speichern", exact: true }),
    ).toBeDisabled();
    await expect(
      dialog.getByText(
        "Das KI-Bild wird erzeugt. Bitte warten und das Formular geöffnet lassen.",
        { exact: true },
      ),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { editorAiTest: { writes: number } })
            .editorAiTest.writes,
      ),
    ).toBe(0);
    await page.evaluate(() =>
      (
        window as unknown as { editorAiTest: { resolve: () => void } }
      ).editorAiTest.resolve(),
    );
    await expect(
      dialog.locator(
        kind === "plant" ? ".image-editor img" : ".pruning-gallery img",
      ),
    ).toHaveCount(1);
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { editorAiTest: { writes: number } })
            .editorAiTest.writes,
      ),
    ).toBe(0);
    const photo = dialog
      .locator(kind === "plant" ? ".image-editor img" : ".pruning-gallery img")
      .first();
    await photo.scrollIntoViewIfNeeded();
    const before = await dialog
      .locator(".dialog-body")
      .evaluate((el) => el.scrollTop);
    await photo.click();
    const viewer = page.getByRole("dialog", {
      name: "Bild in Bildschirmgröße",
      exact: true,
    });
    await expect(viewer).toBeVisible();
    const bounds = await viewer.boundingBox();
    expect(bounds!.width).toBeGreaterThan(page.viewportSize()!.width - 2);
    expect(bounds!.height).toBeGreaterThan(page.viewportSize()!.height - 2);
    await viewer.locator("img").click();
    await expect(viewer).not.toBeVisible();
    await expect(dialog).toBeVisible();
    expect(
      await dialog.locator(".dialog-body").evaluate((el) => el.scrollTop),
    ).toBe(before);
    await photo.focus();
    await photo.press("Enter");
    await expect(viewer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer).not.toBeVisible();
    await expect(dialog).toBeVisible();
    await dialog
      .getByRole("button", { name: "Speichern", exact: true })
      .click();
    await expect(dialog).not.toBeVisible();
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { editorAiTest: { writes: number } })
            .editorAiTest.writes,
      ),
    ).toBe(1);
  });
