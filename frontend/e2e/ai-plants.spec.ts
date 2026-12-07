import { test, expect } from "@playwright/test";

test("AI plant identification, review, and explicit commit", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!customElements.get("garden-ai-plants"));
  await page.evaluate(() => {
    const calls: string[] = [];
    const element = document.createElement(
      "garden-ai-plants",
    ) as HTMLElement & { api: unknown; hass: unknown };
    const choices = [
      {
        name: "Test plant A",
        botanical_name: "Testus alpha",
        description: "First synthetic species",
      },
      {
        name: "Test plant B",
        botanical_name: "Testus beta",
        description: "Second synthetic species",
      },
    ];
    const profile = {
      token: "preview",
      plant: {
        name: "Test plant B",
        botanical_name: "Testus beta",
        family: "Testaceae",
        category: "herbs",
        water: "Synthetic water guidance",
      },
      windows: [
        {
          activity: "prune",
          environment: "outdoors",
          start_month: 1,
          start_day: 15,
          end_month: 2,
          end_day: 28,
          notes: "Synthetic pruning guidance",
        },
      ],
      neighbors: { good: ["Neighbor A"], bad: ["Neighbor B"] },
      warnings: "Synthetic test data",
    };
    element.api = {
      command: async (
        operation: string,
        parameters: Record<string, unknown>,
      ) => {
        calls.push(operation);
        if (operation === "ai_config")
          return {
            ai_entity: "ai_task.test",
            region_country: "DE",
            region_locality: "Test town",
          };
        if (operation === "ai_identify")
          return {
            token: "choice",
            status: parameters.query === "Unknown" ? "unknown" : "ambiguous",
            candidates: parameters.query === "Unknown" ? [] : choices,
            message:
              parameters.query === "Unknown"
                ? "Check spelling"
                : "Choose species",
          };
        if (operation === "ai_prepare") {
          if (parameters.candidate !== 1) throw Error("Wrong species");
          return profile;
        }
        if (operation === "ai_commit") return { id: "saved" };
        throw Error("Unexpected operation");
      },
    };
    element.hass = {};
    document.body.replaceChildren(element);
    Object.assign(window, { aiCalls: calls });
  });
  const host = page.locator("garden-ai-plants");
  await host
    .getByRole("button", { name: "Pflanze mit KI vorbereiten", exact: true })
    .click();
  const dialog = host.getByRole("dialog");
  await dialog.getByLabel("Pflanzenname").fill("Unknown");
  await dialog.getByRole("button", { name: "Pflanze suchen" }).click();
  await expect(
    dialog.getByText("Check spelling", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", {
      name: "Geprüften Vorschlag als Pflanze anlegen",
    }),
  ).toHaveCount(0);
  await dialog.getByLabel("Pflanzenname").fill("Test plant");
  await dialog.getByRole("button", { name: "Pflanze suchen" }).click();
  await dialog.getByRole("button", { name: /Test plant B/ }).click();
  await expect(
    dialog.getByRole("heading", { name: "Test plant B", exact: true }),
  ).toBeVisible();
  await expect(dialog.getByText("Neighbor A", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() =>
      (window as unknown as { aiCalls: string[] }).aiCalls.filter(
        (v) => v === "ai_commit",
      ),
    ),
  ).toHaveLength(0);
  await expect(
    dialog.getByRole("button", {
      name: "Schnittskizze erzeugen (API-Kosten)",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(dialog.getByText("Kräuter", { exact: true })).toBeVisible();
  await dialog
    .getByRole("button", { name: "Bearbeiten: Wasserbedarf", exact: true })
    .click();
  await dialog
    .getByLabel("Wasserbedarf", { exact: true })
    .fill("Reviewed watering");
  await dialog.getByLabel("Wasserbedarf", { exact: true }).press("Tab");
  await dialog
    .getByRole("button", { name: "Bearbeiten: Name", exact: true })
    .click();
  await dialog.getByLabel("Name", { exact: true }).fill("Reviewed test plant");
  await dialog.getByLabel("Name", { exact: true }).press("Tab");
  await expect(
    dialog.getByRole("heading", { name: "Reviewed test plant", exact: true }),
  ).toBeVisible();
  await dialog.screenshot({
    path: `/private/tmp/gp-ai-check/ai-preview-${test.info().project.name}.png`,
  });
  await dialog
    .getByRole("button", { name: "Geprüften Vorschlag als Pflanze anlegen" })
    .click();
  await expect(dialog).not.toBeVisible();
  expect(
    await page.evaluate(() =>
      (window as unknown as { aiCalls: string[] }).aiCalls.filter(
        (v) => v === "ai_commit",
      ),
    ),
  ).toHaveLength(1);
});

test("AI setup adapts country fields and help opens", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!customElements.get("garden-ai-settings"));
  await page.evaluate(() => {
    const element = document.createElement(
      "garden-ai-settings",
    ) as HTMLElement & { draft: unknown; hass: unknown };
    element.draft = { region_country: "DE", region_locality: "Test town" };
    element.hass = {
      states: { "ai_task.test": { attributes: { friendly_name: "Test AI" } } },
    };
    element.addEventListener("ai-settings-change", (event) => {
      element.draft = {
        ...(element.draft as object),
        ...(event as CustomEvent).detail,
      };
    });
    document.body.replaceChildren(element);
  });
  const host = page.locator("garden-ai-settings");
  await host.getByRole("button", { name: "Hilfe zur KI-Einrichtung" }).count();
  await host.locator("summary").click();
  await expect(
    host.getByText(/Ein Conversation Agent allein reicht nicht aus/),
  ).toBeVisible();
  await host.getByLabel("Land", { exact: true }).selectOption("US");
  await expect(host.getByLabel("ZIP code", { exact: true })).toBeVisible();
  await expect(
    host.getByLabel("Bundesstaat / Region", { exact: true }),
  ).toBeVisible();
  await host.getByLabel("Land", { exact: true }).selectOption("HK");
  await expect(host.getByLabel("Postleitzahl", { exact: true })).toHaveCount(0);
  await host.getByLabel("Land", { exact: true }).selectOption("DE");
  await expect(host.getByLabel("Postleitzahl", { exact: true })).toBeVisible();
  expect(
    await host.evaluate((el) => el.getBoundingClientRect().height),
  ).toBeLessThan(1500);
});

for (const { fail, automatic } of [
  { fail: false, automatic: false },
  { fail: true, automatic: false },
  { fail: false, automatic: true },
  { fail: true, automatic: true },
]) {
  test(`AI ${automatic ? "automatic pruning" : "plant"} image ${fail ? "failure requires explicit discard" : "blocks save until preview is ready"}`, async ({
    page,
  }) => {
    await page.goto("/");
    await page.waitForFunction(() => !!customElements.get("garden-ai-plants"));
    await page.evaluate(
      ({ fail, automatic }) => {
        const element = document.createElement(
          "garden-ai-plants",
        ) as HTMLElement & { api: unknown; hass: unknown };
        const state = {
          commits: [] as Record<string, unknown>[],
          resolveImage: () => {},
          preparations: 0,
        };
        const profile = {
          token: "preview",
          plant: {
            name: "Synthetic coriander",
            botanical_name: "Coriandrum test",
          },
          windows: [
            {
              activity: automatic ? "prune" : "direct",
              environment: "outdoors",
              start_month: 3,
              start_day: 1,
              end_month: 5,
              end_day: 31,
            },
          ],
          neighbors: { good: [], bad: [] },
          warnings: "Synthetic",
        };
        element.api = {
          command: async (
            operation: string,
            parameters: Record<string, unknown>,
          ) => {
            if (operation === "ai_config")
              return {
                ai_entity: "ai_task.text",
                ai_image_entity: "ai_task.image",
                region_country: "DE",
                region_locality: "Test town",
              };
            if (operation === "ai_identify")
              return {
                token: "choice",
                status: "unique",
                candidates: [
                  {
                    name: "Synthetic coriander",
                    botanical_name: "Coriandrum test",
                    description: "Test",
                  },
                ],
                message: "Identified",
              };
            if (operation === "ai_prepare") {
              state.preparations++;
              if (
                JSON.stringify(parameters.environments) !==
                JSON.stringify(["outdoors", "indoors"])
              )
                throw Error("Wrong growing environments");
              return profile;
            }
            if (operation === "ai_image")
              return new Promise((resolve, reject) => {
                state.resolveImage = () =>
                  fail
                    ? reject(Error("Synthetic image failure"))
                    : resolve({
                        url: "/ai_task/images/test.png?authSig=synthetic",
                      });
              });
            if (operation === "ai_commit") {
              state.commits.push(parameters);
              return { id: "saved" };
            }
            throw Error("Unexpected operation");
          },
        };
        element.hass = {
          fetchWithAuth: async () => {
            const canvas = document.createElement("canvas");
            canvas.width = 32;
            canvas.height = 32;
            canvas.getContext("2d")!.fillRect(0, 0, 32, 32);
            const blob = await new Promise<Blob>((resolve) =>
              canvas.toBlob((blob) => resolve(blob!), "image/png"),
            );
            return new Response(blob, {
              status: 200,
              headers: { "Content-Type": "image/png" },
            });
          },
        };
        document.body.replaceChildren(element);
        Object.assign(window, { imageTest: state });
      },
      { fail, automatic },
    );
    const host = page.locator("garden-ai-plants");
    await host
      .getByRole("button", { name: "Pflanze mit KI vorbereiten", exact: true })
      .click();
    const dialog = host.getByRole("dialog");
    await dialog
      .getByRole("checkbox", { name: "Gewächshaus", exact: true })
      .uncheck();
    await dialog
      .getByRole("checkbox", { name: "Frühbeet", exact: true })
      .uncheck();
    await dialog
      .getByLabel("Pflanzenname", { exact: true })
      .fill("Synthetic coriander");
    await dialog
      .getByRole("button", {
        name: "Pflanze suchen",
        exact: true,
      })
      .click();
    await expect(
      dialog.getByRole("button", { name: /→ Synthetic coriander/ }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { imageTest: { preparations: number } })
            .imageTest.preparations,
      ),
    ).toBe(0);
    await dialog.getByRole("button", { name: /→ Synthetic coriander/ }).click();
    if (!automatic) {
      await dialog
        .getByRole("button", {
          name: "Pflanzenbild erzeugen (API-Kosten)",
          exact: true,
        })
        .click();
    }
    const save = dialog.getByRole("button", {
      name: "Geprüften Vorschlag als Pflanze anlegen",
      exact: true,
    });
    await expect(save).toBeDisabled();
    if (automatic)
      await expect(
        dialog.getByText(
          "Bitte noch etwas Geduld: Die Rückschnitt-Skizzen werden gerade erstellt. Sobald alle Bilder fertig sind, kannst du das Pflanzenbild erzeugen.",
          { exact: true },
        ),
      ).toBeVisible();
    await page.evaluate(() =>
      (
        window as unknown as { imageTest: { resolveImage: () => void } }
      ).imageTest.resolveImage(),
    );
    if (fail) {
      await expect(dialog.getByRole("alert")).toBeVisible();
      await expect(save).toBeDisabled();
      if (automatic)
        await expect(
          dialog.getByText(
            "Bitte noch etwas Geduld: Die Rückschnitt-Skizzen werden gerade erstellt. Sobald alle Bilder fertig sind, kannst du das Pflanzenbild erzeugen.",
            { exact: true },
          ),
        ).not.toBeVisible();
      await dialog
        .getByRole("button", {
          name: automatic
            ? "Bildwunsch verwerfen: Schnittskizze"
            : "Bildwunsch verwerfen: Pflanzenbild",
          exact: true,
        })
        .click();
    } else {
      await expect(
        dialog.getByRole("button", {
          name: automatic
            ? "KI-Rückschnittskizze"
            : "Fotorealistisches KI-Pflanzenbild",
          exact: true,
        }),
      ).toBeVisible();
    }
    await expect(save).toBeEnabled();
    await save.click();
    await expect(dialog).not.toBeVisible();
    const commits = await page.evaluate(
      () =>
        (
          window as unknown as {
            imageTest: { commits: Record<string, unknown>[] };
          }
        ).imageTest.commits,
    );
    expect(commits).toHaveLength(1);
    if (fail)
      expect(commits[0]!.discard_images).toEqual([
        automatic ? "prune:0" : "plant",
      ]);
    else
      expect(
        automatic
          ? (commits[0]!.images as { pruning: Record<string, string> }).pruning[
              "0"
            ]
          : (commits[0]!.images as { plant: string }).plant,
      ).toMatch(/^data:image\/png;base64,/);
  });
}

test("plant photo preparation retains higher resolution than diagram previews", async ({
  page,
}) => {
  await page.goto("/");
  const sizes = await page.evaluate(async () => {
    const { imagePreview } = await import(
      /* @vite-ignore */ String("/src/image.ts")
    );
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 768;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#387549";
    context.fillRect(0, 0, 1024, 768);
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), "image/png"),
    );
    const file = new File([blob], "synthetic-photo.png", { type: "image/png" });
    const dimensions = async (photo: boolean) => {
      const data = await imagePreview(file, photo);
      const image = new Image();
      image.src = data;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight, data.length];
    };
    return { photo: await dimensions(true), diagram: await dimensions(false) };
  });
  expect(sizes.photo.slice(0, 2)).toEqual([1024, 768]);
  expect(sizes.diagram.slice(0, 2)).toEqual([512, 384]);
  expect(sizes.photo[2]).toBeLessThanOrEqual(699074);
});
