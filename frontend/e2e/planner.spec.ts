import { languages } from "../src/languages";
import { catalogs } from "../src/locale-catalog";
import type { Hass } from "../src/types";
import { expect, test, type Page, type Locator } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Release each test's temporary SQLite worker rather than retaining the whole matrix.
test.afterEach(async ({ page, request }) => {
  const session = new URL(page.url()).searchParams.get("session");
  if (session) {
    const response = await request.post(`/__test_api/${session}`, {
      data: { operation: "close_test_session" },
    });
    expect(response.ok()).toBe(true);
    expect(await response.json()).toEqual({ closed: true });
  }
});

async function open(
  page: Page,
  flags: Record<string, string> = {},
): Promise<void> {
  await page.clock.setFixedTime(new Date("2026-11-06T10:00:00Z"));
  const params = new URLSearchParams({
    session: `test-${Math.random().toString(36).slice(2)}`,
    ...flags,
  });
  await page.goto(`/?${params}`);
  await expect(
    page.getByRole("heading", { name: "Übersicht", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
}
async function calendarFilter(
  page: Page,
  kind: string,
  values: string[],
): Promise<void> {
  const group = page.getByRole("group", { name: kind, exact: true });
  const details = group.locator("details");
  if (!(await details.evaluate((node) => node.hasAttribute("open"))))
    await group.locator("summary").click();
  await group
    .getByRole("button", {
      name: kind === "Kategorie" ? "Alle Kategorien" : "Alle Tätigkeiten",
    })
    .click();
  for (const value of values)
    await group.getByRole("checkbox", { name: value, exact: true }).check();
  await group.locator("summary").click();
}
async function navigate(page: Page, name: string): Promise<void> {
  await page
    .getByRole("navigation")
    .getByRole("button", { name, exact: true })
    .click();
}
async function addPlant(page: Page, name = "Testpflanze"): Promise<void> {
  await navigate(page, "Meine Pflanzen");
  await page
    .getByRole("button", { name: "Pflanze anlegen", exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Pflanze anlegen",
    exact: true,
  });
  await dialog.getByLabel("Name *", { exact: true }).fill(name);
  await dialog
    .getByLabel("Notizen", { exact: true })
    .fill("Eigene Beobachtung, über Jahre erhalten.");
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(dialog).not.toBeVisible();
}

test("plant CRUD, winter window, variety and confirmed deletion", async ({
  page,
}) => {
  await open(page);
  await addPlant(page);
  await page.getByRole("button", { name: "Testpflanze", exact: true }).click();
  let detail = page.getByRole("dialog", { name: "Testpflanze", exact: true });
  await detail
    .getByRole("button", { name: "Tätigkeitszeitraum hinzufügen", exact: true })
    .click();
  const window = page.getByRole("dialog", {
    name: "Tätigkeitszeitraum hinzufügen",
    exact: true,
  });
  await window.getByLabel("Startmonat *").selectOption("11");
  await window.getByLabel("Starttag *").fill("15");
  await window.getByLabel("Endmonat *").selectOption("2");
  await window.getByLabel("Endtag *").fill("20");
  await window.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(window).not.toBeVisible();
  await expect(
    detail.getByRole("heading", { name: /Direktsaat.*15/ }),
  ).toBeVisible();
  await detail
    .getByRole("button", { name: "Sorte hinzufügen", exact: true })
    .click();
  const variety = page.getByRole("dialog", { name: "Sorte hinzufügen" });
  await variety.getByLabel("Name *", { exact: true }).fill("Testsorte");
  await variety.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(variety).not.toBeVisible();
  await expect(
    detail.getByRole("heading", { name: "Testsorte" }),
  ).toBeVisible();
  await detail.getByRole("button", { name: "Schließen", exact: true }).click();
  await navigate(page, "Gartenkalender");
  await page.getByRole("button", { name: "Jahr", exact: true }).click();
  await page.getByLabel("Jahr auswählen").fill("2027");
  await page.getByLabel("Jahr auswählen").press("Tab");
  await expect(
    page.getByRole("button", { name: /Testpflanze, Direktsaat, Januar 2027/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Testpflanze, Direktsaat, Juni 2027/ }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: /Testpflanze, Direktsaat, Januar 2027/ })
    .click();
  await page
    .getByRole("dialog", { name: "Direktsaat · Testpflanze", exact: true })
    .getByRole("button", { name: "Alle Pflanzendetails", exact: true })
    .click();
  detail = page.getByRole("dialog", { name: "Testpflanze", exact: true });
  await detail
    .getByRole("button", { name: "Bearbeiten", exact: true })
    .first()
    .click();
  const edit = page.getByRole("dialog", { name: "Bearbeiten", exact: true });
  await edit.getByLabel("Name *", { exact: true }).fill("Umbenannte Pflanze");
  await edit.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(edit).not.toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Umbenannte Pflanze", exact: true }),
  ).toBeVisible();
});

test("multiple years, actual sowing, event timeline and immutable snapshot", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await page
    .getByRole("button", { name: "Aussaat erfassen", exact: true })
    .click();
  const form = page.getByRole("dialog", {
    name: "Aussaat erfassen",
    exact: true,
  });
  await form
    .getByLabel("Pflanze *", { exact: true })
    .selectOption({ label: "Blattkultur · Beispiel" });
  await form.getByLabel("Datum *", { exact: true }).fill("2028-09-08");
  await form
    .getByLabel("Notizen", { exact: true })
    .fill("Mehrjährige eigene Beobachtung.");
  await form.getByLabel("Gesamtergebnis").selectOption("partial");
  await form.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(form).not.toBeVisible();
  await navigate(page, "Aussaat-Historie");
  const rows = page.getByRole("row").filter({ hasText: "2028" });
  await rows.getByRole("button", { name: "Details ansehen" }).click();
  const detail = page.getByRole("dialog", {
    name: "Blattkultur · Beispiel",
    exact: true,
  });
  await expect(
    detail
      .getByText("Mehrjährige eigene Beobachtung.", { exact: true })
      .first(),
  ).toBeVisible();
  await detail
    .getByRole("button", { name: "Ereignis erfassen", exact: true })
    .click();
  const event = page.getByRole("dialog", {
    name: "Ereignis erfassen",
    exact: true,
  });
  await event.getByLabel("Datum *").fill("2028-09-15");
  await event.getByLabel("Kulturereignis *").selectOption("germinated");
  await event
    .getByLabel("Notizen", { exact: true })
    .fill("Keimung beobachtet.");
  await event.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(event).not.toBeVisible();
  await expect(
    detail.getByText("Keimung beobachtet.", { exact: true }),
  ).toBeVisible();
  await detail.getByText("Angaben bei der Aussaat", { exact: true }).click();
  await expect(
    detail.getByText("Diese Momentaufnahme bleibt erhalten", { exact: false }),
  ).toBeVisible();
  await detail.getByRole("button", { name: "Schließen", exact: true }).click();
  await expect(page.getByRole("row").filter({ hasText: "2025" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "2027" })).toBeVisible();
});

test("locations and tasks work without temperature sensors", async ({
  page,
}) => {
  await open(page);
  await navigate(page, "Beete & Standorte");
  await page
    .getByRole("button", { name: "Standort anlegen", exact: true })
    .first()
    .click();
  const bed = page.getByRole("dialog", { name: "Standort anlegen" });
  await bed.getByLabel("Name *", { exact: true }).fill("Testbeet");
  await bed.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(bed).not.toBeVisible();
  await expect(page.getByRole("heading", { name: "Testbeet" })).toBeVisible();
  await navigate(page, "Aktuelle Kulturen");
  await page
    .getByRole("button", { name: "Aufgabe anlegen", exact: true })
    .click();
  const task = page.getByRole("dialog", { name: "Aufgabe anlegen" });
  await task.getByLabel("Titel *").fill("Beet prüfen");
  await task.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(task).not.toBeVisible();
  await page.getByRole("button", { name: "Als erledigt markieren" }).click();
  await page
    .getByRole("dialog", { name: "Gartenarbeit erledigen?", exact: true })
    .getByRole("button", { name: "Ja, als erledigt markieren", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Wieder öffnen" }),
  ).toBeVisible();
  await navigate(page, "Gartenkalender");
  await page.getByRole("button", { name: "Woche", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Beet prüfen ✓" }),
  ).toBeVisible();
});

test("read-only user can browse but never receives editing controls", async ({
  page,
}) => {
  await open(page, { role: "reader", demo: "1" });
  await expect(
    page.getByText("Du kannst diesen gemeinsamen Garten ansehen.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Aussaat erfassen", exact: true }),
  ).toHaveCount(0);
  await navigate(page, "Meine Pflanzen");
  await page
    .getByRole("button", { name: "Blattkultur · Beispiel", exact: true })
    .click();
  const detail = page.getByRole("dialog", {
    name: "Blattkultur · Beispiel",
    exact: true,
  });
  await expect(
    detail.getByRole("button", { name: "Bearbeiten", exact: true }),
  ).toHaveCount(0);
  await detail.getByRole("button", { name: "Schließen", exact: true }).click();
  await navigate(page, "Einstellungen");
  await page
    .locator(".settings-menu")
    .getByRole("button", { name: "Datensicherung & Import", exact: true })
    .click();
  await expect(
    page.getByText(
      "Datensicherung und Import sind Administratoren vorbehalten.",
    ),
  ).toBeVisible();
});

test("language, dark theme, responsiveness and accessibility", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1", dark: "1" });
  const failures = (
    await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze()
  ).violations;
  expect(failures).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("overview-dark.png"),
    fullPage: true,
  });
  await navigate(page, "Einstellungen");
  await page
    .getByLabel("Sprache der Oberfläche", { exact: true })
    .selectOption("en");
  await expect(
    page.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation")
      .getByRole("button", { name: "My plants", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeVisible();
});

test("errors preserve unsaved input and do not claim success", async ({
  page,
}) => {
  await open(page);
  await navigate(page, "Meine Pflanzen");
  await page
    .getByRole("button", { name: "Pflanze anlegen", exact: true })
    .first()
    .click();
  const form = page.getByRole("dialog", { name: "Pflanze anlegen" });
  await form.getByLabel("Name *", { exact: true }).fill("Bleibt im Formular");
  await page.route("**/__test_api/**", async (route) => {
    if (route.request().postDataJSON().operation === "create")
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ code: "conflict" }),
      });
    else await route.continue();
  });
  await form.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(form.getByRole("alert")).toContainText("inzwischen geändert");
  await expect(form.getByLabel("Name *", { exact: true })).toHaveValue(
    "Bleibt im Formular",
  );
  await form.getByRole("button", { name: "Abbrechen", exact: true }).click();
});

test("backup and confirmed restore, JSON and CSV downloads", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Einstellungen");
  await page
    .locator(".settings-menu")
    .getByRole("button", { name: "Datensicherung & Import", exact: true })
    .click();
  for (const name of ["JSON exportieren", "CSV-Tabellen exportieren"]) {
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name, exact: true }).click();
    const file = await downloadPromise;
    expect(file.suggestedFilename()).toMatch(/garden-planner.*\.(json|zip)$/);
  }
  await page
    .getByRole("button", { name: "Sicherung erstellen", exact: true })
    .click();
  const backup = page
    .locator(".item")
    .filter({ hasText: "Manuelle Sicherung" });
  await expect(backup.locator("strong")).toHaveText(/\d.*\d:\d{2}/);
  const backupDate = await backup.locator("strong").innerText();
  await backup
    .getByRole("button", { name: "Wiederherstellung prüfen", exact: true })
    .click();
  const review = page.getByRole("dialog", { name: "Importvorschau" });
  await expect(review.getByText(backupDate, { exact: true })).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Geprüfte Sicherung wiederherstellen" }),
  ).toBeDisabled();
  await review.getByLabel("Ich möchte den Datenbestand ersetzen.").check();
  await review
    .getByRole("button", { name: "Geprüfte Sicherung wiederherstellen" })
    .click();
  await expect(review).not.toBeVisible();
  await expect(
    page.getByText("Sicherung wiederhergestellt.", { exact: true }),
  ).toBeVisible();
});

test("confirmed delete removes only an explicitly selected unused plant", async ({
  page,
}) => {
  await open(page);
  await addPlant(page, "Nur zum Löschen");
  await page
    .getByRole("button", { name: "Nur zum Löschen", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Nur zum Löschen" })
    .getByRole("button", { name: "Löschen", exact: true })
    .click();
  const confirm = page.getByRole("dialog", {
    name: "Eintrag wirklich löschen?",
  });
  await confirm.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Nur zum Löschen" }),
  ).toBeVisible();
  await page
    .getByRole("dialog", { name: "Nur zum Löschen" })
    .getByRole("button", { name: "Löschen", exact: true })
    .click();
  await confirm
    .getByRole("button", { name: "Ja, endgültig löschen", exact: true })
    .click();
  await expect(confirm).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Nur zum Löschen", exact: true }),
  ).toHaveCount(0);
});

test("JSON and CSV imports require a preview and restore deleted data", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Einstellungen");
  await page
    .locator(".settings-menu")
    .getByRole("button", { name: "Datensicherung & Import", exact: true })
    .click();
  for (const [exportLabel, extension] of [
    ["JSON exportieren", ".json"],
    ["CSV-Tabellen exportieren", ".zip"],
  ]) {
    const waiting = page.waitForEvent("download");
    await page.getByRole("button", { name: exportLabel!, exact: true }).click();
    const downloaded = await waiting;
    const path = await downloaded.path();
    expect(downloaded.suggestedFilename()).toContain(extension!);
    await page.getByLabel("Importverfahren").selectOption("replace");
    await page.getByLabel("Datei importieren").setInputFiles(path!);
    const dialog = page.getByRole("dialog", { name: "Importvorschau" });
    await expect(
      dialog.getByRole("button", { name: "Geprüften Import übernehmen" }),
    ).toBeDisabled();
    await dialog.getByLabel("Ich möchte den Datenbestand ersetzen.").check();
    await dialog
      .getByRole("button", { name: "Geprüften Import übernehmen" })
      .click();
    await expect(dialog).not.toBeVisible();
    await expect(
      page.getByText("Import abgeschlossen.", { exact: true }),
    ).toBeVisible();
  }
});

test("import preview resolves identical metadata and explains content conflicts", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Einstellungen");
  await page
    .locator(".settings-menu")
    .getByRole("button", { name: "Datensicherung & Import", exact: true })
    .click();
  const waiting = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "JSON exportieren", exact: true })
    .click();
  const stream = await (await waiting).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const category = payload.tables.plant_categories.find(
    (c: { id: string }) => c.id === "flowers",
  );
  category.revision = 42;
  const plant = payload.tables.plants[0];
  const oldName = plant.data.name;
  plant.data.name = "Changed synthetic plant";
  await page.getByLabel("Datei importieren").setInputFiles({
    name: "conflict.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(payload)),
  });
  const review = page.getByRole("dialog", { name: "Importvorschau" });
  await expect(
    review.getByText("1 Datensatz automatisch als unverändert erkannt.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(review.getByText("Pflanze · " + oldName)).toBeVisible();
  await expect(
    review.getByText("Changed synthetic plant", { exact: true }),
  ).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Geprüften Import übernehmen" }),
  ).toBeDisabled();
  await review.getByLabel("Entscheidung", { exact: true }).selectOption("keep");
  await review
    .getByRole("button", { name: "Konfliktentscheidungen prüfen" })
    .click();
  await expect(
    review.getByText("Alle Entscheidungen sind geprüft.", { exact: false }),
  ).toBeVisible();
  await review
    .getByRole("button", { name: "Geprüften Import übernehmen" })
    .click();
  await expect(
    page.getByText("Import abgeschlossen.", { exact: true }),
  ).toBeVisible();
});

test("large JSON uploads are staged and still require an import preview", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Einstellungen");
  await page
    .locator(".settings-menu")
    .getByRole("button", { name: "Datensicherung & Import", exact: true })
    .click();
  const waiting = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "JSON exportieren", exact: true })
    .click();
  const stream = await (await waiting).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  await page.getByLabel("Datei importieren").setInputFiles({
    name: "large.json",
    mimeType: "application/json",
    buffer: Buffer.concat([...chunks, Buffer.alloc(20 * 1024 * 1024, 32)]),
  });
  const start = page.getByRole("button", { name: "Upload starten" });
  await expect(start).toBeVisible();
  const dialog = page.getByRole("dialog", { name: "Importvorschau" });
  await expect(dialog).not.toBeVisible();
  let lostAcknowledgement = false;
  await page.route("**/__test_api/**", async (route) => {
    if (
      !lostAcknowledgement &&
      route.request().postDataJSON().operation === "import_upload_chunk"
    ) {
      lostAcknowledgement = true;
      // The server accepted the data, but the client never received its response.
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await start.click();
  await expect(page.getByRole("progressbar", { name: "Upload" })).toBeVisible();
  await expect(
    page.getByText(
      /Verbindung unterbrochen. Automatischer Wiederholungsversuch/,
    ),
  ).toBeVisible();
  await expect(dialog).toBeVisible({ timeout: 45_000 });
  let releaseApply!: () => void;
  const waitForApply = new Promise<void>((resolve) => {
    releaseApply = resolve;
  });
  let applying = false;
  await page.route("**/__test_api/**", async (route) => {
    const operation = route.request().postDataJSON().operation;
    if (operation === "import_upload_apply") {
      applying = true;
      await waitForApply;
      await route.continue();
    } else if (operation === "import_upload_status" && applying) {
      await route.fulfill({ json: ["apply_records", 5, 10] });
    } else {
      await route.continue();
    }
  });
  try {
    await dialog
      .getByRole("button", { name: "Geprüften Import übernehmen" })
      .click();
    await expect(
      dialog.getByRole("progressbar", { name: "Datenübernahme" }),
    ).toBeVisible();
    await expect(
      dialog.getByText("5 von 10 Datensätzen verarbeitet"),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Abbrechen", exact: true }),
    ).toBeDisabled();
  } finally {
    releaseApply();
  }
  await expect(
    page.getByText("Import abgeschlossen.", { exact: true }),
  ).toBeVisible();
});

test("AI identification uses automatic HA language and explicit panel override", async ({
  page,
}) => {
  const requested: unknown[] = [];
  await page.route("**/__test_api/**", async (route) => {
    const body = route.request().postDataJSON();
    if (body.operation === "capabilities") {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: { ...(await response.json()), ai_plants: true },
      });
    } else if (body.operation === "ai_config") {
      await route.fulfill({
        json: {
          ai_entity: "ai_task.test",
          region_country: "DE",
          region_locality: "Test town",
        },
      });
    } else if (body.operation === "ai_identify") {
      requested.push(body.parameters.language);
      await route.fulfill({
        json: {
          token: "test",
          status: "unknown",
          candidates: [],
          message: "Synthetic answer",
        },
      });
    } else {
      await route.continue();
    }
  });
  await page.goto(
    "/?session=ai-lang-" +
      Math.random().toString(36).slice(2) +
      "&language=en-GB",
  );
  await expect(page.locator("garden-planner-panel")).toHaveAttribute(
    "lang",
    "en",
  );
  await navigate(page, "My plants");
  await page
    .getByRole("button", { name: "Prepare plant with AI", exact: true })
    .click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Plant name").fill("Basil");
  await dialog.getByRole("button", { name: "Find plant" }).click();
  await expect(dialog.getByText("Synthetic answer")).toBeVisible();
  expect(requested).toEqual(["en"]);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await navigate(page, "Settings");
  await page
    .getByLabel("Interface language", { exact: true })
    .selectOption("de");
  await navigate(page, "Meine Pflanzen");
  await page
    .getByRole("button", { name: "Pflanze mit KI vorbereiten", exact: true })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Pflanzenname").fill("Basilikum");
  await dialog.getByRole("button", { name: "Pflanze suchen" }).click();
  await expect(dialog.getByText("Synthetic answer")).toBeVisible();
  expect(requested).toEqual(["en", "de"]);
});

test("plant search and categories filter real data and text is never HTML", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await addPlant(page, "<img src=x onerror=alert(1)>");
  await page.getByLabel("Pflanzen suchen", { exact: true }).fill("<img");
  await expect(
    page.getByRole("button", {
      name: "<img src=x onerror=alert(1)>",
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await page.locator("garden-planner-panel").locator("img").count(),
  ).toBe(0);
  await page.getByLabel("Pflanzen suchen", { exact: true }).fill("");
  await page.getByLabel("Kategorie", { exact: true }).selectOption("herbs");
  await expect(
    page.getByRole("button", { name: "Kräuterkultur · Beispiel", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Blattkultur · Beispiel", exact: true }),
  ).toHaveCount(0);
});

test("form keyboard focus, Escape, validation and accessible labels", async ({
  page,
}) => {
  await open(page);
  await navigate(page, "Meine Pflanzen");
  const trigger = page
    .getByRole("button", { name: "Pflanze anlegen", exact: true })
    .first();
  await trigger.click();
  const dialog = page.getByRole("dialog", {
    name: "Pflanze anlegen",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("textbox", { name: "Name *", exact: true }),
  ).toBeVisible();
  await dialog.getByLabel("Name *", { exact: true }).fill("Mit Tastatur");
  await dialog
    .getByLabel("Keimtemperatur: Minimum (°C)", { exact: true })
    .fill("30");
  await dialog
    .getByLabel("Keimtemperatur: Maximum (°C)", { exact: true })
    .fill("10");
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Zahlenbereiche");
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
});

test("light appearance and calendar visual checks", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1" });
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("overview-light.png"),
    fullPage: true,
    scale: "css",
  });
  await navigate(page, "Gartenkalender");
  await page.getByRole("button", { name: "Jahr", exact: true }).click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("calendar-year.png"),
    fullPage: true,
    scale: "css",
  });
});

test("HA theme changes react and clearing the user removes cached private records", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await page
    .getByRole("button", { name: "Blattkultur · Beispiel", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Blattkultur · Beispiel", exact: true }),
  ).toBeVisible();
  await page.locator("garden-planner-panel").evaluate((element) => {
    const panel = element as HTMLElement & { hass: Hass };
    panel.hass = { ...panel.hass, themes: { darkMode: true } };
  });
  await expect(page.locator("garden-planner-panel")).toHaveAttribute(
    "dark",
    "",
  );
  await page.locator("garden-planner-panel").evaluate((element) => {
    const panel = element as HTMLElement & { hass: Hass };
    panel.hass = { ...panel.hass, user: undefined };
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByText("Blattkultur · Beispiel", { exact: true }),
  ).toHaveCount(0);
});

test("a late export response is discarded after the active user disappears", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Einstellungen");
  await page
    .locator(".settings-menu")
    .getByRole("button", { name: "Datensicherung & Import", exact: true })
    .click();
  let release!: () => void;
  let requested!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const incoming = new Promise<void>((resolve) => {
    requested = resolve;
  });
  let downloads = 0;
  page.on("download", () => {
    downloads++;
  });
  await page.route("**/__test_api/**", async (route) => {
    if (route.request().postDataJSON().operation === "export") {
      requested();
      await gate;
    }
    await route.continue();
  });
  await page
    .getByRole("button", { name: "JSON exportieren", exact: true })
    .click();
  await incoming;
  await page.locator("garden-planner-panel").evaluate((element) => {
    const panel = element as HTMLElement & { hass: Hass };
    panel.hass = { ...panel.hass, user: undefined };
  });
  const response = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.request().postDataJSON().operation === "export",
  );
  release();
  await (await response).finished();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  expect(downloads).toBe(0);
});

test("growing-window date pairs share rows on wide displays", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1" });
  await navigate(page, "Meine Pflanzen");
  await page
    .getByRole("button", { name: "Blattkultur · Beispiel", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Blattkultur · Beispiel", exact: true })
    .getByRole("button", { name: "Tätigkeitszeitraum hinzufügen", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Tätigkeitszeitraum hinzufügen",
    exact: true,
  });
  const startMonth = dialog.getByLabel("Startmonat *", { exact: true });
  const startDay = dialog.getByLabel("Starttag *", { exact: true });
  const endMonth = dialog.getByLabel("Endmonat *", { exact: true });
  const endDay = dialog.getByLabel("Endtag *", { exact: true });
  if (!testInfo.project.name.startsWith("mobile-")) {
    const [sm, sd, em, ed] = await Promise.all([
      startMonth.boundingBox(),
      startDay.boundingBox(),
      endMonth.boundingBox(),
      endDay.boundingBox(),
    ]);
    expect(sm!.y).toBe(sd!.y);
    expect(em!.y).toBe(ed!.y);
    expect(sm!.y).toBeLessThan(em!.y);
    expect(sm!.x).toBeLessThan(sd!.x);
    expect(em!.x).toBeLessThan(ed!.x);
  } else {
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await page.screenshot({
    path: testInfo.outputPath("window-date-pairs.png"),
    scale: "css",
  });
});

test("explicit reminder settings and editor grants are editable without YAML", async ({
  page,
}) => {
  await open(page, { demo: "1", host: "1" });
  await navigate(page, "Einstellungen");
  await page
    .locator(".settings-menu")
    .getByRole("button", { name: "Home-Assistant-Einstellungen", exact: true })
    .click();
  const enable = page.getByLabel("Erinnerungen ausdrücklich aktivieren", {
    exact: true,
  });
  await expect(enable).not.toBeChecked();
  await page
    .getByLabel("Test reader: Garden Planner bearbeiten", { exact: true })
    .check();
  await page
    .getByLabel("Bisheriger gemeinsamer Kanal (optional)", { exact: true })
    .selectOption("notify.test_local");
  await enable.check();
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(
    page.getByText("Einstellungen gespeichert.", { exact: true }),
  ).toBeVisible();
  await navigate(page, "Übersicht");
  await navigate(page, "Einstellungen");
  await expect(enable).toBeChecked();
  await enable.uncheck();
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(enable).not.toBeChecked();
});

test("week view includes overlapping activity periods and keeps concrete appointments", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1" });
  await navigate(page, "Gartenkalender");
  await page.getByRole("button", { name: "Woche", exact: true }).click();
  const possible = page.getByRole("region", { name: "Diese Woche möglich" });
  await expect(
    possible.getByRole("button", {
      name: /Blattkultur · Beispiel.*Direktsaat/,
    }),
  ).toBeVisible();
  await expect(
    possible.getByText("02.11.2026 – 08.11.2026", { exact: true }),
  ).toBeVisible();
  await calendarFilter(page, "Tätigkeit", ["Vorziehen"]);
  await expect(
    possible.getByText(/Keine passenden Tätigkeitszeiträume/),
  ).toBeVisible();
  await calendarFilter(page, "Tätigkeit", []);
  await page.getByLabel("Woche auswählen", { exact: true }).fill("2026-10-30");
  await page.getByLabel("Woche auswählen", { exact: true }).press("Tab");
  await expect(possible.getByText("01.11.2026", { exact: true })).toBeVisible();
  await possible
    .getByRole("button", { name: /Blattkultur · Beispiel.*Direktsaat/ })
    .click();
  await expect(
    page.getByRole("dialog", {
      name: "Direktsaat · Blattkultur · Beispiel",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Schließen", exact: true })
    .click();
  await page.screenshot({
    path: testInfo.outputPath("weekly-windows.png"),
    scale: "css",
  });
});

test("sensor suggestions stay anchored in the form and support keyboard and touch", async ({
  page,
}, testInfo) => {
  await open(page);
  await page.evaluate(() => {
    const host = (
      window as unknown as { gardenPlannerTestHost: { hass: Hass } }
    ).gardenPlannerTestHost;
    host.hass.states = {
      "sensor.greenhouse_air": {
        state: "22",
        attributes: {
          friendly_name: "Gewächshaus Luft",
          unit_of_measurement: "°C",
        },
      },
      "sensor.soil_temperature": {
        state: "unavailable",
        attributes: {
          friendly_name: "Boden Temperatur",
          device_class: "temperature",
        },
      },
      "sensor.greenhouse_humidity": {
        state: "60",
        attributes: {
          friendly_name: "Gewächshaus Feuchte",
          unit_of_measurement: "%",
        },
      },
    };
    const panel = document.querySelector(
      "garden-planner-panel",
    ) as HTMLElement & { hass: Hass };
    panel.hass = { ...host.hass };
  });
  await navigate(page, "Beete & Standorte");
  await page
    .locator("header")
    .getByRole("button", { name: "Standort anlegen", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Standort anlegen" });
  await dialog.getByLabel("Name *", { exact: true }).fill("Sensor-Testbeet");
  const input = dialog.getByRole("combobox", {
    name: "Temperatursensor (optional)",
  });
  await input.fill("GEWÄCHS");
  const list = dialog.getByRole("listbox", {
    name: "Temperatursensor (optional)",
  });
  await expect(list.getByRole("option")).toHaveCount(1);
  const [fieldBox, listBox] = await Promise.all([
    input.boundingBox(),
    list.boundingBox(),
  ]);
  expect(Math.abs(fieldBox!.x - listBox!.x)).toBeLessThan(2);
  expect(Math.abs(fieldBox!.width - listBox!.width)).toBeLessThan(2);
  expect(
    listBox!.y >= fieldBox!.y + fieldBox!.height ||
      listBox!.y + listBox!.height <= fieldBox!.y,
  ).toBe(true);
  expect(listBox!.y).toBeGreaterThanOrEqual(0);
  expect(listBox!.y + listBox!.height).toBeLessThanOrEqual(
    (await page.viewportSize())!.height,
  );
  expect(listBox!.x + listBox!.width).toBeLessThanOrEqual(
    (await page.viewportSize())!.width,
  );
  const accessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("sensor-options.png"),
    scale: "css",
  });
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(input).toHaveValue("sensor.greenhouse_air");
  await expect(list).toBeHidden();
  await expect(dialog).toBeVisible();
  await input.fill("Boden");
  const option = list.getByRole("option", { name: /Boden Temperatur/ });
  if (testInfo.project.name.startsWith("mobile-")) await option.tap();
  else await option.click();
  await expect(input).toHaveValue("sensor.soil_temperature");
  await page.evaluate(() => {
    const host = (
      window as unknown as { gardenPlannerTestHost: { hass: Hass } }
    ).gardenPlannerTestHost;
    for (let index = 0; index < 40; index++) {
      const suffix = String(index).padStart(2, "0");
      host.hass.states![`sensor.many_${suffix}`] = {
        state: "20",
        attributes: {
          friendly_name: `Many Test ${suffix}`,
          unit_of_measurement: "°C",
        },
      };
    }
    (
      document.querySelector("garden-planner-panel") as HTMLElement & {
        hass: Hass;
      }
    ).hass = { ...host.hass };
  });
  await input.fill("Many");
  await expect(list.getByRole("option")).toHaveCount(40);
  const longList = await list.boundingBox();
  expect(longList!.y).toBeGreaterThanOrEqual(0);
  expect(longList!.y + longList!.height).toBeLessThanOrEqual(
    (await page.viewportSize())!.height,
  );
  await input.press("ArrowUp");
  const last = list.getByRole("option", { name: /Many Test 39/ });
  if (testInfo.project.name.startsWith("mobile-")) await last.tap();
  else await last.click();
  await expect(input).toHaveValue("sensor.many_39");
  await input.fill("sensor.manual_temperature");
  await expect(
    dialog.getByText(/Keine passenden Temperatursensoren/),
  ).toBeVisible();
  await input.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(list).toBeHidden();
  await dialog.getByLabel("Art der Temperaturmessung").selectOption("soil");
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText("sensor.manual_temperature", { exact: false }),
  ).toBeVisible();
});

test("plant details keep varieties and chronological windows compact", async ({
  page,
}) => {
  await open(page);
  await addPlant(page, "Compact crop");
  await page.getByRole("button", { name: "Compact crop", exact: true }).click();
  const detail = page.getByRole("dialog", {
    name: "Compact crop",
    exact: true,
  });
  await detail
    .getByRole("button", { name: "Sorte hinzufügen", exact: true })
    .click();
  const variety = page.locator("#editor-dialog");
  await variety.getByLabel("Name *", { exact: true }).fill("Compact variety");
  await variety
    .getByLabel("Botanischer Name", { exact: true })
    .fill("Capsicum annuum");
  await variety
    .getByLabel("Notizen", { exact: true })
    .fill("Only in variety editor");
  await variety.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(variety).not.toBeVisible();
  const varietyItem = detail.locator("article").filter({
    has: page.getByRole("heading", {
      name: "Compact variety (Capsicum annuum)",
    }),
  });
  await expect(varietyItem).toBeVisible();
  await expect(varietyItem.getByText("Only in variety editor")).toHaveCount(0);
  await expect(varietyItem.locator("h3 span")).toHaveCSS("font-weight", "400");
  await varietyItem
    .getByRole("button", { name: "Bearbeiten", exact: true })
    .click();
  await expect(variety.getByLabel("Notizen", { exact: true })).toHaveValue(
    "Only in variety editor",
  );
  await variety.getByRole("button", { name: "Abbrechen", exact: true }).click();
  for (const [activity, month] of [
    ["prick_out", "3"],
    ["indoors", "2"],
  ]) {
    await detail
      .getByRole("button", {
        name: "Tätigkeitszeitraum hinzufügen",
        exact: true,
      })
      .click();
    const editor = page.locator("#editor-dialog");
    await editor
      .getByLabel("Tätigkeit *", { exact: true })
      .selectOption(activity!);
    await expect(
      editor.getByLabel("Sorte (optional)", { exact: true }),
    ).toHaveCount(0);
    await editor
      .getByLabel("Startmonat *", { exact: true })
      .selectOption(month!);
    await editor.getByLabel("Starttag *", { exact: true }).fill("1");
    await editor.getByLabel("Endmonat *", { exact: true }).selectOption(month!);
    await editor.getByLabel("Endtag *", { exact: true }).fill("28");
    await editor
      .getByLabel("Notizen", { exact: true })
      .fill("Visible window note");
    await editor
      .getByLabel("Regionale Hinweise", { exact: true })
      .fill("Only in window editor");
    await editor
      .getByRole("button", { name: "Speichern", exact: true })
      .click();
    await expect(editor).not.toBeVisible();
  }
  const windows = detail.locator("article").filter({
    has: page.getByRole("heading", {
      name: /^(Vorziehen|Pikieren) ·/,
    }),
  });
  await expect(windows).toHaveCount(2);
  await expect(windows.nth(0).getByRole("heading")).toContainText("Vorziehen");
  await expect(windows.nth(1).getByRole("heading")).toContainText("Pikieren");
  await expect(windows.nth(0).getByText("Visible window note")).toBeVisible();
  await expect(detail.getByText("Only in window editor")).toHaveCount(0);
});

test("all nine calendar activities have distinct bars and lifecycle order", async ({
  page,
}) => {
  await open(page);
  await addPlant(page, "Calendar colors");
  const sequence = [
    "indoors",
    "direct",
    "prick_out",
    "transplant",
    "care",
    "fertilize",
    "prune",
    "harvest",
    "other",
  ];
  // This case verifies calendar rendering, not nine repetitions of form CRUD.
  // The form save path is exercised independently by the CRUD/calendar tests.
  const session = new URL(page.url()).searchParams.get("session");
  const response = await page.request.post(`/__test_api/${session}`, {
    data: { operation: "list", parameters: { table: "plants" }, role: "admin" },
  });
  expect(response.ok()).toBe(true);
  const plant = (await response.json()).find(
    (p: { data: { name: string } }) => p.data.name === "Calendar colors",
  );
  for (const activity of [...sequence].reverse()) {
    const created = await page.request.post(`/__test_api/${session}`, {
      data: {
        operation: "create",
        role: "admin",
        parameters: {
          table: "growing_windows",
          data: {
            plant_id: plant.id,
            activity,
            environment: "outdoors",
            start_month: 11,
            start_day: 1,
            end_month: 11,
            end_day: 28,
          },
        },
      },
    });
    expect(created.ok()).toBe(true);
  }
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Gartenkalender");
  await expect(page.locator(".legend > button")).toHaveCount(9);
  const colors = await page
    .locator(".legend .dot")
    .evaluateAll((nodes) =>
      nodes.map((n) => getComputedStyle(n).backgroundColor),
    );
  expect(new Set(colors).size).toBe(9);
  const labels = [
    "Vorziehen",
    "Direktsaat",
    "Pikieren",
    "Auspflanzen",
    "Pflege",
    "Düngen",
    "Rückschnitt",
    "Ernte",
    "Sonstige",
  ];
  await page.getByRole("button", { name: "Jahr", exact: true }).click();
  await expect(page.locator(".year-grid .row-title small")).toHaveText(
    labels.map((v) => new RegExp(`^${v}`)),
  );
  await expect(page.locator(".year-grid .bar")).toHaveCount(9);
  expect(
    new Set(
      await page
        .locator(".year-grid .bar")
        .evaluateAll((nodes) =>
          nodes.map((n) => getComputedStyle(n).backgroundColor),
        ),
    ).size,
  ).toBe(9);
  await page.getByRole("button", { name: "Monat", exact: true }).click();
  await expect(page.locator(".month-list .badge")).toHaveText(labels);
  await page.getByRole("button", { name: "Woche", exact: true }).click();
  await expect(page.locator(".week-window")).toHaveCount(9);
  expect(
    await page
      .locator(".week-window")
      .evaluateAll((nodes) =>
        nodes.map((n) => n.className.replace("week-window ", "")),
      ),
  ).toEqual(sequence);
  await calendarFilter(page, "Tätigkeit", ["Pikieren"]);
  await expect(page.locator(".week-window")).toHaveCount(1);
});

test("user matrix persists separate push and email selections and viewing grants", async ({
  page,
}) => {
  await open(page, { host: "1" });
  await navigate(page, "Einstellungen");
  await page
    .locator(".settings-menu")
    .getByRole("button", { name: "Home-Assistant-Einstellungen", exact: true })
    .click();
  await expect(
    page.getByLabel("Test admin: Garden Planner sehen", { exact: true }),
  ).toBeDisabled();
  await page
    .getByLabel("Test reader: Garden Planner bearbeiten", { exact: true })
    .check();
  for (const [user, service] of [
    ["Test reader", "notify.push_one"],
    ["Test two", "notify.push_two"],
    ["Test three", "notify.push_three"],
  ]) {
    await page.getByLabel(`${user}: Push erhalten`, { exact: true }).check();
    await page
      .getByLabel(`${user}: Push erhalten: Gerät / Versandziel`, {
        exact: true,
      })
      .selectOption(service!);
  }
  await expect(
    page.getByLabel(
      "An bisherigen gemeinsamen Kanal senden (ggf. zusätzliche Empfänger)",
      { exact: true },
    ),
  ).not.toBeChecked();
  await page
    .getByLabel("Test reader: E-Mail erhalten", { exact: true })
    .check();
  await page
    .getByLabel("Test reader: E-Mail erhalten: Gerät / Versandziel", {
      exact: true,
    })
    .selectOption("notify.email");
  await page
    .getByLabel("Test reader: Empfänger-E-Mail-Adresse", { exact: true })
    .fill("reader@example.invalid");
  await page.getByLabel("Test three: E-Mail erhalten", { exact: true }).check();
  await page
    .getByLabel("Test three: E-Mail erhalten: Gerät / Versandziel", {
      exact: true,
    })
    .selectOption("entity:notify.email_three");
  await page
    .getByLabel("Erinnerungen ausdrücklich aktivieren", { exact: true })
    .check();
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(
    page.getByText("Einstellungen gespeichert.", { exact: true }),
  ).toBeVisible();
  await navigate(page, "Übersicht");
  await navigate(page, "Einstellungen");
  await expect(
    page.getByLabel("Test reader: Garden Planner bearbeiten", { exact: true }),
  ).toBeChecked();
  await expect(
    page.getByLabel("Test two: E-Mail erhalten", { exact: true }),
  ).not.toBeChecked();
  await expect(
    page.getByLabel("Test reader: Empfänger-E-Mail-Adresse", { exact: true }),
  ).toHaveValue("reader@example.invalid");
  await expect(
    page.getByLabel("Test three: E-Mail erhalten: Gerät / Versandziel", {
      exact: true,
    }),
  ).toHaveValue("entity:notify.email_three");
  await page
    .getByLabel("Test two: Garden Planner sehen", { exact: true })
    .uncheck();
  await expect(
    page.getByLabel("Test two: Push erhalten", { exact: true }),
  ).not.toBeChecked();
  await expect(
    page.getByLabel("Test two: Push erhalten", { exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(
    page.getByText("Einstellungen gespeichert.", { exact: true }),
  ).toBeVisible();
  for (const user of ["Test reader", "Test three"]) {
    await page.getByLabel(`${user}: Push erhalten`, { exact: true }).uncheck();
    await page
      .getByLabel(`${user}: E-Mail erhalten`, { exact: true })
      .uncheck();
  }
  await expect(
    page.getByLabel("Erinnerungen ausdrücklich aktivieren", { exact: true }),
  ).not.toBeChecked();
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(
    page.getByText("Einstellungen gespeichert.", { exact: true }),
  ).toBeVisible();
  const accessibility = await new AxeBuilder({ page })
    .include("garden-planner-panel")
    .analyze();
  expect(accessibility.violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("activity periods are plant-wide and variety forms have no plant measurements", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Meine Pflanzen");
  await page
    .getByRole("button", { name: "Blattkultur · Beispiel", exact: true })
    .click();
  const detail = page.getByRole("dialog", {
    name: "Blattkultur · Beispiel",
    exact: true,
  });
  await detail
    .getByRole("button", { name: "Sorte hinzufügen", exact: true })
    .click();
  const editor = page.locator("#editor-dialog");
  await expect(
    editor.getByLabel(
      /Keimtemperatur|Keimdauer|Kulturdauer|Saattiefe|Pflanzabstand|Reihenabstand/,
    ),
  ).toHaveCount(0);
  await editor.getByLabel("Name *", { exact: true }).fill("Thai example");
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await detail
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: /^Direktsaat/ }) })
    .getByRole("button", { name: "Bearbeiten", exact: true })
    .click();
  await expect(
    editor.getByLabel("Sorte (optional)", { exact: true }),
  ).toHaveCount(0);
  await editor.getByLabel("Notizen", { exact: true }).fill("For every variety");
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(
    detail.getByText("For every variety", { exact: true }),
  ).toBeVisible();
});

test("Home Assistant menu is reachable without rotating the phone", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1" });
  await page.evaluate(() => {
    document.documentElement.dataset.menuCount = "0";
    document.addEventListener("hass-toggle-menu", (event) => {
      document.documentElement.dataset.menuCount = String(
        Number(document.documentElement.dataset.menuCount) + 1,
      );
      document.documentElement.dataset.menuContract = String(
        event.bubbles && event.composed,
      );
    });
  });
  const menu = page.getByRole("button", {
    name: "Home-Assistant-Menü öffnen",
    exact: true,
  });
  await expect(menu).toBeVisible();
  if (testInfo.project.name.startsWith("mobile-")) await menu.tap();
  else await menu.click();
  await expect(page.locator("html")).toHaveAttribute("data-menu-count", "1");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(menu).toBeInViewport();
  if (testInfo.project.name.startsWith("mobile-")) await menu.tap();
  else await menu.click();
  await expect(page.locator("html")).toHaveAttribute("data-menu-count", "2");
  await expect(page.locator("html")).toHaveAttribute(
    "data-menu-contract",
    "true",
  );
});

test("plant form keeps sowing depth separate and both spacing fields together", async ({
  page,
}, testInfo) => {
  await open(page);
  await navigate(page, "Meine Pflanzen");
  await page
    .getByRole("button", { name: "Pflanze anlegen", exact: true })
    .first()
    .click();
  const editor = page.locator("#editor-dialog");
  const depth = editor.getByLabel("Saattiefe (cm)", { exact: true });
  await depth.scrollIntoViewIfNeeded();
  const [d, p, r] = await Promise.all([
    depth.boundingBox(),
    editor.getByLabel("Pflanzabstand (cm)", { exact: true }).boundingBox(),
    editor.getByLabel("Reihenabstand (cm)", { exact: true }).boundingBox(),
  ]);
  expect(d!.y).toBeLessThan(p!.y);
  if (!testInfo.project.name.startsWith("mobile-")) {
    expect(p!.y).toBe(r!.y);
    expect(p!.x).toBe(d!.x);
    expect(p!.x).toBeLessThan(r!.x);
  } else expect(p!.y).toBeLessThan(r!.y);
});

test("plant summary is compact and full information remains available", async ({
  page,
}, testInfo) => {
  await open(page);
  await navigate(page, "Meine Pflanzen");
  await page
    .getByRole("button", { name: "Pflanze anlegen", exact: true })
    .first()
    .click();
  const editor = page.locator("#editor-dialog");
  const note = "Lange eigene Beobachtung. ".repeat(160);
  await editor.getByLabel("Name *", { exact: true }).fill("Chili Übersicht");
  await editor
    .getByLabel("Botanischer Name", { exact: true })
    .fill("Capsicum annuum");
  await editor.getByLabel("Notizen", { exact: true }).fill(note);
  await editor
    .getByLabel("Keimtemperatur: optimal ab (°C)", { exact: true })
    .fill("22");
  await editor
    .getByLabel("Keimtemperatur: optimal bis (°C)", { exact: true })
    .fill("28");
  await editor
    .getByLabel("Keimdauer: mindestens (Tage)", { exact: true })
    .fill("8");
  await editor
    .getByLabel("Keimdauer: höchstens (Tage)", { exact: true })
    .fill("14");
  await editor.getByLabel("Saattiefe (cm)", { exact: true }).fill("0.5");
  await editor.getByLabel("Pflanzabstand (cm)", { exact: true }).fill("40");
  await editor.getByLabel("Reihenabstand (cm)", { exact: true }).fill("60");
  await editor
    .getByLabel("Kulturdauer: mindestens (Tage)", { exact: true })
    .fill("90");
  await editor
    .getByLabel("Kulturdauer: höchstens (Tage)", { exact: true })
    .fill("120");
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await page
    .getByRole("button", { name: "Chili Übersicht", exact: true })
    .click();
  const detail = page.locator("#detail-dialog");
  const full = detail.locator(".plant-full-information");
  await expect(full).toHaveJSProperty("open", false);
  await expect(detail.locator(".profile-facts")).toContainText("22–28 °C");
  await expect(detail.locator(".profile-facts")).toContainText("40 cm");
  await expect(detail.getByText(note, { exact: true })).not.toBeVisible();
  await detail
    .getByText("Alle Pflanzeninformationen anzeigen", { exact: true })
    .click();
  await expect(full).toHaveJSProperty("open", true);
  await expect(detail.getByText(note, { exact: true })).toBeVisible();
  await detail
    .getByText("Alle Pflanzeninformationen anzeigen", { exact: true })
    .click();
  await detail
    .getByRole("group", { name: "Pflanzenbereiche", exact: true })
    .getByRole("button", { name: "Beobachtungen", exact: true })
    .click();
  await expect(detail.locator("#plant-observations")).toBeFocused();
  await detail.evaluate((n) => (n.scrollTop = 0));
  await detail.screenshot({
    path: testInfo.outputPath("plant-summary.png"),
    scale: "css",
  });
  const accessibility = await new AxeBuilder({ page })
    .include("garden-planner-panel")
    .analyze();
  expect(accessibility.violations).toEqual([]);
});

test("calendar views share period-first details and show the matching note in tooltips", async ({
  page,
}, testInfo) => {
  await open(page);
  await navigate(page, "Meine Pflanzen");
  await page
    .getByRole("button", { name: "Pflanze anlegen", exact: true })
    .first()
    .click();
  const editor = page.locator("#editor-dialog");
  await editor.getByLabel("Name *", { exact: true }).fill("Kalenderpflanze");
  await editor
    .getByLabel("Botanischer Name", { exact: true })
    .fill("Synthetic calendar crop");
  await editor
    .getByLabel("Keimtemperatur: optimal ab (°C)", { exact: true })
    .fill("22");
  await editor
    .getByLabel("Keimtemperatur: optimal bis (°C)", { exact: true })
    .fill("28");
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(page.locator(".toast")).toHaveCSS("pointer-events", "none");
  await page
    .getByRole("button", { name: "Kalenderpflanze", exact: true })
    .click();
  const plant = page.getByRole("dialog", {
    name: "Kalenderpflanze",
    exact: true,
  });
  const note = "Nur dieses Zeitfenster: <b>eigene Notiz</b>.\nZweite Zeile.";
  for (const [activity, notes] of [
    ["direct", note],
    ["care", "Notiz des anderen Zeitfensters."],
  ]) {
    await plant
      .getByRole("button", {
        name: "Tätigkeitszeitraum hinzufügen",
        exact: true,
      })
      .click();
    await editor
      .getByLabel("Tätigkeit *", { exact: true })
      .selectOption(activity!);
    await editor.getByLabel("Startmonat *", { exact: true }).selectOption("11");
    await editor.getByLabel("Starttag *", { exact: true }).fill("1");
    await editor.getByLabel("Endmonat *", { exact: true }).selectOption("11");
    await editor.getByLabel("Endtag *", { exact: true }).fill("30");
    await editor.getByLabel("Notizen", { exact: true }).fill(notes!);
    await editor
      .getByRole("button", { name: "Speichern", exact: true })
      .click();
    await expect(editor).not.toBeVisible();
  }
  await plant.getByRole("button", { name: "Schließen", exact: true }).click();
  await navigate(page, "Gartenkalender");
  await expect(page.locator(".segmented").getByRole("button")).toHaveText([
    "Jahr",
    "Monat",
    "Woche",
  ]);
  for (const mode of ["Jahr", "Monat", "Woche"]) {
    await page.getByRole("button", { name: mode, exact: true }).click();
    const entry =
      mode === "Jahr"
        ? page.getByRole("button", {
            name: /Kalenderpflanze, Direktsaat, November 2026/,
          })
        : mode === "Monat"
          ? page.locator(".month-event.direct")
          : page.locator(".week-window.direct");
    expect(await entry.getAttribute("title")).toContain(note);
    if (mode === "Monat")
      await expect(entry.locator(".badge")).toHaveAttribute("title", note);
    if (mode === "Jahr") {
      await entry.focus();
      await entry.press("Enter");
    } else if (testInfo.project.name.startsWith("mobile-")) await entry.tap();
    else await entry.click();
    const detail = page.getByRole("dialog", {
      name: "Direktsaat · Kalenderpflanze",
      exact: true,
    });
    await expect(detail).toBeVisible();
    await expect(detail.locator(".calendar-window-note")).toHaveText(
      /Nur dieses Zeitfenster/,
    );
    await expect(
      detail.getByText("Notiz des anderen Zeitfensters.", { exact: true }),
    ).toHaveCount(0);
    await expect(detail.locator(".calendar-plant-profile")).toContainText(
      "Kalenderpflanze",
    );
    await expect(detail.locator(".calendar-plant-profile")).toContainText(
      "22 – 28 °C",
    );
    const [windowBox, profileBox] = await Promise.all([
      detail.locator(".calendar-window-card").boundingBox(),
      detail.locator(".calendar-plant-profile").boundingBox(),
    ]);
    expect(windowBox!.y).toBeLessThan(profileBox!.y);
    await expect(detail.locator("b")).toHaveCount(0);
    if (mode === "Jahr") {
      await detail.screenshot({
        path: testInfo.outputPath("calendar-period-detail.png"),
        scale: "css",
      });
      const a11y = await new AxeBuilder({ page })
        .include("garden-planner-panel")
        .analyze();
      expect(a11y.violations).toEqual([]);
    }
    await detail
      .getByRole("button", { name: "Schließen", exact: true })
      .click();
  }
});

test("read-only users can inspect calendar windows and open the full plant profile", async ({
  page,
}) => {
  await open(page, { demo: "1", role: "reader" });
  await navigate(page, "Gartenkalender");
  await page.getByRole("button", { name: "Woche", exact: true }).click();
  const entry = page.locator(".week-window.direct");
  await entry.click();
  const detail = page.getByRole("dialog", {
    name: "Direktsaat · Blattkultur · Beispiel",
    exact: true,
  });
  await expect(detail.locator(".calendar-window-card")).toBeVisible();
  await expect(
    detail.getByRole("button", {
      name: "Tätigkeitszeitraum bearbeiten",
      exact: true,
    }),
  ).toHaveCount(0);
  await detail
    .getByRole("button", { name: "Alle Pflanzendetails", exact: true })
    .click();
  const full = page.getByRole("dialog", {
    name: "Blattkultur · Beispiel",
    exact: true,
  });
  await expect(full).toBeVisible();
  await expect(
    full.getByRole("button", { name: "Bearbeiten", exact: true }),
  ).toHaveCount(0);
  await full.getByRole("button", { name: "Schließen", exact: true }).click();
  await expect(entry).toBeFocused();
});

test("long calendar notes remain complete behind a compact preview and editable", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Gartenkalender");
  await page.getByRole("button", { name: "Woche", exact: true }).click();
  await page.locator(".week-window.direct").click();
  const detail = page.getByRole("dialog", {
    name: "Direktsaat · Blattkultur · Beispiel",
    exact: true,
  });
  await detail
    .getByRole("button", { name: "Tätigkeitszeitraum bearbeiten", exact: true })
    .click();
  const editor = page.locator("#editor-dialog");
  const note = "Lange eigene Kalendernotiz. ".repeat(80);
  await editor.getByLabel("Notizen", { exact: true }).fill(note);
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(detail.getByText(note, { exact: true })).not.toBeVisible();
  await detail
    .getByText("Vollständige Notiz anzeigen", { exact: true })
    .click();
  await expect(detail.getByText(note, { exact: true })).toBeVisible();
});

test("calendar combines multiple category and activity filters across all views", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Gartenkalender");
  await calendarFilter(page, "Kategorie", ["Gemüse", "Blumen"]);
  await calendarFilter(page, "Tätigkeit", ["Direktsaat", "Auspflanzen"]);
  await page.getByRole("button", { name: "Jahr", exact: true }).click();
  await expect(page.locator(".year-grid .row-title")).toHaveCount(2);
  await expect(page.locator(".year-grid .row-title")).toContainText([
    "Blattkultur",
    "Blütenkultur",
  ]);
  await page.getByRole("button", { name: "Monat", exact: true }).click();
  await expect(page.locator(".month-event")).toHaveCount(1);
  await page.getByRole("button", { name: "Woche", exact: true }).click();
  await expect(page.locator(".week-window")).toHaveCount(1);
  await expect(page.locator(".week-event")).toHaveCount(0);
  await calendarFilter(page, "Tätigkeit", ["Direktsaat", "Pflege"]);
  await expect(page.locator(".week-window")).toHaveCount(1);
  await expect(
    page.getByText("Beet kontrollieren · Beispiel", { exact: true }),
  ).toBeVisible();
  await calendarFilter(page, "Kategorie", ["Blumen"]);
  await expect(page.locator(".week-window")).toHaveCount(0);
  await calendarFilter(page, "Kategorie", []);
  await expect(page.locator(".week-window")).toHaveCount(1);
  await calendarFilter(page, "Tätigkeit", []);
  await page.getByRole("button", { name: "Jahr", exact: true }).click();
  await expect(page.locator(".year-grid .row-title")).toHaveCount(4);
  const group = page.getByRole("group", { name: "Tätigkeit", exact: true });
  await group.locator("summary").click();
  const a11y = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(a11y.violations).toEqual([]);
});

test("year headings stay visible while scrolling vertically and the corner stays left", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1" });
  // Repeat synthetic fixtures only in this UI stress case, preserving actual IDs for selection.
  await page.evaluate(() => {
    const panel = document.querySelector(
      "garden-planner-panel",
    ) as HTMLElement & {
      tables: { growing_windows: unknown[] };
      requestUpdate(): void;
    };
    panel.tables = {
      ...panel.tables,
      growing_windows: Array.from(
        { length: 16 },
        () => panel.tables.growing_windows,
      ).flat(),
    };
    panel.requestUpdate();
  });
  await navigate(page, "Gartenkalender");
  await page.getByRole("button", { name: "Jahr", exact: true }).click();
  const scroll = page.locator(".year-scroll");
  await scroll.scrollIntoViewIfNeeded();
  const head = scroll.locator(".month-head").nth(1);
  const corner = scroll.locator(".month-head").first();
  const before = await head.boundingBox();
  const cornerBefore = await corner.boundingBox();
  await scroll.evaluate((node) => {
    node.scrollTop = 500;
    node.scrollLeft = 350;
  });
  await expect
    .poll(() =>
      head.evaluate((node) => Math.round(node.getBoundingClientRect().y)),
    )
    .toBe(Math.round(before!.y));
  await expect
    .poll(() =>
      corner.evaluate((node) => Math.round(node.getBoundingClientRect().x)),
    )
    .toBe(Math.round(cornerBefore!.x));
  const bounds = await scroll.boundingBox();
  const h = await corner.boundingBox();
  expect(h!.y).toBeGreaterThanOrEqual(bounds!.y);
  expect(h!.y + h!.height).toBeLessThan(bounds!.y + bounds!.height);
  await page.screenshot({
    path: testInfo.outputPath("year-sticky-headers.png"),
    scale: "css",
  });
});

test("personal reminder matrix works for readers and defaults newly available activities on", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1", host: "1", role: "reader" });
  const navigation = page.getByRole("navigation");
  const names = await navigation.getByRole("button").allTextContents();
  expect(names.indexOf("Erinnerungen")).toBe(
    names.indexOf("Beete & Standorte") + 1,
  );
  await navigate(page, "Erinnerungen");
  const matrix = page.getByRole("table");
  const direct = matrix.getByRole("checkbox", {
    name: "Blattkultur · Beispiel: Direktsaat",
    exact: true,
  });
  const care = matrix.getByRole("checkbox", {
    name: "Blattkultur · Beispiel: Pflege",
    exact: true,
  });
  await expect(direct).toBeChecked();
  await expect(care).toBeDisabled();
  await expect(care).not.toBeChecked();
  await expect(matrix.locator("input:checked")).toHaveCount(4);
  await expect(
    page.getByText(/Der Erinnerungsversand ist global ausgeschaltet/),
  ).toBeVisible();
  await direct.uncheck();
  await expect(direct).not.toBeChecked();
  await expect(direct).toBeEnabled();
  await navigate(page, "Übersicht");
  await navigate(page, "Erinnerungen");
  await expect(direct).not.toBeChecked();
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Erinnerungen");
  await expect(direct).not.toBeChecked();
  const session = new URL(page.url()).searchParams.get("session");
  async function command(
    operation: string,
    parameters: Record<string, unknown>,
  ) {
    const response = await page.request.post(`/__test_api/${session}`, {
      data: { operation, parameters, role: "admin", host: true },
    });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  const plants = await command("list", { table: "plants" });
  const plant = plants.find(
    (p: { data: { name: string } }) => p.data.name === "Blattkultur · Beispiel",
  );
  const data = {
    plant_id: plant.id,
    activity: "care",
    environment: "outdoors",
    start_month: 11,
    start_day: 1,
    end_month: 11,
    end_day: 30,
  };
  let window = await command("create", { table: "growing_windows", data });
  await page
    .getByRole("button", { name: "Aktualisieren", exact: true })
    .click();
  await expect(care).toBeEnabled();
  await expect(care).toBeChecked();
  await care.uncheck();
  await expect(page.locator(".reminder-save-status")).toHaveText("");
  await expect(care).toBeEnabled();
  await expect(care).not.toBeChecked();
  await command("delete", {
    table: "growing_windows",
    id: window.id,
    revision: window.revision,
    confirm: true,
  });
  await page
    .getByRole("button", { name: "Aktualisieren", exact: true })
    .click();
  await expect(care).toBeDisabled();
  window = await command("create", { table: "growing_windows", data });
  await page
    .getByRole("button", { name: "Aktualisieren", exact: true })
    .click();
  await expect(care).toBeEnabled();
  await expect(care).toBeChecked();
  await expect(direct).not.toBeChecked();
  const owner = await command("get_user_reminders", {});
  expect(owner.cells[plant.id].direct).toBe(true);
  const a11y = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(a11y.violations).toEqual([]);
  await matrix.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("personal-reminders.png"),
    scale: "css",
  });
});

test("failed personal reminder save preserves the previous checkbox state", async ({
  page,
}) => {
  await open(page, { demo: "1", host: "1", role: "reader" });
  await navigate(page, "Erinnerungen");
  const input = page.getByRole("checkbox", {
    name: "Blattkultur · Beispiel: Direktsaat",
    exact: true,
  });
  await expect(input).toBeChecked();
  await page.route("**/__test_api/**", async (route) => {
    const data = route.request().postDataJSON();
    if (data.operation === "set_user_reminders")
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ code: "invalid_data" }),
      });
    else await route.continue();
  });
  await input.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(input).toBeChecked();
  await expect(input).toBeEnabled();
});

test("selected activity periods become private tasks that readers can complete without regeneration", async ({
  page,
}) => {
  await open(page, { demo: "1", host: "1", role: "reader" });
  const session = new URL(page.url()).searchParams.get("session");
  async function api(
    operation: string,
    parameters: Record<string, unknown>,
    role = "reader",
  ) {
    const response = await page.request.post(`/__test_api/${session}`, {
      data: { operation, parameters, role, host: true },
    });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  const tasks = await api("list", { table: "tasks" });
  const task = tasks.find(
    (r: { data: { personal_generated?: boolean; date: string } }) =>
      r.data.personal_generated && r.data.date === "2026-11-01",
  );
  expect(task).toBeTruthy();
  const card = page.locator(`#task-${task.id}`);
  await expect(card).toBeVisible();
  const manual = page
    .locator(".task-card")
    .filter({ hasText: "Beet kontrollieren · Beispiel" });
  await expect(
    manual.getByRole("button", { name: "Als erledigt markieren" }),
  ).toHaveCount(0);
  await navigate(page, "Gartenkalender");
  await page.getByRole("button", { name: "Woche", exact: true }).click();
  await page.getByLabel("Woche auswählen", { exact: true }).fill("2026-11-01");
  await page.getByLabel("Woche auswählen", { exact: true }).press("Tab");
  await page.locator(".week-event.direct").click();
  await expect(
    page.getByRole("heading", { name: "Aktuelle Kulturen", exact: true }),
  ).toBeVisible();
  await expect(card).toBeFocused();
  await card
    .getByRole("button", { name: "Als erledigt markieren", exact: true })
    .click();
  const confirmTask = page.getByRole("dialog", {
    name: "Gartenarbeit erledigen?",
    exact: true,
  });
  await confirmTask
    .getByRole("button", { name: "Ja, als erledigt markieren", exact: true })
    .click();
  await expect(confirmTask).not.toBeVisible();
  await expect(
    card.getByRole("button", { name: "Wieder öffnen", exact: true }),
  ).toBeVisible();
  await navigate(page, "Übersicht");
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await expect(card).toHaveCount(0);
  const current = await api("get", { table: "tasks", id: task.id });
  expect(current.data.completed).toBe(true);
  await navigate(page, "Erinnerungen");
  const selected = page.getByRole("checkbox", {
    name: "Blattkultur · Beispiel: Direktsaat",
    exact: true,
  });
  await selected.uncheck();
  await expect(page.locator(".reminder-save-status")).toHaveText("");
  await expect(selected).toBeEnabled();
  let own = await api("list", { table: "tasks" });
  expect(
    own.filter(
      (r: { data: { source_window_id?: string } }) =>
        r.data.source_window_id === task.data.source_window_id,
    ),
  ).toHaveLength(1);
  await selected.check();
  await expect(page.locator(".reminder-save-status")).toHaveText("");
  await expect(selected).toBeEnabled();
  own = await api("list", { table: "tasks" });
  expect(own.filter((r: { id: string }) => r.id === task.id)).toHaveLength(1);
  expect(own.find((r: { id: string }) => r.id === task.id).data.completed).toBe(
    true,
  );
  const other = await api("list", { table: "tasks" }, "admin");
  const ownIds = new Set(
    own
      .filter(
        (r: { data: { personal_generated?: boolean } }) =>
          r.data.personal_generated,
      )
      .map((r: { id: string }) => r.id),
  );
  expect(
    other.filter(
      (r: { id: string; data: { personal_generated?: boolean } }) =>
        r.data.personal_generated && ownIds.has(r.id),
    ),
  ).toHaveLength(0);
  const foreignTask = other.find(
    (r: { data: { personal_generated?: boolean } }) =>
      r.data.personal_generated,
  );
  const forbidden = await page.request.post(`/__test_api/${session}`, {
    data: {
      operation: "get",
      parameters: { table: "tasks", id: foreignTask.id },
      role: "reader",
      host: true,
    },
  });
  expect(forbidden.ok()).toBe(false);
});

test("reminder checkboxes stay responsive during saving and persist the latest choice", async ({
  page,
}) => {
  await open(page, { demo: "1", host: "1", role: "reader" });
  await navigate(page, "Erinnerungen");
  const direct = page.getByRole("checkbox", {
    name: "Blattkultur · Beispiel: Direktsaat",
    exact: true,
  });
  await expect(direct).toBeChecked();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const received = new Promise<void>((resolve) => {
    started = resolve;
  });
  const batches: unknown[] = [];
  const operations: string[] = [];
  await page.route("**/__test_api/**", async (route) => {
    const data = route.request().postDataJSON();
    operations.push(data.operation);
    if (data.operation === "set_user_reminders") {
      batches.push(data.parameters.changes);
      if (batches.length === 1) {
        started();
        await gate;
      }
    }
    await route.continue();
  });
  await direct.uncheck();
  await received;
  await expect(direct).toBeEnabled();
  await direct.check();
  await expect(direct).toBeChecked();
  await expect(page.locator(".reminder-save-status")).not.toHaveText("");
  release();
  await expect(page.locator(".reminder-save-status")).toHaveText("");
  await expect(direct).toBeChecked();
  expect(batches).toHaveLength(2);
  expect(operations).toEqual(["set_user_reminders", "set_user_reminders"]);
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Erinnerungen");
  await expect(direct).toBeChecked();
});

test("calendar filters keep their width and close on outside click and Escape", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1" });
  await navigate(page, "Gartenkalender");
  const group = page.getByRole("group", { name: "Tätigkeit", exact: true });
  const summary = group.locator("summary");
  const before = await summary.boundingBox();
  await calendarFilter(page, "Tätigkeit", ["Pflege"]);
  const after = await summary.boundingBox();
  expect(Math.abs(before!.width - after!.width)).toBeLessThan(1);
  await summary.click();
  await expect(
    group.getByRole("checkbox", { name: "Vorziehen", exact: true }),
  ).toBeVisible();
  await group.getByRole("checkbox", { name: "Vorziehen", exact: true }).check();
  await page
    .getByRole("heading", { name: "Gartenkalender", exact: true })
    .click();
  await expect(group.locator("details")).not.toHaveAttribute("open");
  await summary.click();
  await expect(
    group.getByRole("checkbox", { name: "Pflege", exact: true }),
  ).toBeChecked();
  await expect(
    group.getByRole("checkbox", { name: "Vorziehen", exact: true }),
  ).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(group.locator("details")).not.toHaveAttribute("open");
  for (const mode of ["Jahr", "Monat", "Woche"]) {
    await page
      .locator(".segmented")
      .getByRole("button", { name: mode, exact: true })
      .click();
    const input = await page
      .locator(".calendar-navigation input")
      .boundingBox();
    const previous = await page
      .locator(".calendar-navigation")
      .getByRole("button", { name: "Zurück", exact: true })
      .boundingBox();
    const next = await page
      .locator(".calendar-navigation")
      .getByRole("button", { name: "Weiter", exact: true })
      .boundingBox();
    expect(input!.x).toBeGreaterThanOrEqual(previous!.x + previous!.width);
    expect(input!.x + input!.width).toBeLessThanOrEqual(next!.x);
    expect(Math.abs(input!.y - next!.y)).toBeLessThan(1);
  }
  if (testInfo.project.name === "desktop-chromium") {
    const boxes = await page
      .locator(".calendar-filters > label input, .calendar-filters summary")
      .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().y));
    expect(Math.max(...boxes) - Math.min(...boxes)).toBeLessThan(1);
  }
  await page.locator(".calendar-navigation").screenshot({
    path: testInfo.outputPath("calendar-date-controls-v018.png"),
    scale: "css",
  });
  await page.screenshot({
    path: testInfo.outputPath("calendar-controls-v018.png"),
    scale: "css",
  });
});

test("mobile reminder matrix leaves room to scroll activities", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1", host: "1", role: "reader" });
  await navigate(page, "Erinnerungen");
  await expect(page.getByRole("table")).toBeVisible();
  const region = page.locator(".reminders-scroll");
  const corner = page.locator(".reminders-table thead th").first();
  const before = await corner.boundingBox();
  if ((page.viewportSize()?.width ?? 0) < 600) {
    const bounds = await region.boundingBox();
    expect(before!.width).toBeLessThanOrEqual(120);
    expect(bounds!.width - before!.width).toBeGreaterThan(170);
    await region.evaluate((n) => {
      n.scrollLeft = 350;
    });
    const after = await corner.boundingBox();
    expect(Math.abs(before!.x - after!.x)).toBeLessThan(1);
  }
  await page.screenshot({
    path: testInfo.outputPath("reminders-mobile-v018.png"),
    scale: "css",
  });
});

test("a failed reminder batch rolls back only that batch while later choices save", async ({
  page,
}) => {
  await open(page, { demo: "1", host: "1", role: "reader" });
  await navigate(page, "Erinnerungen");
  const inputs = page.locator(".reminders-table input:enabled");
  await expect(inputs).toHaveCount(4);
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const received = new Promise<void>((resolve) => {
    started = resolve;
  });
  let calls = 0;
  await page.route("**/__test_api/**", async (route) => {
    if (
      route.request().postDataJSON().operation === "set_user_reminders" &&
      ++calls === 1
    ) {
      started();
      await gate;
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ code: "invalid_data" }),
      });
    } else await route.continue();
  });
  await inputs.nth(0).uncheck();
  await received;
  await inputs.nth(1).uncheck();
  release();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator(".reminder-save-status")).toHaveText("");
  await expect(inputs.nth(0)).toBeChecked();
  await expect(inputs.nth(1)).not.toBeChecked();
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Erinnerungen");
  await expect(inputs.nth(0)).toBeChecked();
  await expect(inputs.nth(1)).not.toBeChecked();
});

test("large reminder matrix batches rapid changes without disabling other plants", async ({
  page,
}, testInfo) => {
  await open(page, { host: "1", role: "reader" });
  const session = new URL(page.url()).searchParams.get("session");
  async function api(
    operation: string,
    parameters: Record<string, unknown> = {},
  ) {
    const response = await page.request.post(`/__test_api/${session}`, {
      data: { operation, parameters, role: "admin", host: true },
    });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  const payload = await api("export");
  const stamp = "2026-11-06T10:00:00+00:00";
  for (let i = 0; i < 200; i++) {
    const id = `matrix-plant-${i}`;
    payload.tables.plants.push({
      id,
      revision: 1,
      created_at: stamp,
      updated_at: stamp,
      data: {
        name: `Pflanze ${String(i).padStart(3, "0")} mit einem sehr langen Pflanzennamen`,
      },
    });
    payload.tables.growing_windows.push({
      id: `matrix-window-${i}`,
      revision: 1,
      created_at: stamp,
      updated_at: stamp,
      data: {
        plant_id: id,
        activity: "direct",
        environment: "outdoors",
        start_month: 11,
        start_day: 6,
        end_month: 11,
        end_day: 30,
      },
    });
  }
  const preview = await api("preview_import", { payload });
  await api("import", { payload, token: preview.token });
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Erinnerungen");
  const inputs = page.locator(".reminders-table input:enabled");
  await expect(inputs).toHaveCount(200);
  const batches: { enabled: boolean }[][] = [];
  await page.route("**/__test_api/**", async (route) => {
    const data = route.request().postDataJSON();
    if (data.operation === "set_user_reminders")
      batches.push(data.parameters.changes);
    await route.continue();
  });
  // A single input burst fits inside the debounce window, independent of machine speed.
  await inputs.evaluateAll((nodes) =>
    nodes.slice(0, 20).forEach((node) => {
      (node as HTMLInputElement).checked = false;
      node.dispatchEvent(new Event("change", { bubbles: true }));
    }),
  );
  await expect(inputs.nth(0)).not.toBeChecked();
  await expect(inputs.nth(19)).not.toBeChecked();
  await expect(inputs.nth(199)).toBeEnabled();
  await expect(page.locator(".reminder-save-status")).toHaveText("");
  expect(batches).toHaveLength(1);
  expect(batches[0]).toHaveLength(20);
  const corner = await page
    .locator(".reminders-table thead th")
    .first()
    .boundingBox();
  if ((page.viewportSize()?.width ?? 0) < 600)
    expect(corner!.width).toBeLessThanOrEqual(120);
  await page.locator(".reminders-scroll").screenshot({
    path: testInfo.outputPath("large-matrix-v018.png"),
    scale: "css",
  });
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Erinnerungen");
  await expect(inputs.nth(0)).not.toBeChecked();
  await expect(inputs.nth(19)).not.toBeChecked();
  await expect(inputs.nth(20)).toBeChecked();
});

test("perennial activity reminders default on and create private tasks per selection", async ({
  page,
}) => {
  await open(page, { host: "1", role: "reader" });
  const session = new URL(page.url()).searchParams.get("session");
  async function api(
    operation: string,
    parameters: Record<string, unknown> = {},
    role = "admin",
  ) {
    const response = await page.request.post(`/__test_api/${session}`, {
      data: { operation, parameters, role, host: true },
    });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  const plant = await api("create", {
    table: "plants",
    data: { name: "Himbeere" },
  });
  for (const activity of ["fertilize", "prune"])
    await api("create", {
      table: "growing_windows",
      data: {
        plant_id: plant.id,
        activity,
        environment: "outdoors",
        start_month: 11,
        start_day: 6,
        end_month: 11,
        end_day: 30,
      },
    });
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Erinnerungen");
  const fertilize = page.getByRole("checkbox", {
    name: "Himbeere: Düngen",
    exact: true,
  });
  const prune = page.getByRole("checkbox", {
    name: "Himbeere: Rückschnitt",
    exact: true,
  });
  await expect(fertilize).toBeChecked();
  await expect(prune).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "Himbeere: Vorziehen", exact: true }),
  ).toBeDisabled();
  await prune.uncheck();
  await expect(page.locator(".reminder-save-status")).toHaveText("");
  let tasks = await api("list", { table: "tasks" }, "reader");
  expect(
    tasks.every(
      (r: { data: { activity: string } }) => r.data.activity === "fertilize",
    ),
  ).toBe(true);
  expect(tasks.length).toBeGreaterThan(0);
  const other = await api("get_user_reminders");
  expect(other.cells[plant.id].prune).toBe(true);
  await prune.check();
  await expect(page.locator(".reminder-save-status")).toHaveText("");
  tasks = await api("list", { table: "tasks" }, "reader");
  expect(
    new Set(tasks.map((r: { data: { activity: string } }) => r.data.activity)),
  ).toEqual(new Set(["fertilize", "prune"]));
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Erinnerungen");
  await expect(prune).toBeChecked();
});

test("calendar native date fields remain inside their column at narrow widths", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1" });
  await navigate(page, "Gartenkalender");
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 900 });
    for (const mode of ["Monat", "Woche"]) {
      await page
        .locator(".segmented")
        .getByRole("button", { name: mode, exact: true })
        .click();
      const nav = page.locator(".calendar-navigation");
      const label = nav.locator("label");
      const input = nav.locator("input");
      const next = nav.getByRole("button", { name: "Weiter", exact: true });
      const field = await input.boundingBox(),
        container = await label.boundingBox(),
        arrow = await next.boundingBox();
      expect(field!.x + field!.width).toBeLessThanOrEqual(
        container!.x + container!.width + 0.5,
      );
      expect(container!.x + container!.width).toBeLessThan(arrow!.x);
      await expect(label).toHaveCSS("overflow", "hidden");
      await expect(label).toHaveCSS("contain", "inline-size");
      await expect(input).toHaveCSS("appearance", "none");
      await input.fill(mode === "Monat" ? "2026-09" : "2026-11-16");
      await input.press("Tab");
      const old = await input.inputValue();
      await next.click();
      await expect(input).not.toHaveValue(old);
      await nav.getByRole("button", { name: "Zurück", exact: true }).click();
      await expect(input).toHaveValue(old);
      if (width === 390)
        await nav.screenshot({
          path: testInfo.outputPath(`native-date-${mode}-v019.png`),
          scale: "css",
        });
    }
  }
});

test("generated work displays its full period in overview and task list", async ({
  page,
}) => {
  await open(page, { host: "1", role: "reader" });
  const session = new URL(page.url()).searchParams.get("session");
  async function api(operation: string, parameters: Record<string, unknown>) {
    const response = await page.request.post(`/__test_api/${session}`, {
      data: { operation, parameters, role: "admin", host: true },
    });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  const plant = await api("create", {
    table: "plants",
    data: { name: "Kiwi" },
  });
  await api("create", {
    table: "growing_windows",
    data: {
      plant_id: plant.id,
      activity: "prune",
      environment: "outdoors",
      start_month: 1,
      start_day: 15,
      end_month: 2,
      end_day: 28,
      notes: "Notiz zum Rückschnitt",
    },
  });
  await page.reload();
  const card = page.locator(".task-card").filter({ hasText: "Kiwi" }).first();
  await expect(card).toContainText("Rückschnitt · 15.01.2027 bis 28.02.2027");
  await expect(card).toContainText("Notiz zum Rückschnitt");
  await navigate(page, "Aktuelle Kulturen");
  await expect(card).toContainText("15.01.2027 bis 28.02.2027");
  await card
    .getByRole("button", { name: "Als erledigt markieren", exact: true })
    .click();
  const confirmTask = page.getByRole("dialog", {
    name: "Gartenarbeit erledigen?",
    exact: true,
  });
  await confirmTask
    .getByRole("button", { name: "Ja, als erledigt markieren", exact: true })
    .click();
  await expect(confirmTask).not.toBeVisible();
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Aktuelle Kulturen");
  await expect(card).toContainText("15.01.2027 bis 28.02.2027");
});

test("task completion requires an explicit confirmation and cancel preserves the task", async ({
  page,
}) => {
  await open(page, { demo: "1", host: "1", role: "reader" });
  const card = page
    .locator(".task-card")
    .filter({ hasText: "Blattkultur · Beispiel" })
    .filter({ hasText: "Direktsaat" })
    .first();
  await expect(card).toBeVisible();
  let writes = 0;
  await page.route("**/__test_api/**", async (route) => {
    if (
      route.request().postDataJSON().operation === "set_personal_task_completed"
    )
      writes++;
    await route.continue();
  });
  const button = card.getByRole("button", {
    name: "Als erledigt markieren",
    exact: true,
  });
  await button.click();
  const dialog = page.getByRole("dialog", {
    name: "Gartenarbeit erledigen?",
    exact: true,
  });
  await expect(dialog).toContainText("Blattkultur · Beispiel: Direktsaat");
  expect(writes).toBe(0);
  await dialog.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(button).toBeFocused();
  await expect(card).toBeVisible();
  await button.click();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  expect(writes).toBe(0);
  await button.click();
  await dialog
    .getByRole("button", { name: "Ja, als erledigt markieren", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  expect(writes).toBe(1);
});

test("neighbors link catalog plants reciprocally and retain optional free names", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1" });
  await addPlant(page, "Buschbohne");
  await addPlant(page, "Erdbeere");
  await navigate(page, "Nachbarn");
  const selector = page.getByLabel("Pflanze auswählen", { exact: true });
  await selector.selectOption({ label: "Buschbohne" });
  await page
    .getByRole("button", { name: "Nachbarn bearbeiten", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Nachbarn bearbeiten · Buschbohne",
    exact: true,
  });
  await dialog
    .getByRole("checkbox", { name: "Erdbeere: Gute Nachbarn", exact: true })
    .check();
  await expect(
    dialog.getByRole("checkbox", {
      name: "Buschbohne: Gute Nachbarn",
      exact: true,
    }),
  ).toHaveCount(0);
  await dialog
    .getByLabel("Weitere schlechte Nachbarn (ein Name pro Zeile)", {
      exact: true,
    })
    .fill("Fenchel\n<b>Ungepflegter Name</b>");
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".neighbor-group").first()).toContainText(
    "Erdbeere",
  );
  await expect(page.locator(".neighbor-group").last()).toContainText("Fenchel");
  await expect(page.locator(".neighbor-group b")).toHaveCount(0);
  await selector.selectOption({ label: "Erdbeere" });
  await expect(page.locator(".neighbor-group").first()).toContainText(
    "Buschbohne",
  );
  await page
    .getByRole("button", { name: "Nachbarn bearbeiten", exact: true })
    .click();
  const reverse = page.getByRole("dialog", {
    name: "Nachbarn bearbeiten · Erdbeere",
    exact: true,
  });
  await reverse
    .getByRole("checkbox", {
      name: "Buschbohne: Schlechte Nachbarn",
      exact: true,
    })
    .check();
  await expect(
    reverse.getByRole("checkbox", {
      name: "Buschbohne: Gute Nachbarn",
      exact: true,
    }),
  ).not.toBeChecked();
  await reverse.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(reverse).not.toBeVisible();
  await selector.selectOption({ label: "Buschbohne" });
  await expect(page.locator(".neighbor-group").last()).toContainText(
    "Erdbeere",
  );
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Nachbarn");
  await page
    .getByLabel("Pflanze auswählen", { exact: true })
    .selectOption({ label: "Buschbohne" });
  await expect(page.locator(".neighbor-group").last()).toContainText("Fenchel");
  await page.screenshot({
    path: testInfo.outputPath("neighbors-v0111.png"),
    scale: "css",
  });
});

test("seed choices save automatically and navigation drains pending saves", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1" });
  await navigate(page, "Saatgut & Einkauf");
  const buy = page.getByRole("radio", {
    name: "Blattkultur · Beispiel: Kaufen",
    exact: true,
  });
  let batches = 0;
  await page.route("**/__test_api/**", async (route) => {
    if (route.request().postDataJSON().operation === "set_seed_inventory")
      batches++;
    await route.continue();
  });
  await buy.check();
  await expect.poll(() => batches).toBe(1);
  await expect(page.locator(".seed-save-status")).toHaveText("");
  await expect(
    page.getByRole("button", { name: "Änderungen speichern", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("radio", {
      name: "Blattkultur · Beispiel: Vorhanden",
      exact: true,
    })
    .check();
  await navigate(page, "Übersicht");
  await expect(
    page.getByRole("heading", { name: "Übersicht", exact: true }),
  ).toBeVisible();
  expect(batches).toBe(2);
  await navigate(page, "Saatgut & Einkauf");
  await expect(
    page.getByRole("radio", {
      name: "Blattkultur · Beispiel: Vorhanden",
      exact: true,
    }),
  ).toBeChecked();
  await page.getByLabel("Status filtern", { exact: true }).selectOption("buy");
  await expect(buy).toHaveCount(0);
  await page
    .getByLabel("Status filtern", { exact: true })
    .selectOption("available");
  await expect(buy).toBeVisible();
  await page.locator(".seed-scroll").screenshot({
    path: testInfo.outputPath("seed-auto-v0111.png"),
    scale: "css",
  });
});

test("read-only users can browse shared neighbors and seed planning without editing", async ({
  page,
}) => {
  await open(page, { demo: "1", role: "reader" });
  await navigate(page, "Nachbarn");
  await expect(
    page.getByRole("button", { name: "Nachbarn bearbeiten", exact: true }),
  ).toHaveCount(0);
  await navigate(page, "Saatgut & Einkauf");
  await expect(page.locator(".seed-table input:enabled")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Änderungen speichern", exact: true }),
  ).toHaveCount(0);
  const a11y = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(a11y.violations).toEqual([]);
});

test("clearing the authenticated user closes a neighbor draft", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Nachbarn");
  await page
    .getByRole("button", { name: "Nachbarn bearbeiten", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.locator("garden-planner-panel").evaluate((element) => {
    const panel = element as HTMLElement & { hass: Hass };
    panel.hass = { ...panel.hass, user: undefined };
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByText("Blattkultur · Beispiel", { exact: true }),
  ).toHaveCount(0);
});

test("a failed seed autosave preserves choices without retrying or claiming success", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Saatgut & Einkauf");
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const received = new Promise<void>((resolve) => {
    started = resolve;
  });
  let writes = 0;
  await page.route("**/__test_api/**", async (route) => {
    if (route.request().postDataJSON().operation === "set_seed_inventory") {
      writes++;
      started();
      await gate;
    }
    await route.continue();
  });
  const choice = page.getByRole("radio", {
    name: "Blattkultur · Beispiel: Kaufen",
    exact: true,
  });
  await choice.check();
  await received;
  const session = new URL(page.url()).searchParams.get("session");
  const list = await page.request.post(`/__test_api/${session}`, {
    data: { operation: "list", parameters: { table: "plants" }, role: "admin" },
  });
  const plant = (await list.json()).find(
    (p: { data: { name: string } }) => p.data.name === "Blattkultur · Beispiel",
  );
  const edit = await page.request.post(`/__test_api/${session}`, {
    data: {
      operation: "update",
      parameters: {
        table: "plants",
        id: plant.id,
        revision: plant.revision,
        data: { notes: "Concurrent edit" },
      },
      role: "admin",
    },
  });
  expect(edit.ok()).toBe(true);
  release();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(choice).toBeChecked();
  await expect(
    page.getByRole("button", { name: "Erneut speichern", exact: true }),
  ).toBeVisible();
  await navigate(page, "Übersicht");
  await expect(
    page.getByRole("heading", { name: "Saatgut & Einkauf", exact: true }),
  ).toBeVisible();
  expect(writes).toBe(1);
  await page
    .getByRole("button", { name: "Auswahl verwerfen", exact: true })
    .click();
  await expect(
    page.getByRole("radio", {
      name: "Blattkultur · Beispiel: Offen",
      exact: true,
    }),
  ).toBeChecked();
});

test("losing edit rights during seed autosave clears pending state and permits navigation", async ({
  page,
}) => {
  await open(page, { demo: "1", role: "reader", host: "1" });
  const session = new URL(page.url()).searchParams.get("session");
  async function writers(value: string[]) {
    const response = await page.request.post(`/__test_api/${session}`, {
      data: {
        operation: "set_settings",
        parameters: { settings: { writers: value }, confirm: true },
        role: "admin",
        host: true,
      },
    });
    expect(response.ok()).toBe(true);
  }
  await writers(["test-reader"]);
  await page
    .getByRole("button", { name: "Aktualisieren", exact: true })
    .click();
  await navigate(page, "Saatgut & Einkauf");
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>((r) => {
      release = r;
    }),
    received = new Promise<void>((r) => {
      started = r;
    });
  await page.route("**/__test_api/**", async (route) => {
    if (route.request().postDataJSON().operation === "set_seed_inventory") {
      started();
      await gate;
    }
    await route.continue();
  });
  const input = page.getByRole("radio", {
    name: "Blattkultur · Beispiel: Kaufen",
    exact: true,
  });
  await expect(input).toBeEnabled();
  await input.check();
  await received;
  await writers([]);
  await page
    .getByRole("button", { name: "Aktualisieren", exact: true })
    .click();
  await expect(input).toBeDisabled();
  release();
  await navigate(page, "Übersicht");
  await expect(
    page.getByRole("heading", { name: "Übersicht", exact: true }),
  ).toBeVisible();
  await navigate(page, "Saatgut & Einkauf");
  await expect(
    page.getByRole("radio", {
      name: "Blattkultur · Beispiel: Offen",
      exact: true,
    }),
  ).toBeChecked();
});

test("seed radios stay responsive and latest choice wins while saving", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Saatgut & Einkauf");
  let release!: () => void, started!: () => void;
  const gate = new Promise<void>((r) => {
      release = r;
    }),
    received = new Promise<void>((r) => {
      started = r;
    });
  const batches: { state: string; revision: number }[][] = [];
  await page.route("**/__test_api/**", async (route) => {
    const d = route.request().postDataJSON();
    if (d.operation === "set_seed_inventory") {
      batches.push(d.parameters.changes);
      if (batches.length === 1) {
        started();
        await gate;
      }
    }
    await route.continue();
  });
  await page
    .getByRole("radio", {
      name: "Blattkultur · Beispiel: Vorhanden",
      exact: true,
    })
    .check();
  await received;
  const buy = page.getByRole("radio", {
    name: "Blattkultur · Beispiel: Kaufen",
    exact: true,
  });
  const latest = page.getByRole("radio", {
    name: "Blattkultur · Beispiel: Nicht benötigt",
    exact: true,
  });
  await expect(buy).toBeEnabled();
  await buy.check();
  await latest.check();
  await expect(latest).toBeChecked();
  release();
  await expect(page.locator(".seed-save-status")).toHaveText("");
  expect(batches).toHaveLength(2);
  expect(batches[0]![0]!.state).toBe("available");
  expect(batches[1]![0]!.state).toBe("unneeded");
  expect(batches[1]![0]!.revision).toBeGreaterThan(batches[0]![0]!.revision);
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Saatgut & Einkauf");
  await expect(latest).toBeChecked();
});

test("calendar legend quick filters are exclusive, toggle off and preserve categories", async ({
  page,
}) => {
  await open(page);
  const session = new URL(page.url()).searchParams.get("session");
  async function api(operation: string, parameters: Record<string, unknown>) {
    const r = await page.request.post(`/__test_api/${session}`, {
      data: { operation, parameters, role: "admin" },
    });
    expect(r.ok()).toBe(true);
    return r.json();
  }
  const plant = await api("create", {
    table: "plants",
    data: { name: "Quickfilterpflanze", category: "fruit" },
  });
  for (const activity of ["prune", "indoors", "care"])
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
      },
    });
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Gartenkalender");
  await calendarFilter(page, "Kategorie", ["Obst"]);
  const group = page.getByRole("group", {
    name: "Tätigkeit schnell filtern",
    exact: true,
  });
  for (const [mode, selector] of [
    ["Jahr", ".year-grid .bar"],
    ["Monat", ".month-event"],
    ["Woche", ".week-window"],
  ]) {
    await page
      .locator(".segmented")
      .getByRole("button", { name: mode!, exact: true })
      .click();
    await group
      .getByRole("button", { name: "Rückschnitt", exact: true })
      .click();
    await expect(page.locator(selector!)).toHaveCount(1);
    await expect(
      group.getByRole("button", { name: "Rückschnitt", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await group.getByRole("button", { name: "Vorziehen", exact: true }).click();
    await expect(page.locator(selector!)).toHaveCount(1);
    await expect(
      group.getByRole("button", { name: "Rückschnitt", exact: true }),
    ).toHaveAttribute("aria-pressed", "false");
    await group.getByRole("button", { name: "Vorziehen", exact: true }).click();
    await expect(page.locator(selector!)).toHaveCount(3);
    await expect(
      page
        .getByRole("group", { name: "Kategorie", exact: true })
        .locator("summary"),
    ).toHaveText("Obst");
  }
});

test("overview summary buttons open precisely matching plant, culture and success views", async ({
  page,
}) => {
  await open(page);
  const session = new URL(page.url()).searchParams.get("session");
  async function api(operation: string, parameters: Record<string, unknown>) {
    const r = await page.request.post(`/__test_api/${session}`, {
      data: { operation, parameters, role: "admin" },
    });
    expect(r.ok()).toBe(true);
    return r.json();
  }
  for (const [name, initial, result] of [
    ["Geplante Pflanze", "planned", "unknown"],
    ["Wachsende Pflanze", "sown", "unknown"],
    ["Erfolgreiche Pflanze", "sown", "successful"],
  ]) {
    const p = await api("create", { table: "plants", data: { name } });
    const c = await api("create", {
      table: "cultivations",
      data: {
        plant_id: p.id,
        date: "2026-11-06",
        method: "direct",
        initial_status: initial,
        result,
      },
    });
    if (result === "successful")
      await api("create", {
        table: "cultivation_events",
        data: { cultivation_id: c.id, date: "2026-11-06", status: "completed" },
      });
  }
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await page
    .locator(".stats")
    .getByRole("button", { name: /3 Pflanzen im Garten/ })
    .click();
  await expect(page.locator("main .grid .plant")).toHaveCount(3);
  await navigate(page, "Übersicht");
  await page
    .locator(".stats")
    .getByRole("button", { name: /1 Geplant/ })
    .click();
  await expect(
    page.getByLabel("Kulturen anzeigen", { exact: true }),
  ).toHaveValue("planned");
  await expect(page.locator("main .grid .plant")).toHaveCount(1);
  await expect(page.locator("main .grid .plant")).toContainText(
    "Geplante Pflanze",
  );
  await navigate(page, "Übersicht");
  await page
    .locator(".stats")
    .getByRole("button", { name: /1 Laufende Kulturen/i })
    .click();
  await expect(
    page.getByLabel("Kulturen anzeigen", { exact: true }),
  ).toHaveValue("active");
  await expect(page.locator("main .grid .plant")).toHaveCount(1);
  await expect(page.locator("main .grid .plant")).toContainText(
    "Wachsende Pflanze",
  );
  await navigate(page, "Übersicht");
  await page
    .locator(".stats")
    .getByRole("button", { name: /1 Erfolgreich dokumentiert/i })
    .click();
  await expect(
    page.getByRole("checkbox", {
      name: "Nur erfolgreich dokumentiert",
      exact: true,
    }),
  ).toBeChecked();
  await expect(page.locator("main tbody tr")).toHaveCount(1);
  await expect(page.locator("main tbody tr")).toContainText(
    "Erfolgreiche Pflanze",
  );
});

test("overview summary stays below navigation and jumps to upcoming work", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1" });
  const session = new URL(page.url()).searchParams.get("session");
  const rows = await page.request.post(`/__test_api/${session}`, {
    data: { operation: "list", parameters: { table: "plants" }, role: "admin" },
  });
  const plant = (await rows.json())[0];
  for (let i = 0; i < 24; i++) {
    const r = await page.request.post(`/__test_api/${session}`, {
      data: {
        operation: "create",
        parameters: {
          table: "growing_windows",
          data: {
            plant_id: plant.id,
            activity: "care",
            environment: "outdoors",
            start_month: 11,
            start_day: 1,
            end_month: 11,
            end_day: 30,
          },
        },
        role: "admin",
      },
    });
    expect(r.ok()).toBe(true);
  }
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  const stats = page.locator(".stats");
  await expect(stats.getByRole("button")).toHaveCount(5);
  const original = await stats.boundingBox();
  if ((page.viewportSize()?.width ?? 1000) < 760)
    expect(original!.height).toBeLessThan(105);
  await page.evaluate(() => window.scrollTo(0, 900));
  await expect
    .poll(async () => {
      const box = await stats.boundingBox();
      return Math.abs(
        box!.y -
          Number.parseFloat(
            await page
              .locator("garden-planner-panel")
              .evaluate((e) =>
                (e as HTMLElement).style.getPropertyValue("--gp-sticky-top"),
              ),
          ),
      );
    })
    .toBeLessThan(2);
  const before = await stats.boundingBox();
  await page.evaluate(() => window.scrollBy(0, 300));
  const after = await stats.boundingBox();
  expect(Math.abs(before!.y - after!.y)).toBeLessThan(2);
  await stats.getByRole("button", { name: /Offene Aufgaben/i }).click();
  const upcoming = page.getByRole("region", {
    name: "Nächste Gartenarbeiten",
    exact: true,
  });
  await expect(upcoming).toBeFocused();
  const position = await upcoming.boundingBox(),
    summary = await stats.boundingBox();
  expect(position!.y).toBeGreaterThanOrEqual(summary!.y + summary!.height - 1);
  expect(position!.y).toBeLessThan(page.viewportSize()!.height);
  await page.screenshot({
    path: testInfo.outputPath("overview-sticky-v0111.png"),
    scale: "css",
  });
});

test("a transient seed autosave error retries only after explicit recovery", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Saatgut & Einkauf");
  let count = 0;
  await page.route("**/__test_api/**", async (route) => {
    if (
      route.request().postDataJSON().operation === "set_seed_inventory" &&
      ++count === 1
    )
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ code: "storage_error" }),
      });
    else await route.continue();
  });
  const input = page.getByRole("radio", {
    name: "Blattkultur · Beispiel: Kaufen",
    exact: true,
  });
  await input.check();
  await expect(
    page.getByRole("button", { name: "Erneut speichern", exact: true }),
  ).toBeVisible();
  expect(count).toBe(1);
  await expect(input).toBeChecked();
  await page
    .getByRole("button", { name: "Erneut speichern", exact: true })
    .click();
  await expect(page.locator(".seed-save-status")).toHaveText("");
  expect(count).toBe(2);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Saatgut & Einkauf");
  await expect(input).toBeChecked();
});

test("all sections provide a direct return to overview", async ({ page }) => {
  await open(page, { demo: "1", host: "1" });
  for (const name of [
    "Gartenkalender",
    "Meine Pflanzen",
    "Aktuelle Kulturen",
    "Aussaat-Historie",
    "Beete & Standorte",
    "Erinnerungen",
    "Nachbarn",
    "Saatgut & Einkauf",
    "Einstellungen",
  ]) {
    await navigate(page, name);
    if (name === "Einstellungen") {
      await page
        .locator(".settings-menu")
        .getByRole("button", {
          name: "Home-Assistant-Einstellungen",
          exact: true,
        })
        .click();
      await expect(
        page.getByLabel("Erinnerungen ausdrücklich aktivieren", {
          exact: true,
        }),
      ).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 900));
      const bar = page.locator(".back-overview-bar");
      const top = await page
        .locator("garden-planner-panel")
        .evaluate((e) =>
          Number.parseFloat(
            (e as HTMLElement).style.getPropertyValue("--gp-sticky-top"),
          ),
        );
      await expect
        .poll(async () => Math.abs((await bar.boundingBox())!.y - top))
        .toBeLessThan(2);
      await expect(
        bar.getByRole("button", { name: "Zurück zur Übersicht", exact: true }),
      ).toBeInViewport();
    }
    await page
      .getByRole("button", { name: "Zurück zur Übersicht", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Übersicht", exact: true }),
    ).toBeVisible();
  }
});

test("neighbor matrix saves reciprocal states and pins both headings", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1" });
  await addPlant(page, "Matrix A");
  await addPlant(page, "Matrix B");
  await navigate(page, "Nachbarn");
  const cell = (a: string, b: string, state: string) =>
    page.getByRole("button", { name: `${a} / ${b}: ${state}`, exact: true });
  await cell("Matrix A", "Matrix B", "Nicht zugeordnet / unklar").click();
  await expect(cell("Matrix B", "Matrix A", "Gut")).toBeEnabled();
  await cell("Matrix A", "Matrix B", "Gut").click();
  await expect(cell("Matrix B", "Matrix A", "Ungünstig")).toBeEnabled();
  await cell("Matrix B", "Matrix A", "Ungünstig").click();
  await expect(
    cell("Matrix A", "Matrix B", "Nicht zugeordnet / unklar"),
  ).toBeEnabled();
  await page
    .getByLabel("Pflanzen in Zeilen und Spalten filtern", { exact: true })
    .fill("Matrix");
  await expect(page.locator(".neighbor-matrix tbody tr")).toHaveCount(2);
  await page
    .getByLabel("Pflanzen in Zeilen und Spalten filtern", { exact: true })
    .fill("");
  await page.evaluate(() => {
    const panel = document.querySelector(
      "garden-planner-panel",
    ) as HTMLElement & {
      tables: import("../src/types").Tables;
      requestUpdate(): void;
    };
    const base = panel.tables.plants[0]!;
    panel.tables = {
      ...panel.tables,
      plants: [
        ...panel.tables.plants,
        ...Array.from({ length: 45 }, (_, i) => ({
          ...base,
          id: `synthetic-matrix-${i}`,
          data: { ...base.data, name: `Test ${i}` },
        })),
      ],
    };
    panel.requestUpdate();
  });
  await expect(page.locator(".neighbor-matrix tbody tr")).toHaveCount(50);
  const scroll = page.locator(".neighbor-matrix-scroll");
  const head = scroll.locator("thead th").first(),
    row = scroll.locator("tbody th").first();
  const headBefore = await head.boundingBox(),
    rowBefore = await row.boundingBox();
  await scroll.evaluate((el) => {
    el.scrollTop = 200;
    el.scrollLeft = 200;
  });
  expect(Math.abs((await head.boundingBox())!.y - headBefore!.y)).toBeLessThan(
    2,
  );
  expect(Math.abs((await row.boundingBox())!.x - rowBefore!.x)).toBeLessThan(2);
  await page.screenshot({
    path: testInfo.outputPath("neighbor-matrix.png"),
    scale: "css",
  });
});

test("plant and variety photos persist independently and profile has real year bars", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1" });
  await navigate(page, "Meine Pflanzen");
  const card = page.locator(".catalog-card").first();
  await expect(card.locator(".catalog-facts dd")).toHaveCount(4);
  await card
    .getByRole("button", { name: "Details ansehen", exact: true })
    .click();
  const detail = page.locator("#detail-dialog");
  await detail
    .locator(".plant-detail-actions")
    .getByRole("button", { name: "Bearbeiten", exact: true })
    .click();
  const editor = page.locator("#editor-dialog");
  await editor
    .getByLabel("Botanischer Name", { exact: true })
    .fill("Solanum lycopersicum");
  await editor
    .getByLabel("Keimtemperatur: optimal ab (°C)", { exact: true })
    .fill("20");
  await editor
    .getByLabel("Keimtemperatur: optimal bis (°C)", { exact: true })
    .fill("25");
  await editor
    .getByLabel("Keimtemperatur: Minimum (°C)", { exact: true })
    .fill("12");
  await editor
    .getByLabel("Keimtemperatur: Maximum (°C)", { exact: true })
    .fill("35");
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 32;
    c.height = 24;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#328852";
    ctx.fillRect(0, 0, 32, 24);
    return c.toDataURL("image/png").split(",")[1]!;
  });
  await editor.getByLabel("Bild hochladen", { exact: true }).setInputFiles({
    name: "bad.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  });
  await expect(editor.getByRole("alert")).toContainText(
    "Bild konnte nicht verarbeitet",
  );
  await editor.getByLabel("Bild hochladen", { exact: true }).setInputFiles({
    name: "plant.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(editor.locator(".image-editor img")).toBeVisible();
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(
    detail.locator("img.profile-photo, .profile-photo img"),
  ).toBeVisible();
  await expect(
    detail.locator(".profile-year-grid .bar").first(),
  ).toBeAttached();
  await detail
    .getByRole("button", { name: "Sorte hinzufügen", exact: true })
    .click();
  await editor.getByLabel("Name *", { exact: true }).fill("Foto-Sorte");
  await editor.getByLabel("Bild hochladen", { exact: true }).setInputFiles({
    name: "variety.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(editor.locator(".image-editor img")).toBeVisible();
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await detail.locator(".variety-photo").scrollIntoViewIfNeeded();
  await expect(
    detail.locator("img.variety-photo, .variety-photo img"),
  ).toBeVisible();
  await detail
    .locator(".plant-detail-actions")
    .getByRole("button", { name: "Bearbeiten", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Bild entfernen", exact: true })
    .click();
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(
    detail.locator("img.profile-photo, .profile-photo img"),
  ).toHaveCount(0);
  await detail.locator(".variety-photo").scrollIntoViewIfNeeded();
  await expect(
    detail.locator("img.variety-photo, .variety-photo img"),
  ).toBeVisible();
  await detail.evaluate((e) => (e.scrollTop = 0));
  await detail.screenshot({
    path: testInfo.outputPath("plant-profile.png"),
    scale: "css",
  });
  const result = await new AxeBuilder({ page })
    .include("garden-planner-panel")
    .analyze();
  expect(result.violations).toEqual([]);
  await detail.getByRole("button", { name: "Schließen", exact: true }).click();
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Meine Pflanzen");
  await page
    .locator(".catalog-card")
    .first()
    .getByRole("button", { name: "Details ansehen", exact: true })
    .click();
  await detail.locator(".variety-photo").scrollIntoViewIfNeeded();
  await expect(
    detail.locator("img.variety-photo, .variety-photo img"),
  ).toBeVisible();
});

async function journalFixture(page: Page): Promise<string> {
  const session = new URL(page.url()).searchParams.get("session");
  const create = async (table: string, data: Record<string, unknown>) => {
    const r = await page.request.post(`/__test_api/${session}`, {
      data: { operation: "create", parameters: { table, data }, role: "admin" },
    });
    expect(r.ok()).toBe(true);
    return r.json();
  };
  const plant = await create("plants", { name: "Tomato yield" });
  const variety = await create("varieties", {
    plant_id: plant.id,
    name: "Roma",
  });
  const bed = await create("locations", { name: "Harvest bed" });
  const culture = await create("cultivations", {
    plant_id: plant.id,
    variety_id: variety.id,
    location_id: bed.id,
    date: "2026-04-01",
    method: "direct",
    quantity: 100,
    plant_count: 20,
  });
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  return culture.id;
}

test("seed lots retain quantities, dates, germination and storage independently from shopping", async ({
  page,
}, testInfo) => {
  await open(page, { demo: "1" });
  await navigate(page, "Saatgut & Einkauf");
  await page
    .getByRole("button", {
      name: "Bestände öffnen: Blattkultur · Beispiel",
      exact: true,
    })
    .click();
  const stock = page.locator("#seed-lots"),
    editor = page.locator("#editor-dialog");
  await stock
    .getByRole("button", { name: "Saatgutlos hinzufügen", exact: true })
    .click();
  await editor
    .getByLabel("Packung / Los *", { exact: true })
    .fill("Packet 2024");
  await editor.getByLabel("Bestandsmenge *", { exact: true }).fill("25");
  await editor.getByLabel("Kaufjahr", { exact: true }).fill("2024");
  await editor
    .getByLabel("Haltbar / keimfähig bis", { exact: true })
    .fill("2025-12-31");
  await editor.getByLabel("Angebrochen am", { exact: true }).fill("2026-10-01");
  await editor
    .getByLabel("Getestete Keimfähigkeit (%)", { exact: true })
    .fill("90");
  await editor.getByLabel("Lagerort", { exact: true }).fill("Box A");
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(stock).toContainText("Box A");
  await expect(stock).toContainText("angegebene Datum ist überschritten");
  await expect(stock.locator(".stock-total")).toContainText("25 Samen");
  await stock
    .getByRole("button", { name: "Saatgutlos hinzufügen", exact: true })
    .click();
  await editor
    .getByLabel("Packung / Los *", { exact: true })
    .fill("New packet");
  await editor.getByLabel("Einheit *", { exact: true }).selectOption("g");
  await editor.getByLabel("Bestandsmenge *", { exact: true }).fill("2.5");
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(stock.locator(".stock-total")).toContainText("25 Samen · 2,5 g");
  await expect(
    page.getByRole("radio", {
      name: "Blattkultur · Beispiel: Offen",
      exact: true,
    }),
  ).toBeChecked();
  await stock
    .locator(".stock-lot")
    .first()
    .getByRole("button", { name: "Bearbeiten", exact: true })
    .click();
  await editor.getByLabel("Bestandsmenge *", { exact: true }).fill("20");
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(stock.locator(".stock-total")).toContainText("20 Samen");
  await page.screenshot({
    path: testInfo.outputPath("seed-stock-v012.png"),
    scale: "css",
  });
});

test("garden mode records repeated harvests and reports totals per plant with separate piece counts", async ({
  page,
}, testInfo) => {
  await open(page);
  await journalFixture(page);
  await navigate(page, "Aktuelle Kulturen");
  await page.getByRole("button", { name: "Gartenmodus", exact: true }).click();
  const garden = page.locator(".garden-mode"),
    editor = page.locator("#editor-dialog");
  for (const [amount, unit] of [
    [10, "kg"],
    [10000, "g"],
    [4, "pieces"],
  ] as const) {
    await garden
      .locator(".garden-actions")
      .getByRole("button", { name: "Ernte erfassen", exact: true })
      .click();
    await editor
      .getByLabel("Erntemenge *", { exact: true })
      .fill(String(amount));
    await editor.getByLabel("Einheit *", { exact: true }).selectOption(unit);
    await editor
      .getByRole("button", { name: "Speichern", exact: true })
      .click();
    await expect(editor).not.toBeVisible();
  }
  const total = garden.locator(".harvest-total");
  await expect(total).toContainText("20 kg");
  await expect(total).toContainText("4 Stück");
  await expect(total).toContainText("1 kg · 0,2 Stück");
  await expect(garden.locator(".journal-entry")).toHaveCount(3);
  await page
    .getByRole("button", { name: "Ernte & Auswertung", exact: true })
    .click();
  const analysis = page.locator(".harvest-analysis");
  await expect(analysis.locator("tbody")).toContainText("20 kg");
  await expect(analysis.locator("tbody")).toContainText("Tomato yield");
  await analysis
    .getByLabel("Vergleichen nach", { exact: true })
    .selectOption("variety");
  await expect(analysis.locator("tbody")).toContainText("Roma");
  await analysis
    .getByLabel("Vergleichen nach", { exact: true })
    .selectOption("location");
  await expect(analysis.locator("tbody")).toContainText("Harvest bed");
  await analysis
    .getByLabel("Vergleichen nach", { exact: true })
    .selectOption("year");
  await expect(analysis.locator("tbody")).toContainText("2026");
  await page.screenshot({
    path: testInfo.outputPath("harvest-analysis-v012.png"),
    scale: "css",
  });
});

test("journal photos and pest notes persist without advancing cultivation status", async ({
  page,
}, testInfo) => {
  await open(page);
  await journalFixture(page);
  await navigate(page, "Aktuelle Kulturen");
  await page.getByRole("button", { name: "Gartenmodus", exact: true }).click();
  const garden = page.locator(".garden-mode"),
    editor = page.locator("#editor-dialog");
  await garden
    .locator(".garden-actions")
    .getByRole("button", { name: "Beobachtung notieren", exact: true })
    .click();
  await editor
    .getByLabel("Eintragsart *", { exact: true })
    .selectOption("pest");
  await editor
    .getByLabel("Notizen", { exact: true })
    .fill("Aphids observed; leaves inspected.");
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 40;
    c.height = 30;
    c.getContext("2d")!.fillRect(0, 0, 40, 30);
    return c.toDataURL("image/png").split(",")[1]!;
  });
  await editor.getByLabel("Bild hochladen", { exact: true }).setInputFiles({
    name: "observation.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(editor.locator(".image-editor img")).toBeVisible();
  await expect(editor.locator(".camera-file")).toHaveAttribute(
    "capture",
    "environment",
  );
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await garden.locator(".journal-photo").scrollIntoViewIfNeeded();
  await expect(garden.locator(".journal-photo")).toBeVisible();
  await expect
    .poll(() =>
      garden
        .locator(".journal-photo img")
        .evaluate((img) => (img as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(garden).toContainText("Aphids observed");
  const chooserPromise = page.waitForEvent("filechooser");
  await garden
    .locator(".garden-actions")
    .getByRole("button", { name: "Foto aufnehmen", exact: true })
    .click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: "second-photo.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(editor.locator(".image-editor img")).toBeVisible();
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(garden.locator(".journal-photo")).toHaveCount(2);
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await navigate(page, "Aktuelle Kulturen");
  await page.getByRole("button", { name: "Gartenmodus", exact: true }).click();
  await expect(garden.locator(".journal-photo")).toHaveCount(2);
  await expect(garden).toContainText("Aphids observed");
  await page.screenshot({
    path: testInfo.outputPath("garden-journal-v012.png"),
    scale: "css",
  });
  const a11y = await new AxeBuilder({ page })
    .include("garden-planner-panel")
    .analyze();
  expect(a11y.violations).toEqual([]);
});

test("culture cover upload works in normal editing and cards stay compact", async ({
  page,
}, testInfo) => {
  await open(page);
  await journalFixture(page);
  await navigate(page, "Aktuelle Kulturen");
  const card = page.locator(".culture-card").first();
  await expect(card).toContainText("Roma");
  await card
    .getByRole("button", { name: "Bearbeiten: Tomato yield", exact: true })
    .click();
  const editor = page.locator("#editor-dialog");
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 40;
    c.height = 40;
    c.getContext("2d")!.fillRect(0, 0, 40, 40);
    return c.toDataURL("image/png").split(",")[1]!;
  });
  await editor.getByLabel("Bild hochladen", { exact: true }).setInputFiles({
    name: "culture.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(editor.locator(".image-editor img")).toBeVisible();
  await editor
    .getByRole("checkbox", { name: "Steht tatsächlich im Freien", exact: true })
    .check();
  await editor
    .getByRole("checkbox", { name: "Frostempfindlich", exact: true })
    .check();
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator("garden-journal-photo img")).toBeVisible();
  await card
    .getByRole("button", { name: "Bearbeiten: Tomato yield", exact: true })
    .click();
  await expect(editor.locator(".image-editor img")).toBeVisible();
  await editor.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await page.screenshot({
    path: testInfo.outputPath("culture-cards.png"),
    scale: "css",
  });
});

test("seed stock expands between its plant row and the following plant", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Saatgut & Einkauf");
  await page
    .getByRole("button", {
      name: "Bestände öffnen: Blattkultur · Beispiel",
      exact: true,
    })
    .click();
  await expect(page.locator(".stock-expanded #seed-lots")).toBeVisible();
  expect(
    await page
      .locator(".stock-expanded")
      .evaluate((row) => row.previousElementSibling?.textContent),
  ).toContain("Blattkultur");
  expect(
    await page
      .locator(".stock-expanded")
      .evaluate((row) => row.nextElementSibling?.textContent),
  ).toContain("Blütenkultur");
});

test("manual tasks can be postponed and recur once after confirmed completion", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Aktuelle Kulturen");
  const session = new URL(page.url()).searchParams.get("session");
  const response = await page.request.post(`/__test_api/${session}`, {
    data: {
      operation: "create",
      role: "admin",
      parameters: {
        table: "tasks",
        data: {
          title: "Water test",
          date: "2026-11-06",
          activity: "care",
          repeat_every_days: 3,
        },
      },
    },
  });
  expect(response.ok()).toBe(true);
  await page
    .getByRole("button", { name: "Aktualisieren", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Verschieben: Water test", exact: true })
    .click();
  const dialog = page.locator("#postpone-dialog");
  await dialog.getByLabel("Neuer Termin", { exact: true }).fill("2026-11-10");
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const task = page
    .locator("article")
    .filter({
      has: page.getByRole("heading", { name: "Water test", exact: true }),
    })
    .last();
  await task
    .getByRole("button", { name: "Als erledigt markieren", exact: true })
    .click();
  await page
    .locator("#complete-task-dialog")
    .getByRole("button", { name: "Ja, als erledigt markieren", exact: true })
    .click();
  // Closing confirms the awaited save and recurrence transaction have completed.
  await expect(page.locator("#complete-task-dialog")).not.toBeVisible();
  const records = await page.request.post(`/__test_api/${session}`, {
    data: { operation: "list", parameters: { table: "tasks" }, role: "admin" },
  });
  const tasks = (await records.json()).filter(
    (t: { data: { title: string } }) => t.data.title === "Water test",
  );
  expect(tasks).toHaveLength(2);
  expect(
    tasks.some((t: { data: { date: string } }) => t.data.date === "2026-11-13"),
  ).toBe(true);
});

test("cultivation event photos upload, survive editing and reload, and can be removed", async ({
  page,
}) => {
  await open(page);
  await journalFixture(page);
  await navigate(page, "Aktuelle Kulturen");
  await page
    .getByRole("button", {
      name: "Ereignis erfassen: Tomato yield",
      exact: true,
    })
    .click();
  const editor = page.locator("#editor-dialog");
  await editor.getByLabel("Kulturereignis *").selectOption("germinated");
  await editor
    .getByLabel("Notizen", { exact: true })
    .fill("Keimung mit Ereignisfoto");
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 40;
    c.getContext("2d")!.fillRect(0, 0, 40, 40);
    return c.toDataURL("image/png").split(",")[1]!;
  });
  await expect(editor.locator(".camera-file")).toHaveAttribute(
    "capture",
    "environment",
  );
  await editor.getByLabel("Bild hochladen", { exact: true }).setInputFiles({
    name: "event.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(editor.locator(".image-editor img")).toBeVisible();
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await page.reload();
  await navigate(page, "Aktuelle Kulturen");
  await page
    .locator(".culture-card")
    .getByRole("button", { name: "Details ansehen", exact: true })
    .click();
  let event = page
    .locator(".timeline article")
    .filter({ hasText: "Keimung mit Ereignisfoto" });
  await event.locator("garden-journal-photo").scrollIntoViewIfNeeded();
  await expect(event.locator("garden-journal-photo img")).toBeVisible();
  await event.getByRole("button", { name: "Bearbeiten", exact: true }).click();
  await expect(editor.locator(".image-editor img")).toBeVisible();
  await editor
    .getByLabel("Notizen", { exact: true })
    .fill("Bearbeitet mit Ereignisfoto");
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  event = page
    .locator(".timeline article")
    .filter({ hasText: "Bearbeitet mit Ereignisfoto" });
  await event.locator("garden-journal-photo").scrollIntoViewIfNeeded();
  await expect(event.locator("garden-journal-photo img")).toBeVisible();
  await event.getByRole("button", { name: "Bearbeiten", exact: true }).click();
  await editor
    .getByRole("button", { name: "Bild entfernen", exact: true })
    .click();
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(event.locator("garden-journal-photo")).toHaveCount(0);
});

async function submitBedPlacement(plan: Locator): Promise<void> {
  const next = plan.getByRole("button", {
    name: "Im Beet platzieren",
    exact: false,
  });
  if (await next.isVisible()) await next.click();
  await plan
    .getByRole("button", { name: "Belegung speichern", exact: true })
    .click();
}
async function saveBedPlacement(plan: Locator): Promise<void> {
  await submitBedPlacement(plan);
  // The modal already closes when entering placement mode. Wait for the
  // placement controls to disappear only after the save response arrives.
  await expect(plan.locator(".placement-controls")).toHaveCount(0);
  await expect(plan.getByText("Gespeichert.", { exact: true })).toBeVisible();
}
test("bed planner saves a scaled U bed, crop rows and succession without losing history", async ({
  page,
}, testInfo) => {
  await open(page);
  const session = new URL(page.url()).searchParams.get("session");
  async function api(operation: string, parameters: Record<string, unknown>) {
    const r = await page.request.post(`/__test_api/${session}`, {
      data: { operation, parameters, role: "admin" },
    });
    expect(r.ok()).toBe(true);
    return r.json();
  }
  const plant = await api("create", {
    table: "plants",
    data: {
      name: "Beetplan Erbse",
      family: "Fabaceae",
      spacing_cm: 20,
      row_spacing_cm: 30,
    },
  });
  const bed = await api("create", {
    table: "locations",
    data: { name: "Freies Testbeet" },
  });
  await page
    .getByRole("button", { name: "Aktualisieren", exact: true })
    .click();
  await navigate(page, "Beetplan");
  const plan = page.locator("garden-bed-planner");
  await plan
    .getByLabel("Beet / Standort", { exact: true })
    .selectOption(bed.id);
  await plan.getByText("Beetform & Maße", { exact: true }).click();
  await plan.getByRole("button", { name: "U-Form", exact: true }).click();
  await plan.getByLabel("Breite (cm)", { exact: true }).fill("230");
  await plan.getByLabel("Breite (cm)", { exact: true }).press("Tab");
  await plan
    .getByRole("button", { name: "Beetform speichern", exact: true })
    .click();
  await expect(plan.getByText("Gespeichert.", { exact: true })).toBeVisible();
  await plan
    .getByRole("button", { name: "Belegung hinzufügen", exact: false })
    .click();
  await plan.locator(".advanced-fields > summary").click();
  await plan.getByLabel("Pflanze", { exact: true }).selectOption(plant.id);
  await plan.getByLabel("Pflanzenanzahl", { exact: true }).fill("6");
  await plan.getByLabel("Pflanzenanzahl", { exact: true }).press("Tab");
  await plan.getByLabel("Pflanzen je Reihe", { exact: true }).fill("3");
  await plan.getByLabel("Pflanzen je Reihe", { exact: true }).press("Tab");
  for (const [label, value] of [
    ["X (cm)", "20"],
    ["Y (cm)", "20"],
    ["Belegung von", "2027-03-01"],
    ["Belegung bis", "2027-05-31"],
  ]) {
    await plan.getByLabel(label!, { exact: true }).fill(value!);
    await plan.getByLabel(label!, { exact: true }).press("Tab");
  }
  await saveBedPlacement(plan);
  await expect(plan.locator(".editor")).toHaveCount(0);
  await expect(plan.locator(".map [data-entry] circle")).toHaveCount(6);
  await page.reload();
  await navigate(page, "Beetplan");
  await plan
    .getByLabel("Beet / Standort", { exact: true })
    .selectOption(bed.id);
  await expect(plan.locator(".map [data-entry] circle")).toHaveCount(6);
  await plan
    .getByRole("button", { name: "Belegung hinzufügen", exact: false })
    .click();
  await plan.locator(".advanced-fields > summary").click();
  for (const [label, value] of [
    ["X (cm)", "20"],
    ["Y (cm)", "20"],
    ["Belegung von", "2027-06-01"],
    ["Belegung bis", "2027-09-30"],
  ]) {
    await plan.getByLabel(label!, { exact: true }).fill(value!);
    await plan.getByLabel(label!, { exact: true }).press("Tab");
  }
  await saveBedPlacement(plan);
  await expect(plan.locator(".editor")).toHaveCount(0);
  await expect(
    plan.getByText("Räumliche und zeitliche Überschneidung", { exact: true }),
  ).toHaveCount(0);
  const records = await api("list", { table: "bed_plantings" });
  expect(records).toHaveLength(2);
  expect(records[0].data.family_snapshot).toBe("Fabaceae");
  await page.screenshot({
    path: testInfo.outputPath("bed-plan.png"),
    fullPage: true,
    scale: "css",
  });
});

async function bedScenario(page: Page) {
  const session = new URL(page.url()).searchParams.get("session");
  async function api(
    operation: string,
    parameters: Record<string, unknown>,
    role = "admin",
  ) {
    const r = await page.request.post(`/__test_api/${session}`, {
      data: { operation, parameters, role },
    });
    expect(r.ok()).toBe(true);
    return r.json();
  }
  const a = await api("create", {
    table: "plants",
    data: {
      name: "Plan A",
      family: "Testfamily",
      spacing_cm: 60,
      row_spacing_cm: 70,
    },
  });
  const b = await api("create", {
    table: "plants",
    data: {
      name: "Plan B",
      family: "Testfamily",
      spacing_cm: 60,
      row_spacing_cm: 70,
    },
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
  const bed = await api("create", {
    table: "locations",
    data: { name: "Plan test bed" },
  });
  const layout = await api("create", {
    table: "bed_layouts",
    data: {
      location_id: bed.id,
      width_cm: 400,
      height_cm: 300,
      outline: [
        [0, 0],
        [400, 0],
        [400, 300],
        [0, 300],
      ],
    },
  });
  const values = {
    layout_id: layout.id,
    plant_id: a.id,
    start_date: "2027-03-01",
    end_date: "2027-08-31",
    x_cm: 50,
    y_cm: 80,
    plant_count: 1,
    columns: 1,
    spacing_cm: 60,
    row_spacing_cm: 70,
    state: "planned",
  };
  const previous = await api("create", {
    table: "bed_plantings",
    data: {
      ...values,
      start_date: "2025-03-01",
      end_date: "2025-08-31",
      state: "completed",
    },
  });
  const next = await api("create", { table: "bed_plantings", data: values });
  await api("create", {
    table: "bed_plantings",
    data: { ...values, plant_id: b.id, x_cm: 90 },
  });
  await page
    .getByRole("button", { name: "Aktualisieren", exact: true })
    .click();
  await navigate(page, "Beetplan");
  return {
    api,
    a,
    b,
    bed,
    layout,
    next,
    previous,
    plan: page.locator("garden-bed-planner"),
  };
}
test("bed plan shows stored neighbors and rotation and rejects stale editor saves", async ({
  page,
}) => {
  await open(page);
  const { api, plan, layout, next } = await bedScenario(page);
  await expect(
    plan.getByText("Ungünstige Nachbarn", { exact: true }),
  ).toBeVisible();
  await expect(
    plan
      .getByText(
        "Fruchtfolge prüfen: gleiche Pflanzenfamilie innerhalb der Anbaupause",
        { exact: true },
      )
      .first(),
  ).toBeVisible();
  await expect(plan.locator(".map line")).toHaveCount(1);
  await plan.locator(`[data-entry="${next.id}"]`).press("Enter");
  await plan
    .getByLabel("Notizen", { exact: true })
    .fill("Local unsaved choice");
  await api("update", {
    table: "bed_plantings",
    id: next.id,
    revision: next.revision,
    data: { notes: "Saved by another editor" },
  });
  await plan
    .getByRole("button", { name: "Im Beet platzieren", exact: false })
    .click();
  await page
    .getByRole("button", { name: "Aktualisieren", exact: true })
    .click();
  await submitBedPlacement(plan);
  await expect(plan.getByRole("alert")).toContainText("inzwischen geändert");
  expect(
    (await api("get", { table: "bed_plantings", id: next.id })).data.notes,
  ).toBe("Saved by another editor");
  await plan.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await plan.getByText("Beetform & Maße", { exact: true }).click();
  await plan.getByLabel("Breite (cm)", { exact: true }).fill("450");
  await plan.getByLabel("Breite (cm)", { exact: true }).press("Tab");
  await api("update", {
    table: "bed_layouts",
    id: layout.id,
    revision: layout.revision,
    data: { neighbor_distance_cm: 150 },
  });
  await page
    .getByRole("button", { name: "Aktualisieren", exact: true })
    .click();
  await plan
    .getByRole("button", { name: "Beetform speichern", exact: true })
    .click();
  await expect(plan.getByRole("alert")).toContainText("inzwischen geändert");
  expect(
    (await api("get", { table: "bed_layouts", id: layout.id })).data.width_cm,
  ).toBe(400);
});
test("bed plan free polygons and cut-outs are drawn with metric pointer input", async ({
  page,
}) => {
  await open(page);
  const session = new URL(page.url()).searchParams.get("session");
  async function create(table: string, data: Record<string, unknown>) {
    const r = await page.request.post(`/__test_api/${session}`, {
      data: { operation: "create", parameters: { table, data }, role: "admin" },
    });
    expect(r.ok()).toBe(true);
    return r.json();
  }
  await create("plants", { name: "Drawing plant" });
  await create("locations", { name: "Drawing bed" });
  await page
    .getByRole("button", { name: "Aktualisieren", exact: true })
    .click();
  await navigate(page, "Beetplan");
  const plan = page.locator("garden-bed-planner");
  await plan.getByText("Beetform & Maße", { exact: true }).click();
  async function tap(x: number, y: number) {
    await plan
      .locator(".map")
      .evaluate((el) =>
        el.scrollIntoView({ block: "center", inline: "center" }),
      );
    const position = await plan.locator(".map").evaluate(
      (el, point) => {
        const svg = el as SVGSVGElement;
        const p = svg.createSVGPoint();
        p.x = point[0]!;
        p.y = point[1]!;
        const c = p.matrixTransform(svg.getScreenCTM()!);
        return { x: c.x, y: c.y };
      },
      [x, y],
    );
    await page.mouse.click(position.x, position.y);
  }
  await plan
    .getByRole("button", { name: "Umriss zeichnen", exact: true })
    .click();
  await plan.locator(".map").scrollIntoViewIfNeeded();
  for (const [x, y] of [
    [5, 5],
    [290, 5],
    [290, 140],
    [160, 140],
    [160, 70],
    [5, 70],
  ])
    await tap(x!, y!);
  await plan
    .getByRole("button", { name: "Zeichnung übernehmen", exact: true })
    .click();
  await plan
    .getByRole("button", { name: "Beetform speichern", exact: true })
    .click();
  await expect(plan.getByText("Gespeichert.", { exact: true })).toBeVisible();
  await plan
    .getByRole("button", { name: "Aussparung zeichnen", exact: true })
    .click();
  await plan.locator(".map").scrollIntoViewIfNeeded();
  for (const [x, y] of [
    [220, 25],
    [260, 25],
    [260, 55],
    [220, 55],
  ])
    await tap(x!, y!);
  await plan
    .getByRole("button", { name: "Zeichnung übernehmen", exact: true })
    .click();
  await plan
    .getByRole("button", { name: "Beetform speichern", exact: true })
    .click();
  await expect(plan.getByText("Gespeichert.", { exact: true })).toBeVisible();
  await plan
    .getByRole("button", { name: "Belegung hinzufügen", exact: false })
    .click();
  await plan.locator(".advanced-fields > summary").click();
  await plan.getByLabel("Belegung von", { exact: true }).fill("2027-04-01");
  await plan.getByLabel("Belegung bis", { exact: true }).fill("2027-09-30");
  for (const [label, value] of [
    ["X (cm)", "240"],
    ["Y (cm)", "40"],
  ]) {
    await plan.getByLabel(label!, { exact: true }).fill(value!);
    await plan.getByLabel(label!, { exact: true }).press("Tab");
  }
  await submitBedPlacement(plan);
  await expect(plan.getByRole("alert")).toContainText("außerhalb");
  await plan.getByRole("button", { name: "Abbrechen", exact: true }).click();
});
test("read-only users inspect bed plans without changing geometry or plantings", async ({
  page,
}) => {
  await open(page, { role: "reader" });
  const { plan, next } = await bedScenario(page);
  await expect(
    plan.getByRole("button", { name: "Belegung hinzufügen", exact: false }),
  ).toHaveCount(0);
  await expect(
    plan.getByRole("button", { name: "Beetform speichern", exact: true }),
  ).toHaveCount(0);
  await plan.locator(`[data-entry="${next.id}"]`).press("Enter");
  await plan.locator(".advanced-fields > summary").click();
  await expect(plan.getByLabel("X (cm)", { exact: true })).toBeDisabled();
  await expect(
    plan.getByRole("button", { name: "Belegung speichern", exact: true }),
  ).toHaveCount(0);
});

test("drawing guidance explains apply and save and every drawing tool can be cancelled", async ({
  page,
}) => {
  await open(page);
  const session = new URL(page.url()).searchParams.get("session");
  const r = await page.request.post(`/__test_api/${session}`, {
    data: {
      operation: "create",
      parameters: {
        table: "locations",
        data: { name: "Drawing guidance bed" },
      },
      role: "admin",
    },
  });
  expect(r.ok()).toBe(true);
  await page
    .getByRole("button", { name: "Aktualisieren", exact: true })
    .click();
  await navigate(page, "Beetplan");
  const plan = page.locator("garden-bed-planner");
  await plan.getByText("Beetform & Maße", { exact: true }).click();
  const guide = plan.getByRole("region", {
    name: "Zeichenmodus aktiv",
    exact: true,
  });
  for (const name of [
    "Freihand zeichnen",
    "Aussparung zeichnen",
    "Umriss zeichnen",
  ]) {
    await plan.getByRole("button", { name, exact: true }).click();
    await expect(guide).toBeVisible();
    await expect(guide).toContainText(
      "Danach auf „Zeichnung übernehmen“ klicken",
    );
    await expect(guide).toContainText("Beetform speichern");
    await expect(
      guide.getByRole("button", { name: "Zeichnung übernehmen", exact: true }),
    ).toBeDisabled();
    await expect(plan.locator(".map [data-vertex]")).toHaveCount(0);
    await guide
      .getByRole("button", { name: "Zeichnen abbrechen", exact: true })
      .click();
    await expect(guide).toHaveCount(0);
    await expect(plan.locator(".map [data-vertex]")).toHaveCount(4);
  }
  await plan
    .getByRole("button", { name: "Freihand zeichnen", exact: true })
    .click();
  await plan
    .locator(".map")
    .evaluate((el) => el.scrollIntoView({ block: "center", inline: "center" }));
  const points = await plan.locator(".map").evaluate((el) => {
    const svg = el as SVGSVGElement;
    return [
      [30, 30],
      [240, 30],
      [240, 120],
      [30, 120],
    ].map(([x, y]) => {
      const p = svg.createSVGPoint();
      p.x = x!;
      p.y = y!;
      const c = p.matrixTransform(svg.getScreenCTM()!);
      return { x: c.x, y: c.y };
    });
  });
  await page.mouse.move(points[0]!.x, points[0]!.y);
  await page.mouse.down();
  for (const p of points.slice(1))
    await page.mouse.move(p.x, p.y, { steps: 8 });
  await page.mouse.up();
  await expect(
    guide.getByRole("button", { name: "Zeichnung übernehmen", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await expect(plan.locator(".map [data-vertex]")).toHaveCount(4);
  await plan
    .getByRole("button", { name: "Aussparung zeichnen", exact: true })
    .click();
  await expect(guide).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await expect(plan.locator(".map [data-vertex]")).toHaveCount(4);
  await plan
    .getByRole("button", { name: "Umriss zeichnen", exact: true })
    .click();
  await plan
    .getByRole("button", { name: "Umriss zeichnen", exact: true })
    .click();
  await expect(guide).toHaveCount(0);
});

test("bed workflow keeps canvas size, derives plant dates and shows live good and bad neighbors", async ({
  page,
}, testInfo) => {
  await open(page);
  const { api, plan, a, b, layout } = await bedScenario(page);
  const c = await api("create", {
    table: "plants",
    data: {
      name: "Plan C",
      family: "Other",
      spacing_cm: 30,
      row_spacing_cm: 40,
    },
  });
  const current = await api("get", { table: "plants", id: a.id });
  await api("set_neighbors", {
    plant_id: a.id,
    revision: current.revision,
    neighbors: {
      neighbor_good_ids: [c.id],
      neighbor_bad_ids: [b.id],
      neighbor_good_names: [],
      neighbor_bad_names: [],
    },
  });
  await api("create", {
    table: "bed_plantings",
    data: {
      layout_id: layout.id,
      plant_id: c.id,
      start_date: "2027-03-01",
      end_date: "2027-09-30",
      x_cm: 250,
      y_cm: 80,
      plant_count: 1,
      columns: 1,
      spacing_cm: 30,
      row_spacing_cm: 40,
      state: "planned",
    },
  });
  for (const data of [
    {
      activity: "direct",
      start_month: 3,
      start_day: 1,
      end_month: 4,
      end_day: 30,
    },
    {
      activity: "harvest",
      start_month: 7,
      start_day: 1,
      end_month: 9,
      end_day: 30,
    },
  ])
    await api("create", {
      table: "growing_windows",
      data: { plant_id: a.id, environment: "outdoors", ...data },
    });
  await page
    .getByRole("button", { name: "Aktualisieren", exact: true })
    .click();
  // Clicking refresh starts an async load. Wait for the newly created periods
  // before opening a dialog whose initial dates derive from that data.
  await expect
    .poll(() =>
      plan.evaluate((el, plantId) => {
        const planner = el as HTMLElement & {
          tables: { growing_windows: { data: { plant_id?: string } }[] };
        };
        return planner.tables.growing_windows.filter(
          (w) => w.data.plant_id === plantId,
        ).length;
      }, a.id),
    )
    .toBe(2);
  const before = await plan.locator(".map").boundingBox();
  expect(before).toBeTruthy();
  await plan
    .getByRole("button", { name: "Belegung hinzufügen", exact: false })
    .click();
  const dialog = plan.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Pflanze", { exact: true }).selectOption(a.id);
  await expect(dialog.getByLabel("Belegung von", { exact: true })).toHaveValue(
    "2027-03-01",
  );
  await expect(dialog.getByLabel("Belegung bis", { exact: true })).toHaveValue(
    "2027-09-30",
  );
  const during = await plan.locator(".map").boundingBox();
  expect(Math.abs(during!.width - before!.width)).toBeLessThan(1);
  expect(Math.abs(during!.height - before!.height)).toBeLessThan(1);
  await dialog.getByLabel("Belegung bis", { exact: true }).fill("2027-10-31");
  await dialog.getByLabel("Belegung bis", { exact: true }).press("Tab");
  await dialog.getByLabel("Pflanze", { exact: true }).selectOption(c.id);
  await expect(dialog.getByLabel("Belegung bis", { exact: true })).toHaveValue(
    "2027-10-31",
  );
  await dialog.getByLabel("Pflanze", { exact: true }).selectOption(a.id);
  await expect(dialog.getByLabel("Belegung bis", { exact: true })).toHaveValue(
    "2027-10-31",
  );
  await dialog
    .getByRole("button", { name: "Zeitraum übernehmen", exact: true })
    .click();
  await expect(dialog.getByLabel("Belegung bis", { exact: true })).toHaveValue(
    "2027-09-30",
  );
  await dialog
    .getByText("Pflanzenkarte & Jahresübersicht", { exact: true })
    .click();
  await expect(
    dialog.locator(".plant-reference .mini-year .active"),
  ).not.toHaveCount(0);
  await expect(dialog.locator(".plant-reference")).toContainText("Direktsaat");
  await dialog.getByLabel("Notizen", { exact: true }).fill("UX placement test");
  await page.screenshot({
    path: testInfo.outputPath("bed-plant-dialog.png"),
    scale: "css",
  });
  await dialog
    .getByRole("button", { name: "Im Beet platzieren", exact: false })
    .click();
  await expect(dialog).not.toBeVisible();
  const after = await plan.locator(".map").boundingBox();
  expect(Math.abs(after!.width - before!.width)).toBeLessThan(1);
  expect(Math.abs(after!.height - before!.height)).toBeLessThan(1);
  async function tap(x: number, y: number) {
    await plan
      .locator(".map")
      .evaluate((el) =>
        el.scrollIntoView({ block: "center", inline: "center" }),
      );
    const pos = await plan.locator(".map").evaluate(
      (el, point) => {
        const svg = el as SVGSVGElement;
        const p = svg.createSVGPoint();
        p.x = point[0]!;
        p.y = point[1]!;
        const c = p.matrixTransform(svg.getScreenCTM()!);
        const inverse = svg.getScreenCTM()!.inverse();
        return {
          x: c.x,
          y: c.y,
          resolution: Math.ceil(
            Math.max(
              Math.hypot(inverse.a, inverse.b),
              Math.hypot(inverse.c, inverse.d),
            ),
          ),
        };
      },
      [x, y],
    );
    await page.mouse.click(pos.x, pos.y);
    return pos.resolution;
  }
  const feedback = plan.locator(".placement-controls .neighbor-feedback");
  await tap(55, 80);
  await expect(feedback).toContainText("Ungünstige Nachbarn");
  await expect(feedback).toContainText("Plan B");
  await expect(plan.locator('[data-entry="draft"]')).toHaveAttribute(
    "data-neighbor-status",
    "bad",
  );
  const placementResolution = await tap(280, 80);
  await expect(feedback).toContainText("Gute Nachbarn");
  await expect(feedback).toContainText("Plan C");
  await expect(feedback).not.toContainText("Ungünstige Nachbarn");
  await expect(plan.locator('[data-entry="draft"]')).toHaveAttribute(
    "data-neighbor-status",
    "good",
  );
  await expect(plan.locator(".placement-controls .primary")).toBeInViewport();
  await page.screenshot({
    path: testInfo.outputPath("bed-live-neighbors.png"),
    scale: "css",
  });
  await plan
    .getByRole("button", { name: "Belegung speichern", exact: true })
    .click();
  await expect(plan.locator(".placement-controls")).toHaveCount(0);
  const records = await api("list", { table: "bed_plantings" });
  expect(
    records.find(
      (e: { data: { notes?: string } }) => e.data.notes === "UX placement test",
    ).data,
  ).toMatchObject({
    start_date: "2027-03-01",
    end_date: "2027-09-30",
  });
  const saved = records.find(
    (e: { data: { notes?: string } }) => e.data.notes === "UX placement test",
  );
  // Pointer coordinates are quantized to CSS pixels. Derive the maximum
  // centimeter error from the actual SVG transform on each browser/device.
  expect(Math.abs(saved.data.x_cm - 280)).toBeLessThanOrEqual(
    placementResolution,
  );
  expect(Math.abs(saved.data.y_cm - 80)).toBeLessThanOrEqual(
    placementResolution,
  );
  await plan.locator(".canvas").screenshot({
    path: testInfo.outputPath("bed-workflow.png"),
    scale: "css",
  });
});

test("all bundled languages switch offline, persist and localize the bed planner", async ({
  page,
}) => {
  const externalRequests: string[] = [];
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost")
      await route.continue();
    else {
      externalRequests.push(url.origin);
      await route.abort();
    }
  });
  await open(page);
  await navigate(page, "Einstellungen");
  const panel = page.locator("garden-planner-panel");
  const selector = page
    .locator("select")
    .filter({ has: page.locator('option[value="ga"]') })
    .last();
  for (const lang of languages) {
    await selector.selectOption(lang);
    await expect(panel).toHaveAttribute("lang", lang);
    await expect(
      page.getByRole("heading", {
        name: catalogs[lang].ui.settings,
        exact: true,
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(() =>
        localStorage.getItem("garden-planner-language"),
      ),
    ).toBe(lang);
  }
  await selector.selectOption("fr");
  await page.reload();
  await expect(panel).toHaveAttribute("lang", "fr");
  await navigate(page, catalogs.fr.ui.bedplan!);
  await expect(
    page.getByRole("heading", { name: catalogs.fr.ui.bedplan, exact: true }),
  ).toBeVisible();
  expect(externalRequests).toEqual([]);
  await page.screenshot({
    path: test.info().outputPath("languages-french.png"),
    scale: "css",
  });
});

test("navigation labels stay aligned for every language at desktop and phone widths", async ({
  page,
}, testInfo) => {
  await open(page);
  await navigate(page, "Einstellungen");
  const selector = page
    .locator("select")
    .filter({ has: page.locator('option[value="ga"]') })
    .last();
  const nav = page.getByRole("navigation", {
    name: "Garden Planner",
    exact: true,
  });
  const original = page.viewportSize()!;
  const widths =
    original.width > 760 ? [original.width, 1000] : [original.width];
  for (const width of widths) {
    await page.setViewportSize({ width, height: original.height });
    let brandWidth: number | undefined;
    for (const lang of languages) {
      await selector.selectOption(lang);
      await expect(page.locator("garden-planner-panel")).toHaveAttribute(
        "lang",
        lang,
      );
      await expect(nav.locator(".nav-label")).toHaveCount(
        await nav.getByRole("button").count(),
      );
      const positions = await nav.getByRole("button").evaluateAll((buttons) =>
        buttons.map((button) => {
          const label = button.querySelector(".nav-label")!;
          const icon = button.querySelector("svg")!;
          const range = document.createRange();
          range.selectNodeContents(label);
          const lines = Array.from(range.getClientRects());
          return {
            textAlign: getComputedStyle(label).textAlign,
            left: label.getBoundingClientRect().left,
            firstLine: lines[0]!.left,
            lines: lines.length,
            right: label.getBoundingClientRect().right,
            buttonRight: button.getBoundingClientRect().right,
            iconLeft: icon.getBoundingClientRect().left,
          };
        }),
      );
      for (const position of positions) {
        expect(["start", "left"]).toContain(position.textAlign);
        expect(Math.abs(position.firstLine - position.left)).toBeLessThan(1);
        expect(position.right).toBeLessThanOrEqual(position.buttonRight);
        if (width > 760) {
          expect(Math.abs(position.left - positions[0]!.left)).toBeLessThan(1);
          expect(
            Math.abs(position.iconLeft - positions[0]!.iconLeft),
          ).toBeLessThan(1);
        } else expect(position.lines).toBe(1);
      }
      const iconWidth = await page
        .locator(".brand-icon")
        .evaluate((el) => el.getBoundingClientRect().width);
      if (brandWidth === undefined) brandWidth = iconWidth;
      expect(iconWidth).toBe(brandWidth);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }
  await selector.selectOption("hu");
  await nav.screenshot({
    path: testInfo.outputPath("navigation-hungarian.png"),
    scale: "css",
  });
});

test("pruning windows accept three example photos, reopen lazily, remove and hide for other activities", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await page.locator("garden-planner-panel").evaluate((element) => {
    const panel = element as HTMLElement & {
      tables: { plants: { id: string }[] };
      startEditor: (table: string, record: undefined, seed: object) => void;
    };
    panel.startEditor("growing_windows", undefined, {
      plant_id: panel.tables.plants[0]!.id,
      activity: "prune",
      environment: "outdoors",
      start_month: 1,
      start_day: 15,
      end_month: 2,
      end_day: 28,
    });
  });
  const editor = page.locator("#editor-dialog");
  await expect(
    editor.getByRole("heading", { name: /Rückschnitt-Beispielbilder/ }),
  ).toBeVisible();
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#478b35";
    ctx.fillRect(0, 0, 32, 32);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  const files = Array.from({ length: 3 }, (_, i) => ({
    name: `prune-${i}.png`,
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  }));
  const upload = editor.getByLabel("Bild hochladen", { exact: true });
  await upload.setInputFiles([...files, files[0]!]);
  await expect(editor.getByRole("alert")).toContainText("bis zu 3 Bilder");
  await upload.setInputFiles(files);
  await expect(editor.locator(".pruning-gallery img")).toHaveCount(3);
  await expect(upload).toBeDisabled();
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await page.locator("garden-planner-panel").evaluate((element) => {
    const panel = element as HTMLElement & {
      tables: { growing_windows: { id: string; data: { activity: string } }[] };
      selected: object;
    };
    panel.selected = {
      kind: "window",
      id: panel.tables.growing_windows.find((w) => w.data.activity === "prune")!
        .id,
    };
  });
  await expect(
    page.locator("#detail-dialog garden-journal-photo img"),
  ).toHaveCount(3);
  await page.locator("#detail-dialog garden-journal-photo img").first().click();
  const viewer = page.getByRole("dialog", {
    name: "Bild in Bildschirmgröße",
    exact: true,
  });
  await expect(viewer).toBeVisible();
  await viewer.locator("img").click();
  await expect(viewer).not.toBeVisible();
  await expect(page.locator("#detail-dialog")).toBeVisible();

  await page
    .locator("#detail-dialog")
    .getByRole("button", { name: "Schließen", exact: true })
    .click();
  await page.reload();
  await expect(page.getByText("Dein Garten wird geladen …")).toHaveCount(0);
  await page.locator("garden-planner-panel").evaluate((element) => {
    const panel = element as HTMLElement & {
      tables: {
        growing_windows: {
          data: { activity: string };
          pruning_image_count?: number;
        }[];
      };
      startEditor: (table: string, record: object) => void;
    };
    const record = panel.tables.growing_windows.find(
      (w) => w.data.activity === "prune" && w.pruning_image_count === 3,
    )!;
    if (!record) throw new Error("Missing pruning image count");
    panel.startEditor("growing_windows", record);
  });
  await expect(editor.locator(".pruning-gallery img")).toHaveCount(3);
  await editor
    .getByRole("button", { name: "Bild entfernen 2", exact: true })
    .click();
  await expect(editor.locator(".pruning-gallery img")).toHaveCount(2);
  await editor.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await page.locator("garden-planner-panel").evaluate((element) => {
    const panel = element as HTMLElement & {
      tables: { plants: { id: string }[] };
      startEditor: (table: string, record: undefined, seed: object) => void;
    };
    panel.startEditor("growing_windows", undefined, {
      plant_id: panel.tables.plants[0]!.id,
      activity: "care",
    });
  });
  await expect(editor.locator(".pruning-editor")).toHaveCount(0);
});

test("overview activity notes expand below the date at full row width", async ({
  page,
}, testInfo) => {
  await open(page, { host: "1", role: "reader" });
  const session = new URL(page.url()).searchParams.get("session");
  async function api(operation: string, parameters: Record<string, unknown>) {
    const response = await page.request.post(`/__test_api/${session}`, {
      data: { operation, parameters, role: "admin", host: true },
    });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  const plant = await api("create", {
    table: "plants",
    data: { name: "Notiz-Testpflanze" },
  });
  const note =
    "Erste Zeile\nZweite Zeile <img src=x onerror=alert(1)> " +
    "LangerNotiztext".repeat(30);
  await api("create", {
    table: "growing_windows",
    data: {
      plant_id: plant.id,
      activity: "prune",
      environment: "outdoors",
      start_month: 1,
      start_day: 1,
      end_month: 12,
      end_day: 31,
      notes: note,
    },
  });
  await page.reload();
  const row = page
    .locator(".overview-window")
    .filter({ hasText: "Notiz-Testpflanze" });
  const details = row.locator("details.window-notes");
  await expect(details).toBeVisible();
  await expect(details.locator("p")).not.toBeVisible();
  await details
    .locator("summary")
    .evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
  if (testInfo.project.name.startsWith("mobile-"))
    await details.locator("summary").tap();
  else await details.locator("summary").click();
  await expect(details.locator("p")).toHaveText(note);
  await expect(details.locator("img")).toHaveCount(0);
  const parent = (await row.boundingBox())!,
    box = (await details.boundingBox())!,
    date = (await row.locator("small").boundingBox())!;
  expect(box.width).toBeGreaterThan(parent.width - 8);
  expect(box.y).toBeGreaterThan(date.y + date.height);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  // The note also stays within its own full-width grid row.
  expect(box.x + box.width).toBeLessThanOrEqual(
    (await page.viewportSize())!.width + 1,
  );
  expect(await details.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await details
    .locator("summary")
    .evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
  if (testInfo.project.name.startsWith("mobile-"))
    await details.locator("summary").tap();
  else await details.locator("summary").click();
  await expect(details.locator("p")).not.toBeVisible();
});

test("upcoming garden work notes expand across the whole entry below the period", async ({
  page,
}, testInfo) => {
  await open(page, { host: "1", role: "admin" });
  const session = new URL(page.url()).searchParams.get("session");
  const note =
    "Erste Zeile\nZweite Zeile <img src=x onerror=alert(1)> " +
    "LangeAufgabennotiz".repeat(25);
  for (const [title, notes] of [
    ["Notizgartenarbeit: Pflege", note],
    ["OhneNotiz", ""],
  ]) {
    const response = await page.request.post(`/__test_api/${session}`, {
      data: {
        operation: "create",
        role: "admin",
        host: true,
        parameters: {
          table: "tasks",
          data: { title, notes, date: "2026-11-06", activity: "care" },
        },
      },
    });
    expect(response.ok()).toBe(true);
  }
  await page.reload();
  const row = page.locator(".overview-task").filter({
    has: page.getByRole("heading", {
      name: "Notizgartenarbeit",
      exact: true,
    }),
  });
  const details = row.locator("details.task-notes");
  await expect(details).toBeVisible();
  await expect(details.locator("p")).not.toBeVisible();
  await expect(
    page
      .locator(".overview-task")
      .filter({
        has: page.getByRole("heading", { name: "OhneNotiz", exact: true }),
      })
      .locator("details.task-notes"),
  ).toHaveCount(0);
  const toggle = async () => {
    const summary = details.locator("summary");
    await summary.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    if (testInfo.project.name.startsWith("mobile-")) await summary.tap();
    else await summary.click();
  };
  await toggle();
  await expect(details.locator("p")).toHaveText(note);
  await expect(details.locator("img")).toHaveCount(0);
  const box = (await details.boundingBox())!,
    parent = (await row.boundingBox())!,
    date = (await row.locator(".item-content small").boundingBox())!;
  const content = (await row.locator(".item-content small").boundingBox())!;
  const actions = (await row.locator(".task-actions").boundingBox())!;
  expect(content.width).toBeGreaterThan(parent.width - 4);
  const heading = (await row.locator("h3").boundingBox())!,
    tile = (await row.locator(".date-tile").boundingBox())!;
  expect(heading.x).toBeGreaterThanOrEqual(tile.x + tile.width);
  expect(heading.y).toBeLessThan(tile.y + tile.height);
  await expect(row.locator("h3")).toHaveText("Notizgartenarbeit");
  await expect(row.locator(".item-content small")).toContainText("Pflege");

  expect(actions.y).toBeGreaterThanOrEqual(box.y + box.height);
  await expect(
    row.locator(".task-actions").getByRole("button", {
      name: "Verschieben: Notizgartenarbeit: Pflege",
      exact: true,
    }),
  ).toBeVisible();
  await row
    .locator(".task-actions")
    .getByRole("button", { name: "Als erledigt markieren", exact: true })
    .click();
  await expect(page.locator("#complete-task-dialog")).toBeVisible();
  await page
    .locator("#complete-task-dialog")
    .getByRole("button", { name: "Abbrechen", exact: true })
    .click();
  await expect(row).toBeVisible();
  expect(box.width).toBeGreaterThan(parent.width - 4);
  expect(box.y).toBeGreaterThan(date.y + date.height);
  expect(box.x + box.width).toBeLessThanOrEqual(
    (await page.viewportSize())!.width + 1,
  );
  expect(await details.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await toggle();
  await expect(details.locator("p")).not.toBeVisible();
});

test("a reconnect preserves the open section and unsaved plant editor", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Meine Pflanzen");
  await page
    .getByRole("button", { name: "Pflanze anlegen", exact: true })
    .click();
  const draft = page
    .locator("#editor-dialog")
    .getByLabel("Name *", { exact: true });
  await draft.fill("Ungespeicherter Entwurf");
  const panel = page.locator("garden-planner-panel");
  await panel.evaluate((element) => {
    const node = element as HTMLElement & { hass: Hass };
    node.hass = {
      ...node.hass,
      connected: false,
      connection: { ...node.hass.connection },
    };
  });
  await expect(draft).toHaveValue("Ungespeicherter Entwurf");
  await panel.evaluate((element) => {
    const node = element as HTMLElement & { hass: Hass };
    node.hass = { ...node.hass, connected: true };
  });
  await expect(draft).toHaveValue("Ungespeicherter Entwurf");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Meine Pflanzen", exact: true }),
  ).toBeVisible();
  await expect(draft).toHaveValue("Ungespeicherter Entwurf");
});

test("initial snapshot recovers when the integration is temporarily unavailable", async ({
  page,
}) => {
  let unavailable = true;
  await page.route("**/__test_api/**", async (route) => {
    if (
      unavailable &&
      route.request().postDataJSON().operation === "snapshot"
    ) {
      unavailable = false;
      await route.fulfill({ status: 503, json: { code: "not_loaded" } });
    } else await route.continue();
  });
  await open(page, { demo: "1" });
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(unavailable).toBe(false);
});

test("upcoming pruning shows a passive plant photo and opens its sketch fullscreen", async ({
  page,
}) => {
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=";
  await open(page, { demo: "1" });
  await page.locator("garden-planner-panel").evaluate((element, image) => {
    const panel = element as HTMLElement & {
      tables: Record<string, unknown[]>;
      api: {
        thumbnail: () => Promise<string>;
        originalImage: () => Promise<string>;
      };
    };
    const webp = document.createElement("canvas").toDataURL("image/webp");
    panel.api.thumbnail = async () =>
      webp.startsWith("data:image/webp")
        ? webp
        : "data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAAAfQ//73v/+BiOh/AAA=";
    panel.api.originalImage = async () => image;
    panel.tables = {
      ...panel.tables,
      plants: [{ id: "kiwi", data: { name: "Kiwi" }, image_present: true }],
      tasks: [
        {
          id: "kiwi-task",
          data: {
            title: "Kiwi: Rückschnitt",
            date: "2026-11-06",
            activity: "prune",
            plant_id: "kiwi",
            source_window_id: "kiwi-prune",
          },
        },
      ],
      growing_windows: [
        {
          id: "kiwi-prune",
          data: { plant_id: "kiwi", activity: "prune" },
          pruning_image_count: 1,
        },
      ],
    };
  }, png);
  const task = page.locator("#task-kiwi-task");
  await task.scrollIntoViewIfNeeded();
  const photo = task.locator(".task-photo img");
  await expect(photo).toBeVisible();
  expect(await photo.getAttribute("tabindex")).toBeNull();
  const tileBox = (await task.locator(".date-tile").boundingBox())!;
  const photoBox = (await photo.boundingBox())!;
  expect(photoBox.width).toBe(tileBox.width);
  expect(photoBox.height).toBe(tileBox.height);
  await photo.click();
  const viewer = page.getByRole("dialog", { name: "Bild in Bildschirmgröße" });
  await expect(viewer).not.toBeVisible();
  await task.locator("summary").click();
  await task.locator(".pruning-gallery img").click();
  await expect(viewer.locator("img")).toHaveAttribute("src", png);
  await viewer.locator("img").click();
  await expect(viewer).not.toBeVisible();
  await expect(task.locator("details")).toHaveAttribute("open", "");
});

test("the sidebar restores a plant detail after Home Assistant rebuilds the panel", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Meine Pflanzen");
  await page
    .getByRole("button", { name: "Blattkultur · Beispiel", exact: true })
    .click();
  const detail = page.getByRole("dialog", {
    name: "Blattkultur · Beispiel",
    exact: true,
  });
  await expect(detail).toBeVisible();
  await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement & { hass: Hass }>(
      "garden-planner-panel",
    )!;
    // Simulate Home Assistant replacing its panel and normalizing the URL.
    history.replaceState(null, "", "/garden-planner/" + location.search);
    const replacement = document.createElement(
      "garden-planner-panel",
    ) as typeof panel;
    replacement.hass = panel.hass;
    panel.replaceWith(replacement);
  });
  await expect(detail).toBeVisible();
  await expect(
    page
      .getByRole("navigation")
      .getByRole("button", { name: "Meine Pflanzen", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await detail.getByRole("button", { name: "Schließen", exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Meine Pflanzen", exact: true }),
  ).toBeVisible();
  await expect(detail).not.toBeVisible();
});

test("the manual new-plant form restores its draft after reload and clears it on save or cancel", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Meine Pflanzen");
  const create = page.getByRole("button", {
    name: "Pflanze anlegen",
    exact: true,
  });
  const form = page.locator("#editor-dialog");
  const name = form.getByLabel("Name *", { exact: true });
  const notes = form.getByLabel("Notizen", { exact: true });
  await create.click();
  await name.fill("Entwurf nach Neuladen");
  await notes.fill("Diese Notizen bleiben erhalten.");
  await page.reload();
  await expect(name).toHaveValue("Entwurf nach Neuladen");
  await expect(notes).toHaveValue("Diese Notizen bleiben erhalten.");
  await form.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(form).not.toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Entwurf nach Neuladen", exact: true }),
  ).toBeVisible();
  await expect(form).not.toBeVisible();
  await create.click();
  await name.fill("Verworfener Entwurf");
  await form.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await page.reload();
  await expect(create).toBeEnabled();
  await expect(form).not.toBeVisible();
});

test("plant conditions preserve paragraphs and full information adds no indentation", async ({
  page,
}) => {
  await open(page);
  const fields = {
    site: "Standort eins\n\nStandort zwei",
    light: "Licht eins\n\nLicht zwei",
    water: "Wasser eins\n\nWasser zwei",
    frost: "Frost eins\n\nFrost zwei",
  };
  const session = new URL(page.url()).searchParams.get("session");
  const result = await page.request.post(`/__test_api/${session}`, {
    data: {
      operation: "create",
      role: "admin",
      parameters: { table: "plants", data: { name: "Absatztest", ...fields } },
    },
  });
  expect(result.ok()).toBe(true);
  await page.reload();
  await navigate(page, "Meine Pflanzen");
  await page.getByRole("button", { name: "Absatztest", exact: true }).click();
  const dialog = page.locator("#detail-dialog");
  const complete = dialog.locator(".plant-full-information");
  await complete.locator("summary").click();
  for (const value of Object.values(fields)) {
    for (const field of [
      dialog.locator(".profile-conditions dd"),
      complete.locator("dd"),
    ]) {
      const match = field.filter({ hasText: value.split("\n")[0] });
      await expect(match).toHaveCSS("white-space", "pre-wrap");
      expect(await match.textContent()).toBe(value);
      const positions = await match.evaluate((element) => {
        const label = element.previousElementSibling!.getBoundingClientRect();
        const body = element.getBoundingClientRect();
        return {
          below: body.top >= label.bottom,
          indented: body.left > label.left,
        };
      });
      expect(positions).toEqual({ below: true, indented: true });
    }
  }
});

test("font scaling applies from 50% to 200% and survives a reload", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Einstellungen");
  const size = page.getByLabel("Schriftgröße", { exact: true });
  const panel = page.locator("garden-planner-panel");
  await expect(size).toHaveAttribute("min", "50");
  await expect(size).toHaveAttribute("max", "200");
  await expect(size).toHaveAttribute("step", "5");
  await expect(size).toHaveValue("100");
  const sidebar = panel.locator("aside");
  const defaultWidth = (await sidebar.boundingBox())!.width;
  await expect(
    page.getByRole("button", { name: "JSON exportieren", exact: true }),
  ).not.toBeVisible();
  await expect(panel).toHaveCSS("font-size", "15px");
  await size.evaluate((element) => {
    (element as HTMLInputElement).value = "115";
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(size).toHaveAttribute("aria-valuetext", "115 %");
  await expect(panel).toHaveCSS("font-size", "15px");
  await size.dispatchEvent("change");
  await expect(panel).toHaveCSS("font-size", "17.25px");
  await size.press("Home");
  await expect(panel).toHaveCSS("font-size", "7.5px");
  await size.press("End");
  await page.reload();
  await expect(size).toHaveValue("200");
  await expect(panel).toHaveCSS("font-size", "30px");
  if ((page.viewportSize()?.width ?? 0) > 760) {
    expect((await sidebar.boundingBox())!.width).toBeGreaterThan(defaultWidth);
    const calendar = sidebar
      .getByRole("button", { name: "Gartenkalender", exact: true })
      .locator(".nav-label");
    expect(
      await calendar.evaluate(
        (label) =>
          label.clientHeight <=
          parseFloat(getComputedStyle(label).lineHeight) + 1,
      ),
    ).toBe(true);
  }
  await page
    .locator(".settings-menu")
    .getByRole("button", { name: "Datensicherung & Import", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "JSON exportieren", exact: true }),
  ).toBeVisible();
  await expect(size).not.toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "JSON exportieren", exact: true }),
  ).toBeVisible();

  await navigate(page, "Meine Pflanzen");
  await page
    .getByRole("button", { name: "Blattkultur · Beispiel", exact: true })
    .click();
  const detail = page.getByRole("dialog", {
    name: "Blattkultur · Beispiel",
    exact: true,
  });
  await expect(detail).toBeVisible();
  const overflow = await detail.evaluate((element) => {
    const right = element.getBoundingClientRect().right;
    return {
      width: element.scrollWidth - element.clientWidth,
      elements: [...element.querySelectorAll("*")]
        .filter(
          (child) =>
            child.getBoundingClientRect().right > right + 1 &&
            !child.closest(".profile-year-scroll"),
        )
        .map((child) => `${child.tagName}.${child.getAttribute("class") ?? ""}`)
        .slice(0, 15),
    };
  });
  expect(overflow.width, JSON.stringify(overflow.elements)).toBeLessThanOrEqual(
    1,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("plant, monthly calendar, culture and location card grids scale with text", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  await navigate(page, "Einstellungen");
  await page.getByLabel("Schriftgröße", { exact: true }).press("End");
  for (const [section, selector, minimum] of [
    ["Meine Pflanzen", ".grid", 480],
    ["Gartenkalender", ".month-list", 500],
    ["Aktuelle Kulturen", ".grid", 480],
    ["Beete & Standorte", ".grid", 480],
  ] as const) {
    await navigate(page, section);
    const grid = page.locator(selector);
    await expect(grid).toBeVisible();
    const layout = await grid.evaluate((element) => ({
      width: element.clientWidth,
      tracks: getComputedStyle(element)
        .gridTemplateColumns.split(" ")
        .map(parseFloat),
    }));
    expect(layout.tracks[0]).toBeGreaterThanOrEqual(
      Math.min(layout.width, minimum) - 1,
    );
    expect(layout.tracks.every((width) => width <= layout.width + 1)).toBe(
      true,
    );
    if (layout.width < minimum) expect(layout.tracks).toHaveLength(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

test("activity, variety, sowing, seed and task forms survive reload from their normal entry points", async ({
  page,
}) => {
  await open(page, { demo: "1" });
  const plant = "Blattkultur · Beispiel";
  const editor = page.locator("#editor-dialog");
  const detail = page.getByRole("dialog", { name: plant, exact: true });
  const checkDraft = async (title: string, button: Locator) => {
    await button.click();
    await expect(editor).toBeVisible();
    const notes = editor.getByLabel("Notizen", { exact: true });
    await notes.fill(title);
    await page.reload();
    await expect(editor).toBeVisible();
    await expect(notes).toHaveValue(title);
    await editor
      .getByRole("button", { name: "Abbrechen", exact: true })
      .click();
    await expect(editor).not.toBeVisible();
  };
  await navigate(page, "Meine Pflanzen");
  await page.getByRole("button", { name: plant, exact: true }).click();
  for (const title of [
    "Tätigkeitszeitraum hinzufügen",
    "Sorte hinzufügen",
    "Aussaat erfassen",
  ]) {
    await checkDraft(
      title,
      detail.getByRole("button", { name: title, exact: true }),
    );
    await expect(detail).toBeVisible();
  }
  await detail.getByRole("button", { name: "Schließen", exact: true }).click();
  await navigate(page, "Aussaat-Historie");
  await checkDraft(
    "Aussaat aus der Historie",
    page.getByRole("button", { name: "Aussaat erfassen", exact: true }),
  );
  await navigate(page, "Saatgut & Einkauf");
  await page
    .getByRole("button", { name: `Bestände öffnen: ${plant}`, exact: true })
    .click();
  await checkDraft(
    "Saatgutlos",
    page.getByRole("button", { name: "Saatgutlos hinzufügen", exact: true }),
  );
  await navigate(page, "Übersicht");
  await checkDraft(
    "Gartenarbeit",
    page.getByRole("button", { name: "Aufgabe anlegen", exact: true }),
  );
});

test("bed placement input survives reloading the planner", async ({ page }) => {
  await open(page, { demo: "1" });
  await navigate(page, "Beetplan");
  const plan = page.locator("garden-bed-planner");
  await plan
    .getByRole("button", { name: "Beetform speichern", exact: true })
    .click();
  await expect(plan.getByText("Gespeichert.", { exact: true })).toBeVisible();
  await plan.getByRole("button", { name: /Belegung hinzufügen/ }).click();
  const date = plan.getByLabel("Belegung bis", { exact: true });
  await date.fill("2027-10-31");
  await date.press("Tab");
  page.once("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expect(date).toBeVisible();
  await expect(date).toHaveValue("2027-10-31");
});

test("unsaved Home Assistant settings survive reload without submitting them", async ({
  page,
}) => {
  await open(page, { demo: "1", host: "1" });
  await navigate(page, "Einstellungen");
  await page
    .locator(".settings-menu")
    .getByRole("button", { name: "Home-Assistant-Einstellungen", exact: true })
    .click();
  const enabled = page.getByLabel("Erinnerungen ausdrücklich aktivieren", {
    exact: true,
  });
  await expect(enabled).not.toBeChecked();
  const saves: string[] = [];
  page.on("request", (request) => {
    if (
      request.url().includes("/__test_api/") &&
      request.postDataJSON()?.operation === "set_settings"
    )
      saves.push(request.url());
  });
  await enabled.check();
  await page.reload();
  await expect(enabled).toBeChecked();
  expect(saves).toHaveLength(0);
});
