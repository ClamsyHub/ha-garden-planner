import { expect, test } from "@playwright/test";
import type { Hass } from "../src/types";

test("dashboard card uses the host session and keeps navigation inside the view", async ({
  page,
}) => {
  await page.goto("/?role=reader");
  await expect(page.getByRole("heading", { name: "Übersicht" })).toBeVisible();

  // Home Assistant loads the same bundle via a versioned panel URL and a resource URL.
  await page.evaluate(async () => {
    const resource = performance
      .getEntriesByType("resource")
      .find(({ name }) =>
        new URL(name).pathname.endsWith("/garden-planner.js"),
      );
    if (!resource) throw new Error("Missing Garden Planner bundle");
    const resourceUrl = new URL(resource.name);
    resourceUrl.searchParams.set("dashboard-card", "1");
    await import(resourceUrl.href);
  });

  await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement & { hass: Hass }>(
      "garden-planner-panel",
    )!;
    const card = document.createElement(
      "garden-planner-card",
    ) as HTMLElement & {
      hass: Hass;
      setConfig(config: { type: string }): void;
    };
    card.setConfig({ type: "custom:garden-planner-card" });
    card.hass = panel.hass;
    panel.replaceWith(card);
  });

  const card = page.locator("garden-planner-card");
  await expect(card.getByRole("heading", { name: "Übersicht" })).toBeVisible();
  await expect(card.locator(".ha-navigation")).toHaveCount(0);
  await expect(card.locator("iframe")).toHaveCount(0);
  await card
    .getByRole("button", { name: "Meine Pflanzen", exact: true })
    .click();
  await expect(
    card.getByRole("heading", { name: "Meine Pflanzen" }),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Pflanze anlegen", exact: true }),
  ).toHaveCount(0);
  await expect(page).toHaveURL(/\?role=reader$/);

  await card.evaluate((element) => {
    const current = element as HTMLElement & {
      hass: Hass;
      setConfig(config: { type: string }): void;
    };
    const replacement = document.createElement(
      "garden-planner-card",
    ) as typeof current;
    replacement.setConfig({ type: "custom:garden-planner-card" });
    replacement.hass = current.hass;
    current.replaceWith(replacement);
  });
  await expect(
    card.getByRole("heading", { name: "Meine Pflanzen", exact: true }),
  ).toBeVisible();

  await card.evaluate((element) => {
    const current = element as HTMLElement & {
      setConfig(config: { type: string; back_path: string }): void;
    };
    current.setConfig({
      type: "custom:garden-planner-card",
      back_path: "/?role=reader",
    });
  });
  for (let visit = 0; visit < 2; visit++) {
    await page.evaluate(() => {
      history.pushState(null, "", "/?role=reader&garden_page=cultures");
      window.dispatchEvent(new CustomEvent("location-changed"));
    });
    await expect(
      card.getByRole("heading", { name: "Aktuelle Kulturen", exact: true }),
    ).toBeVisible();
    await card.getByRole("button", { name: "Zurück zur Übersicht" }).click();
    await expect(page).toHaveURL(/\?role=reader$/);
  }

  // Test configured defaults in a different dashboard view without a saved section.
  await page.evaluate(() =>
    history.replaceState(null, "", "/other-view?role=reader"),
  );
  for (const [startPage, heading] of [
    ["cultures", "Aktuelle Kulturen"],
    ["history", "Aussaat-Historie"],
    ["overview", "Übersicht"],
    ["plants", "Meine Pflanzen"],
  ]) {
    await card.evaluate((element, destination) => {
      const current = element as HTMLElement & {
        hass: Hass;
        setConfig(config: { type: string; start_page: string }): void;
      };
      const replacement = document.createElement(
        "garden-planner-card",
      ) as typeof current;
      replacement.setConfig({
        type: "custom:garden-planner-card",
        start_page: destination,
      });
      replacement.hass = current.hass;
      current.replaceWith(replacement);
    }, startPage);
    await expect(
      card.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
  }
});
