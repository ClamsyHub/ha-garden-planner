import { describe, expect, it } from "vitest";
import { aiFailure, aiReviewText } from "../src/ai-feedback";

describe("localized AI feedback", () => {
  it("explains busy requests entirely in German", () => {
    const result = aiFailure(
      { message: "An AI request is already running; wait for it to finish." },
      "de",
    );
    expect(result).toContain("Eine KI-Anfrage läuft bereits");
    expect(result).not.toContain("already running");
  });
  it("explains missing plant and pruning details in German", () => {
    expect(
      aiFailure({ message: "Plant details are incomplete." }, "de"),
    ).toContain("botanischen Namen");
    expect(
      aiFailure({ message: "Pruning guidance is incomplete." }, "de"),
    ).toContain("Schnittanweisungen");
  });
  it("explains missing image-task configuration before generic image failures", () => {
    expect(
      aiFailure({ message: "Choose an image-capable AI task first." }, "de"),
    ).toContain("KI-Aufgabe");
  });
  it("does not append arbitrary English provider errors", () => {
    expect(
      aiFailure(
        { message: "Provider failed with private internal detail" },
        "de",
      ),
    ).not.toContain("Provider");
    expect(aiFailure({ message: "Image download failed" }, "de")).toContain(
      "Die Vorschau bleibt erhalten",
    );
  });
  it("translates machine labels in review notes without changing prose or names", () => {
    const text =
      "outdoors: Witterung beachten.\n\nThymian — bad / practical: Unterschiedlicher Wasserbedarf.";
    const result = aiReviewText(text, "de");
    expect(result).toBe(
      "Freiland: Witterung beachten.\n\nThymian — ungünstiger Nachbar / praktische Einschätzung: Unterschiedlicher Wasserbedarf.",
    );
    expect(aiReviewText(text, "en")).toBe(text);
  });
});

it("distinguishes provider limits, timeout and invalid periods in German", () => {
  expect(aiFailure({ code: "ai_provider_error" }, "de")).toContain("Guthaben");
  expect(aiFailure({ code: "ai_timeout" }, "de")).toContain(
    "nicht rechtzeitig",
  );
  expect(aiFailure({ code: "ai_invalid_periods" }, "de")).toContain(
    "Tätigkeitszeiträume",
  );
});

it("names an existing plant in the duplicate message", () => {
  const error = {
    code: "plant_exists",
    translation_placeholders: { name: "Galium odoratum" },
  };
  expect(aiFailure(error, "de")).toBe(
    "Es gibt bereits eine Pflanze mit dem Namen „Galium odoratum“.",
  );
  expect(aiFailure(error, "en")).toBe(
    "A plant named “Galium odoratum” already exists.",
  );
});

it("explains safe profile validation details and labels omitted fields", () => {
  const error = {
    code: "ai_invalid_profile",
    message: "AI profile validation failed: A botanical name is required.",
  };
  expect(aiFailure(error, "en")).toContain(
    "The botanical name is missing or invalid.",
  );
  expect(aiFailure(error, "de")).toContain(
    "Der botanische Name fehlt oder ist ungültig.",
  );
  const warning =
    "Invalid or unsupported values were left blank for review: germination_max_c.";
  expect(aiReviewText(warning, "en")).not.toContain("germination_max_c");
});
