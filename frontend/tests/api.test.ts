import { describe, expect, it, vi } from "vitest";
import { PlannerApi } from "../src/api";
import type { Hass } from "../src/types";

describe("queued reminder commands", () => {
  it("remain bound to the original authenticated connection when the host changes", async () => {
    const original = vi.fn().mockResolvedValue({ cells: {} });
    const replacement = vi.fn();
    const fallback = vi.fn();
    const hass = {
      connection: { sendMessagePromise: original },
      callWS: fallback,
    } as unknown as Hass;
    const api = new PlannerApi(hass);
    hass.connection = {
      sendMessagePromise: replacement,
    } as unknown as Hass["connection"];
    await api.command("set_user_reminders", { changes: [] });
    expect(original).toHaveBeenCalledOnce();
    expect(replacement).not.toHaveBeenCalled();
    expect(fallback).not.toHaveBeenCalled();
  });
});

describe("large AI image saves", () => {
  it("uses the authenticated bounded HTTP transport for AI commits", async () => {
    const fetchWithAuth = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ id: "saved" }), { status: 200 }),
      );
    const callWS = vi.fn();
    const hass = { fetchWithAuth, callWS, connection: {} } as unknown as Hass;
    const parameters = {
      token: "synthetic",
      confirm: true,
      images: { plant: "synthetic" },
    };
    const result = await new PlannerApi(hass).command("ai_commit", parameters);
    expect(result).toEqual({ id: "saved" });
    expect(fetchWithAuth).toHaveBeenCalledWith(
      "/api/garden_planner/exchange",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ operation: "ai_commit", parameters }),
      }),
    );
    expect(callWS).not.toHaveBeenCalled();
  });
});
