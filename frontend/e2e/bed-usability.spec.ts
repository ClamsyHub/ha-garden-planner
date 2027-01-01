import { test, expect, type Page } from "@playwright/test";
async function open(page: Page) {
  const session = `bed-ui-${Math.random().toString(36).slice(2)}`;
  await page.goto(`/?session=${session}`);
  await expect(
    page.getByRole("heading", { name: "Übersicht", exact: true }),
  ).toBeVisible();
  const api = async (
    operation: string,
    parameters: Record<string, unknown>,
  ) => {
    const r = await page.request.post(`/__test_api/${session}`, {
      data: { operation, parameters },
    });
    expect(r.ok(), await r.text()).toBe(true);
    return r.json();
  };
  return { api, session };
}
test.afterEach(async ({ page }) => {
  const session = new URL(page.url()).searchParams.get("session");
  if (session)
    await page.request.post(`/__test_api/${session}`, {
      data: { operation: "close_test_session" },
    });
});
test("bed editing retains plant and variety, saves individual positions and selects the next planting without leaving", async ({
  page,
}, info) => {
  const { api } = await open(page);
  const a = await api("create", {
    table: "plants",
    data: { name: "Zucchini" },
  });
  const b = await api("create", {
    table: "plants",
    data: { name: "Äpfel" },
  });
  await api("set_neighbors", {
    plant_id: a.id,
    revision: a.revision,
    neighbors: {
      neighbor_good_ids: [],
      neighbor_bad_ids: [b.id],
      neighbor_good_names: [],
      neighbor_bad_names: [],
    },
  });
  const variety = await api("create", {
    table: "varieties",
    data: { name: "Zebra", plant_id: a.id },
  });
  const bed = await api("create", {
    table: "locations",
    data: { name: "Testbeet" },
  });
  const layout = await api("create", {
    table: "bed_layouts",
    data: {
      location_id: bed.id,
      width_cm: 300,
      height_cm: 150,
      outline: [
        [0, 0],
        [300, 0],
        [300, 150],
        [0, 150],
      ],
    },
  });
  const data = {
    layout_id: layout.id,
    plant_id: a.id,
    variety_id: variety.id,
    start_date: "2027-03-01",
    end_date: "2027-09-30",
    x_cm: 40,
    y_cm: 40,
    plant_count: 3,
    columns: 3,
    spacing_cm: 40,
    row_spacing_cm: 40,
    state: "planned",
  };
  const first = await api("create", { table: "bed_plantings", data });
  const second = await api("create", {
    table: "bed_plantings",
    data: {
      ...data,
      plant_id: b.id,
      variety_id: null,
      y_cm: 90,
      plant_count: 2,
      columns: 2,
    },
  });
  await page.reload();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Beetplan", exact: true })
    .click();
  const plan = page.locator("garden-bed-planner");
  await expect(plan.locator(".map line")).toHaveCount(6);
  await expect(plan.locator(".map-key")).toContainText("Zucchini");
  expect(
    await plan
      .locator(".viewport")
      .evaluate((e) => getComputedStyle(e).overflowY),
  ).toBe("hidden");
  const key = plan.locator(".map-key button").filter({ hasText: "Zucchini" });
  await key.click();
  const dialog = plan.getByRole("dialog");
  await expect(dialog.getByLabel("Pflanze", { exact: true })).toHaveValue(a.id);
  await expect(
    dialog.getByLabel("Sorte (optional)", { exact: true }),
  ).toHaveValue(variety.id);
  const labels = await dialog
    .getByLabel("Pflanze", { exact: true })
    .locator("option")
    .allTextContents();
  expect(labels).toEqual(["Äpfel", "Zucchini"]);
  await dialog
    .getByRole("button", { name: "Im Beet platzieren", exact: false })
    .click();
  const numbers = await plan.locator(".map-key b").allTextContents();
  expect(numbers).toEqual(
    [...numbers].sort((a, b) => parseInt(a) - parseInt(b)),
  );
  await plan
    .getByLabel("Einzelne Pflanzen verschieben", { exact: true })
    .check();
  const dot = plan.locator(
    `[data-entry="${first.id}"] [data-plant-index="1"] circle`,
  );
  await dot.scrollIntoViewIfNeeded();
  const box = await dot.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    box!.x + box!.width / 2 + 12,
    box!.y + box!.height / 2 + 8,
    { steps: 5 },
  );
  await page.mouse.up();
  await plan
    .getByRole("button", { name: "Belegung speichern", exact: true })
    .click();
  await expect(plan.locator(".placement-controls")).toHaveCount(0);
  const saved = await api("get", { table: "bed_plantings", id: first.id });
  expect(saved.data.offsets_cm[1]).not.toEqual([0, 0]);
  expect(saved.data.offsets_cm[0]).toEqual([0, 0]);
  expect(saved.data.plant_id).toBe(a.id);
  expect(saved.data.variety_id).toBe(variety.id);
  await plan
    .locator(`[data-entry="${second.id}"] [data-plant-index="0"] circle`)
    .click();
  await expect(plan.locator(".placement-controls")).toBeVisible();
  await plan
    .getByRole("button", { name: "Angaben ändern", exact: true })
    .click();
  await expect(dialog.getByLabel("Pflanze", { exact: true })).toHaveValue(b.id);
  await dialog.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await page.screenshot({
    path: info.outputPath("bed-plan.png"),
    scale: "css",
  });
});

test("cultivation image uses newest journal photo, own, variety, then plant thumbnail", async ({
  page,
}) => {
  const { api } = await open(page);
  const image = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 100;
    c.height = 100;
    c.getContext("2d")!.fillRect(0, 0, 100, 100);
    return c.toDataURL("image/png");
  });
  const plant = await api("create", {
    table: "plants",
    data: { name: "Bildpflanze", image_data: image },
  });
  const variety = await api("create", {
    table: "varieties",
    data: { name: "Bildsorte", plant_id: plant.id, image_data: image },
  });
  const culture = await api("create", {
    table: "cultivations",
    data: {
      plant_id: plant.id,
      variety_id: variety.id,
      date: "2026-12-01",
      method: "direct",
      initial_status: "sown",
    },
  });
  for (const name of ["Zucchini", "Äpfel"]) {
    const p = await api("create", { table: "plants", data: { name } });
    await api("create", {
      table: "cultivations",
      data: { plant_id: p.id, date: "2026-12-01", method: "direct" },
    });
  }
  const requests: { table: string; id: string }[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/__test_api/")) {
      const b = r.postDataJSON();
      if (b.operation === "thumbnail") requests.push(b.parameters);
    }
  });
  const navigate = async () => {
    await page.reload();
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Aktuelle Kulturen", exact: true })
      .click();
    await page
      .locator(".culture-card")
      .filter({
        has: page.getByRole("heading", { name: "Bildpflanze", exact: true }),
      })
      .scrollIntoViewIfNeeded();
    await expect(
      page.locator(".culture-card garden-journal-photo img"),
    ).toBeVisible();
  };
  await navigate();
  expect(
    (await page.locator(".culture-card h2").allTextContents()).map((s) =>
      s.trim(),
    ),
  ).toEqual(["Äpfel", "Bildpflanze", "Zucchini"]);
  await expect(page.locator(".culture-image-source")).toContainText("Sorte");
  expect(
    requests.some((r) => r.table === "varieties" && r.id === variety.id),
  ).toBe(true);
  await api("update", {
    table: "varieties",
    id: variety.id,
    revision: variety.revision,
    data: { image_data: null },
  });
  requests.length = 0;
  await navigate();
  await expect(page.locator(".culture-image-source")).toContainText("Pflanze");
  expect(requests.some((r) => r.table === "plants" && r.id === plant.id)).toBe(
    true,
  );
  await api("update", {
    table: "cultivations",
    id: culture.id,
    revision: culture.revision,
    data: { image_data: image },
  });
  requests.length = 0;
  await navigate();
  expect(
    requests.some((r) => r.table === "cultivations" && r.id === culture.id),
  ).toBe(true);
  const older = await api("create", {
    table: "cultivation_journal",
    data: {
      cultivation_id: culture.id,
      date: "2026-12-02",
      entry_kind: "growth",
      notes: "Older photo",
      image_data: image,
    },
  });
  const newer = await api("create", {
    table: "cultivation_journal",
    data: {
      cultivation_id: culture.id,
      date: "2026-12-05",
      entry_kind: "growth",
      notes: "Latest photo",
      image_data: image,
    },
  });
  await api("create", {
    table: "cultivation_journal",
    data: {
      cultivation_id: culture.id,
      date: "2026-12-06",
      entry_kind: "growth",
      notes: "Newer entry without a photo",
    },
  });
  // Insertion order must not outrank the observation date.
  await api("create", {
    table: "cultivation_journal",
    data: {
      cultivation_id: culture.id,
      date: "2026-12-01",
      entry_kind: "growth",
      image_data: image,
    },
  });
  requests.length = 0;
  await navigate();
  expect(
    requests.some(
      (r) => r.table === "cultivation_journal" && r.id === newer.id,
    ),
  ).toBe(true);
  await expect(page.locator(".culture-image-source")).toContainText(
    "Gartentagebuch",
  );
  await expect(page.locator(".culture-image-source")).toContainText(
    "05.12.2026",
  );
  await page.locator(".culture-card garden-journal-photo img").click();
  const viewer = page.getByRole("dialog", {
    name: "Bild in Bildschirmgröße",
    exact: true,
  });
  await expect(viewer.locator("img")).toHaveAttribute(
    "src",
    /^data:image\/png;base64,/,
  );
  await viewer.locator("img").click();
  await api("update", {
    table: "cultivation_journal",
    id: newer.id,
    revision: newer.revision,
    data: { image_data: null },
  });
  requests.length = 0;
  await navigate();
  expect(
    requests.some(
      (r) => r.table === "cultivation_journal" && r.id === older.id,
    ),
  ).toBe(true);
  const card = page.locator(".culture-card").filter({
    has: page.getByRole("heading", { name: "Bildpflanze", exact: true }),
  });
  await card.getByRole("button", { name: "Bildpflanze", exact: true }).click();
  const detail = page.locator("#detail-dialog");
  await detail
    .getByRole("button", { name: "Beobachtung notieren", exact: true })
    .click();
  const editor = page.locator("#editor-dialog");
  await editor.locator('input[name="date"]').fill("2026-12-10");
  await editor.getByLabel("Bild hochladen", { exact: true }).setInputFiles({
    name: "new-observation.png",
    mimeType: "image/png",
    buffer: Buffer.from(image.split(",")[1]!, "base64"),
  });
  await expect(editor.locator(".image-editor img")).toBeVisible();
  const createdResponse = page.waitForResponse(
    (r) =>
      r.url().includes("/__test_api/") &&
      r.request().postDataJSON().operation === "create" &&
      r.request().postDataJSON().parameters.table === "cultivation_journal",
  );
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  const uploaded = await (await createdResponse).json();
  await expect(editor).not.toBeVisible();
  await detail.getByRole("button", { name: "Schließen", exact: true }).click();
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator(".culture-image-source")).toContainText(
    "10.12.2026",
  );
  await expect
    .poll(() =>
      requests.some(
        (r) => r.table === "cultivation_journal" && r.id === uploaded.id,
      ),
    )
    .toBe(true);
});

test("tours can be paused, hidden and selectively re-enabled", async ({
  page,
}) => {
  await open(page);
  const nav = page.getByRole("navigation");
  const tour = page.getByRole("region", {
    name: "Einführungstour",
    exact: true,
  });
  await expect(tour).toContainText("Übersicht");
  await tour.getByRole("button", { name: "Weiter", exact: true }).click();
  await expect(tour).toContainText("2 / 6");
  await tour.getByRole("button", { name: "Tour abbrechen" }).click();
  await tour.getByRole("button", { name: "Nur jetzt schließen" }).click();
  await expect(tour).toHaveCount(0);
  await nav
    .getByRole("button", { name: "Meine Pflanzen", exact: true })
    .click();
  await expect(tour).toContainText("Meine Pflanzen");
  await tour.getByRole("button", { name: "Tour abbrechen" }).click();
  await tour.getByRole("button", { name: "Tour ausblenden" }).click();
  await page.reload();
  await nav
    .getByRole("button", { name: "Meine Pflanzen", exact: true })
    .click();
  await expect(tour).toHaveCount(0);
  await nav.getByRole("button", { name: "Einstellungen", exact: true }).click();
  await page
    .locator(".settings-menu")
    .getByRole("button", { name: "Einführungstouren", exact: true })
    .click();
  await page.getByText("Einzelne Touren verwalten", { exact: true }).click();
  await page
    .locator("garden-tour[management] li")
    .filter({ hasText: "Meine Pflanzen" })
    .getByRole("button", { name: "Erneut aktivieren" })
    .click();
  await nav
    .getByRole("button", { name: "Meine Pflanzen", exact: true })
    .click();
  await expect(tour).toContainText("Meine Pflanzen");
  await page
    .getByRole("button", { name: "Pflanze anlegen", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("dialog").getByRole("region", { name: "Einführungstour" }),
  ).toContainText("Pflanze anlegen");
});
