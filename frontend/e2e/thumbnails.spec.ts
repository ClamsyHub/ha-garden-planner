import { test, expect, type Page } from "@playwright/test";

test.afterEach(async ({ page, request }) => {
  const session = new URL(page.url()).searchParams.get("session");
  if (session)
    await request.post(`/__test_api/${session}`, {
      data: { operation: "close_test_session" },
    });
});
async function open(page: Page) {
  const session = `thumb-${Math.random().toString(36).slice(2)}`;
  await page.goto(`/?session=${session}`);
  await expect(
    page.getByRole("heading", { name: "Übersicht", exact: true }),
  ).toBeVisible();
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1000;
    const ctx = canvas.getContext("2d")!;
    const g = ctx.createLinearGradient(0, 0, 1600, 1000);
    g.addColorStop(0, "#ad3223");
    g.addColorStop(1, "#3e7628");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1600, 1000);
    return canvas.toDataURL("image/png");
  });
  await page.request.post(`/__test_api/${session}`, {
    data: {
      operation: "create",
      parameters: {
        table: "plants",
        data: { name: "Vorschaubild", image_data: image },
      },
    },
  });
  await page.reload();
  const operations: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/__test_api/"))
      operations.push(request.postDataJSON().operation);
  });
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Meine Pflanzen", exact: true })
    .click();
  const photo = page.locator("garden-journal-photo.plant-photo");
  await photo.scrollIntoViewIfNeeded();
  const preview = photo.locator("img");
  await expect(preview).toBeVisible();
  return { preview, operations };
}

test("small previews cover cards and profiles; full PNG loads only on click", async ({
  page,
}, testInfo) => {
  const { preview, operations } = await open(page);
  await expect(preview).toHaveAttribute("src", /^data:image\/webp;base64,/);
  expect(operations).toContain("thumbnail");
  expect(operations).not.toContain("original_image");
  expect(await preview.evaluate((el) => getComputedStyle(el).objectFit)).toBe(
    "cover",
  );
  const size = await preview.evaluate((el) => ({
    width: (el as HTMLImageElement).naturalWidth,
    height: (el as HTMLImageElement).naturalHeight,
  }));
  expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(640);
  await preview.click();
  const viewer = page.getByRole("dialog", {
    name: "Bild in Bildschirmgröße",
    exact: true,
  });
  await expect(viewer).toBeVisible();
  await expect(viewer.locator("img")).toHaveAttribute(
    "src",
    /^data:image\/png;base64,/,
  );
  expect(operations.filter((op) => op === "original_image")).toHaveLength(1);
  expect(
    await viewer
      .locator("img")
      .evaluate((el) => (el as HTMLImageElement).naturalWidth),
  ).toBe(1600);
  await viewer.locator("img").click();
  await expect(viewer).not.toBeVisible();
  await page.locator("button.link").filter({ hasText: "Vorschaubild" }).click();
  const profile = page.locator(
    "#detail-dialog garden-journal-photo.profile-photo img",
  );
  await expect(profile).toHaveAttribute("src", /^data:image\/webp;base64,/);
  expect(await profile.evaluate((el) => getComputedStyle(el).objectFit)).toBe(
    "cover",
  );
  expect(
    await profile.evaluate((el) => {
      const p = el.getRootNode() as ShadowRoot;
      const host = p.host;
      return (
        Math.abs(
          el.getBoundingClientRect().height -
            host.getBoundingClientRect().height,
        ) < 3
      );
    }),
  ).toBe(true);
  await page
    .locator("#detail-dialog")
    .screenshot({ path: testInfo.outputPath("profile-preview.png") });
  expect(operations.filter((op) => op === "original_image")).toHaveLength(1);
  await profile.click();
  await expect(viewer.locator("img")).toHaveAttribute(
    "src",
    /^data:image\/png;base64,/,
  );
  expect(operations.filter((op) => op === "original_image")).toHaveLength(2);
  await page.keyboard.press("Escape");
  await expect(viewer).not.toBeVisible();
  await expect(page.locator("#detail-dialog")).toBeVisible();
});

test("original loading error stays in viewer and retries only on request", async ({
  page,
}) => {
  const { preview, operations } = await open(page);
  await page.route("**/__test_api/**", async (route) => {
    if (route.request().postDataJSON().operation === "original_image")
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ code: "storage_error" }),
      });
    else await route.continue();
  });
  await preview.click();
  const viewer = page.getByRole("dialog", {
    name: "Bild in Bildschirmgröße",
    exact: true,
  });
  await expect(viewer.getByRole("alert")).toBeVisible();
  expect(operations.filter((op) => op === "original_image")).toHaveLength(1);
  await page.unroute("**/__test_api/**");
  await viewer
    .getByRole("button", { name: "Erneut versuchen", exact: true })
    .click();
  await expect(viewer.locator("img")).toHaveAttribute(
    "src",
    /^data:image\/png;base64,/,
  );
  expect(operations.filter((op) => op === "original_image")).toHaveLength(2);
  await viewer.locator("img").click();
  await expect(viewer).not.toBeVisible();
});

test("closing during original load never reopens the viewer", async ({
  page,
}) => {
  const { preview } = await open(page);
  let release: (() => void) | undefined;
  await page.route("**/__test_api/**", async (route) => {
    if (route.request().postDataJSON().operation === "original_image")
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    await route.continue();
  });
  await preview.press("Enter");
  const viewer = page.getByRole("dialog", {
    name: "Bild in Bildschirmgröße",
    exact: true,
  });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole("status")).toBeVisible();
  await expect.poll(() => !!release).toBe(true);
  await page.keyboard.press("Escape");
  await expect(viewer).not.toBeVisible();
  const response = page.waitForResponse(
    (r) =>
      r.url().includes("/__test_api/") &&
      r.request().postDataJSON().operation === "original_image",
  );
  release!();
  await response;
  await page.unroute("**/__test_api/**");
  await expect(viewer).not.toBeVisible();
  await preview.press("Enter");
  await expect(viewer.locator("img")).toHaveAttribute(
    "src",
    /^data:image\/png;base64,/,
  );
  await page.keyboard.press("Escape");
});
