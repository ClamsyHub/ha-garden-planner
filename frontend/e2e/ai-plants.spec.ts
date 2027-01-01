import { test, expect } from "@playwright/test";

test("AI plant identification, review, and explicit commit", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!customElements.get("garden-ai-plants"));
  await page.evaluate(() => {
    const calls: string[] = [];
    const commit = { resolve: () => {} };
    const element = document.createElement(
      "garden-ai-plants",
    ) as HTMLElement & { api: unknown; hass: unknown; draftKey: string };
    element.draftKey = "ai-form-test";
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
        if (operation === "ai_commit")
          return new Promise((resolve) => {
            commit.resolve = () => resolve({ id: "saved" });
          });
        throw Error("Unexpected operation");
      },
    };
    element.hass = {};
    document.body.replaceChildren(element);
    Object.assign(window, { aiCalls: calls, commit });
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
  await host.evaluate((node) => {
    const current = node as HTMLElement & {
      api: unknown;
      hass: unknown;
      draftKey: string;
    };
    const next = document.createElement("garden-ai-plants") as typeof current;
    next.api = current.api;
    next.hass = current.hass;
    next.draftKey = current.draftKey;
    current.replaceWith(next);
  });
  await expect(
    dialog.getByRole("heading", { name: "Reviewed test plant", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      (window as unknown as { aiCalls: string[] }).aiCalls.filter(
        (call) => call === "ai_prepare",
      ),
    ),
  ).toHaveLength(1);
  await dialog.screenshot({
    path: test.info().outputPath("ai-preview.png"),
  });
  await dialog
    .getByRole("button", { name: "Geprüften Vorschlag als Pflanze anlegen" })
    .click();
  await expect(dialog.locator("[data-ai-progress]")).toContainText(
    "wird als Pflanze gespeichert",
  );
  await expect(dialog.locator("[data-ai-progress]")).not.toContainText(
    "Bilder",
  );
  await page.evaluate(() =>
    (window as unknown as { commit: { resolve(): void } }).commit.resolve(),
  );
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
  await expect(host.locator("summary")).toHaveAccessibleName(
    "Wie richte ich die KI ein?",
  );
  await host.locator("summary").click();
  await expect(
    host.getByText(/Ein Conversation Agent allein reicht nicht aus/),
  ).toBeVisible();
  await host.getByLabel("Land", { exact: true }).selectOption("US");
  await expect(host.getByLabel("ZIP-Code", { exact: true })).toBeVisible();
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

for (const { fail, pruning } of [
  { fail: false, pruning: false },
  { fail: true, pruning: false },
  { fail: false, pruning: true },
  { fail: true, pruning: true },
]) {
  test(`AI ${pruning ? "pruning" : "plant"} image ${fail ? "failure requires explicit discard" : "blocks save until preview is ready"}`, async ({
    page,
  }) => {
    await page.goto("/");
    await page.waitForFunction(() => !!customElements.get("garden-ai-plants"));
    await page.evaluate(
      ({ fail, pruning }) => {
        const element = document.createElement(
          "garden-ai-plants",
        ) as HTMLElement & { api: unknown; hass: unknown };
        const state = {
          commits: [] as Record<string, unknown>[],
          resolveImage: () => {},
          preparations: 0,
          imageCalls: [] as number[],
        };
        const profile = {
          token: "preview",
          plant: {
            name: "Synthetic coriander",
            botanical_name: "Coriandrum test",
          },
          windows: [
            {
              activity: pruning ? "prune" : "direct",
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
        if (pruning)
          profile.windows.push({
            ...profile.windows[0]!,
            start_month: 9,
            end_month: 10,
          });
        element.api = {
          fetchImage: (
            path: string,
            host: { fetchWithAuth(path: string): Promise<Response> },
          ) => host.fetchWithAuth(path),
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
            if (operation === "ai_image") {
              state.imageCalls.push(Number(parameters.index ?? -1));
              return new Promise((resolve, reject) => {
                state.resolveImage = () =>
                  fail
                    ? reject(Error("Synthetic image failure"))
                    : resolve({
                        url: "/ai_task/images/test.png?authSig=synthetic",
                      });
              });
            }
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
      { fail, pruning },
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
    const save = dialog.getByRole("button", {
      name: "Geprüften Vorschlag als Pflanze anlegen",
      exact: true,
    });
    await expect(save).toBeEnabled();
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { imageTest: { imageCalls: number[] } })
            .imageTest.imageCalls,
      ),
    ).toEqual([]);
    const plantButton = dialog.getByRole("button", {
      name: "Pflanzenbild erzeugen (API-Kosten)",
      exact: true,
    });
    const pruneButton = dialog.getByRole("button", {
      name: "Rückschnittbild/-er erzeugen (API-Kosten)",
      exact: true,
    });
    const plantBox = await plantButton.boundingBox(),
      pruneBox = await pruneButton.boundingBox();
    expect(pruneBox!.y).toBeGreaterThanOrEqual(plantBox!.y + plantBox!.height);
    await expect(pruneButton)[pruning ? "toBeEnabled" : "toBeDisabled"]();
    await (pruning ? pruneButton : plantButton).click();
    await expect(save).toBeDisabled();
    const imageStatus = dialog.locator(
      `[data-image-status="${pruning ? "prune" : "plant"}"]`,
    );
    await expect(imageStatus).toContainText("Bild wird gerade erstellt");
    await expect(
      dialog.locator(`[data-image-status="${pruning ? "plant" : "prune"}"]`),
    ).toHaveCount(0);
    if (pruning) await expect(imageStatus).toContainText("Bild 1 von 2");

    if (pruning)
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
    if (pruning && !fail) {
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (window as unknown as { imageTest: { imageCalls: number[] } })
                .imageTest.imageCalls,
          ),
        )
        .toEqual([0, 1]);
      await expect(imageStatus).toContainText("Bild 2 von 2");
      await page.evaluate(() =>
        (
          window as unknown as { imageTest: { resolveImage: () => void } }
        ).imageTest.resolveImage(),
      );
      await expect(
        dialog.getByRole("button", {
          name: "KI-Rückschnittskizze",
          exact: true,
        }),
      ).toHaveCount(2);
      await expect(pruneButton).toBeDisabled();
    }
    if (fail) {
      await expect(dialog.getByRole("alert")).toBeVisible();
      const imageError = dialog.locator(
        `[data-image-error="${pruning ? "prune" : "plant"}"]`,
      );
      await expect(imageError).toContainText(
        "Das Bild konnte nicht fertiggestellt werden",
      );
      await expect(imageStatus).toHaveCount(0);
      const errorBox = await imageError.boundingBox(),
        buttonBox = await (pruning ? pruneButton : plantButton).boundingBox();
      expect(errorBox!.y).toBeGreaterThanOrEqual(
        buttonBox!.y + buttonBox!.height,
      );

      await expect(save).toBeDisabled();
      if (pruning)
        await expect(
          dialog.getByText(
            "Bitte noch etwas Geduld: Die Rückschnitt-Skizzen werden gerade erstellt. Sobald alle Bilder fertig sind, kannst du das Pflanzenbild erzeugen.",
            { exact: true },
          ),
        ).not.toBeVisible();
      await dialog
        .getByRole("button", {
          name: pruning
            ? "Bildwunsch verwerfen: Schnittskizze"
            : "Bildwunsch verwerfen: Pflanzenbild",
          exact: true,
        })
        .first()
        .click();
      if (pruning)
        await dialog
          .getByRole("button", {
            name: "Bildwunsch verwerfen: Schnittskizze",
            exact: true,
          })
          .click();
    } else {
      await expect(
        dialog
          .getByRole("button", {
            name: pruning
              ? "KI-Rückschnittskizze"
              : "Fotorealistisches KI-Pflanzenbild",
            exact: true,
          })
          .first(),
      ).toBeVisible();
    }
    await expect(imageStatus).toHaveCount(0);
    await expect(dialog.locator("[data-image-error]")).toHaveCount(0);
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
      expect(commits[0]!.discard_images).toEqual(
        pruning ? ["prune:0", "prune:1"] : ["plant"],
      );
    else
      expect(
        pruning
          ? (commits[0]!.images as { pruning: Record<string, string> }).pruning[
              "0"
            ]
          : (commits[0]!.images as { plant: string }).plant,
      ).toMatch(/^data:image\/png;base64,/);
  });
}

test("all image types preserve the original bytes and resolution", async ({
  page,
}) => {
  await page.goto("/");
  const sizes = await page.evaluate(async () => {
    const { imagePreview } = await import(
      /* @vite-ignore */ String("/src/image.ts")
    );
    const canvas = document.createElement("canvas");
    canvas.width = 3000;
    canvas.height = 1500;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#387549";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), "image/jpeg"),
    );
    const file = new File([blob], "synthetic-photo.jpg", {
      type: "image/jpeg",
    });
    const expected = new Uint8Array(await blob.arrayBuffer());
    const result = [];
    for (const kind of ["photo", "pruning", "preview"] as const) {
      const data = await imagePreview(file, kind);
      const image = new Image();
      image.src = data;
      await image.decode();
      const actual = new Uint8Array(await (await fetch(data)).arrayBuffer());
      result.push({
        width: image.naturalWidth,
        height: image.naturalHeight,
        unchanged:
          actual.length === expected.length &&
          actual.every((value, index) => value === expected[index]),
        jpeg: data.startsWith("data:image/jpeg;base64,"),
      });
    }
    return result;
  });
  expect(sizes).toEqual(
    Array(3).fill({ width: 3000, height: 1500, unchanged: true, jpeg: true }),
  );
});
