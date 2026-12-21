import { describe, expect, it, vi } from "vitest";
import { PlannerApi } from "../src/api";
import { importChecksum, retryImport } from "../src/import-transfer";
import type { Hass } from "../src/types";

describe("queued reminder commands", () => {
  it("remain bound to the original authenticated connection when the host changes", async () => {
    const original = vi.fn().mockResolvedValue({ cells: {} });
    const replacement = vi.fn();
    const fallback = vi.fn();
    const hass = {
      user: { id: "owner", is_admin: true },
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
    const hass = {
      fetchWithAuth,
      callWS,
      connection: {},
      user: { id: "owner", is_admin: true },
    } as unknown as Hass;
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

function host(
  fetchWithAuth = vi.fn().mockImplementation(async () => new Response("[]")),
) {
  return {
    user: { id: "owner", is_admin: true },
    connected: true,
    connection: { sendMessagePromise: vi.fn().mockResolvedValue({}) },
    callWS: vi.fn(),
    fetchWithAuth,
  } as unknown as Hass;
}

describe("HTTP authentication circuit", () => {
  for (const status of [401, 403]) {
    it(`stops an eleven-table refresh and queued writes/images after one HTTP ${status}`, async () => {
      const fetch = vi
        .fn()
        .mockImplementation(
          async () => new Response("Not authenticated", { status }),
        );
      const hass = host(fetch),
        api = new PlannerApi(hass),
        other = new PlannerApi(hass);
      const results = await Promise.allSettled([
        api.load(),
        other.command("history"),
        api.command("ai_commit", { confirm: true }),
        other.fetchImage("/ai_task/images/test.png"),
      ]);
      expect(
        results.every(
          (r) => r.status === "rejected" && r.reason.code === "auth_required",
        ),
      ).toBe(true);
      expect(fetch).toHaveBeenCalledTimes(1);
      await expect(api.command("capabilities")).rejects.toMatchObject({
        code: "auth_required",
      });
      await expect(
        new PlannerApi({ ...hass }).command("list"),
      ).rejects.toMatchObject({ code: "auth_required" });
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(hass.connection.sendMessagePromise).not.toHaveBeenCalled();
      // A genuinely new authenticated connection has its own circuit.
      await expect(new PlannerApi(host()).command("list")).resolves.toEqual([]);
    });
  }
  it("refreshes a near-expired HA token once before serial authenticated requests", async () => {
    const hass = host();
    let expires = Date.now() + 10_000;
    const refresh = vi.fn(async () => {
      expires = Date.now() + 1_800_000;
    });
    hass.auth = {
      expired: false,
      data: {
        get expires() {
          return expires;
        },
      },
      refreshAccessToken: refresh,
    };
    const fetch = vi.fn(async () => {
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(expires).toBeGreaterThan(Date.now() + 60_000);
      return new Response("[]");
    });
    hass.fetchWithAuth = fetch;
    const api = new PlannerApi(hass);
    await Promise.all([
      api.command("list"),
      new PlannerApi(hass).command("history"),
    ]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0]).toHaveLength(2);
  });
  it("does not contact the endpoint when HA token renewal fails", async () => {
    const hass = host();
    hass.auth = {
      expired: true,
      refreshAccessToken: vi.fn().mockRejectedValue(new Error("expired")),
    };
    const api = new PlannerApi(hass);
    await expect(api.load()).rejects.toMatchObject({ code: "auth_required" });
    await expect(api.fetchImage("/api/test")).rejects.toMatchObject({
      code: "auth_required",
    });
    expect(hass.fetchWithAuth).not.toHaveBeenCalled();
    expect(hass.auth.refreshAccessToken).toHaveBeenCalledTimes(1);
  });
  it("does not send requests before login or while disconnected", async () => {
    for (const state of [{ user: undefined }, { connected: false }]) {
      const hass = { ...host(), ...state },
        api = new PlannerApi(hass);
      await expect(api.load()).rejects.toBeDefined();
      expect(hass.fetchWithAuth).not.toHaveBeenCalled();
    }
  });
  it("coalesces overlapping table loads and never sends HTTP requests in parallel", async () => {
    let active = 0,
      maximum = 0;
    const fetch = vi.fn(async () => {
      active++;
      maximum = Math.max(maximum, active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active--;
      return new Response("[]");
    });
    const hass = host(fetch),
      api = new PlannerApi(hass);
    const first = api.load();
    expect(api.load()).toBe(first);
    await Promise.all([first, new PlannerApi(hass).command("history")]);
    expect(maximum).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("also closes the exchange circuit after a rejected image download", async () => {
    const hass = host(
      vi.fn().mockResolvedValue(new Response("Forbidden", { status: 403 })),
    );
    const api = new PlannerApi(hass);
    await expect(api.fetchImage("/media/ai.png")).rejects.toMatchObject({
      code: "auth_required",
    });
    await expect(api.command("list")).rejects.toMatchObject({
      code: "auth_required",
    });
    expect(hass.fetchWithAuth).toHaveBeenCalledTimes(1);
    await expect(
      new PlannerApi(host()).fetchImage("//external.example/image"),
    ).rejects.toThrow("Invalid image URL");
  });
  it("does not retry application, server or network failures automatically", async () => {
    for (const status of [400, 500]) {
      const hass = host(
        vi.fn().mockImplementation(
          async () =>
            new Response(JSON.stringify({ code: "invalid_data" }), {
              status,
            }),
        ),
      );
      await expect(
        new PlannerApi(hass).command("import"),
      ).rejects.toMatchObject({ code: "invalid_data" });
      expect(hass.fetchWithAuth).toHaveBeenCalledTimes(1);
    }
    const hass = host(
      vi.fn().mockRejectedValue(new TypeError("Network error")),
    );
    await expect(new PlannerApi(hass).command("ai_commit")).rejects.toThrow(
      "Network error",
    );
    expect(hass.fetchWithAuth).toHaveBeenCalledTimes(1);
  });
  it("reads the current HA helpers before queued requests without changing identity", async () => {
    const hass = host(),
      api = new PlannerApi(hass),
      replacement = vi.fn(async () => new Response("[]"));
    api.updateHass({ ...hass, fetchWithAuth: replacement });
    await api.command("list");
    expect(replacement).toHaveBeenCalledOnce();
    expect(hass.fetchWithAuth).not.toHaveBeenCalled();
    api.updateHass(host());
    await expect(api.command("history")).rejects.toMatchObject({
      code: "auth_required",
    });
    expect(replacement).toHaveBeenCalledTimes(1);
  });
});

it("cancels queued HTTP work when the panel leaves its authenticated session", async () => {
  const hass = host(),
    api = new PlannerApi(hass);
  const request = api.command("list");
  api.close();
  await expect(request).rejects.toMatchObject({ code: "auth_required" });
  expect(hass.fetchWithAuth).not.toHaveBeenCalled();
});

it("uses the connection's live status when a host snapshot has not updated yet", async () => {
  const hass = host();
  Object.assign(hass.connection, { connected: false });
  await expect(new PlannerApi(hass).load()).rejects.toMatchObject({
    code: "not_loaded",
  });
  expect(hass.fetchWithAuth).not.toHaveBeenCalled();
});

it("deduplicates full-photo reads by revision and invalidates after session close", async () => {
  const fetch = vi.fn();
  const hass = host(fetch);
  const record = {
    id: "photo",
    revision: 1,
    data: {},
  } as import("../src/types").Entity;
  const get = fetch.mockImplementation(
    async () => new Response(JSON.stringify(record)),
  );
  const api = new PlannerApi(hass);
  await Promise.all([
    api.record("plants", record),
    api.record("plants", record),
  ]);
  expect(get).toHaveBeenCalledTimes(1);
  await api.record("plants", { ...record, revision: 2 });
  expect(get).toHaveBeenCalledTimes(2);
  api.close();
  expect(() => api.record("plants", record)).toThrow();
});

it("loads the entire metadata catalog in one authenticated request", async () => {
  const { emptyTables } = await import("../src/types");
  const tables = emptyTables();
  const fetch = vi.fn(async () => new Response(JSON.stringify(tables)));
  expect(await new PlannerApi(host(fetch)).load()).toEqual(tables);
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith(
    "/api/garden_planner/exchange",
    expect.objectContaining({
      body: JSON.stringify({ operation: "snapshot", parameters: {} }),
    }),
  );
});

it("deduplicates bounded preview reads separately from full records", async () => {
  const hass = host();
  const record = {
    id: "photo",
    revision: 1,
    data: {},
  } as import("../src/types").Entity;
  const send = vi
    .mocked(hass.connection.sendMessagePromise!)
    .mockResolvedValue({ image_data: "data:image/webp;base64,test" });
  const api = new PlannerApi(hass);
  await Promise.all([
    api.thumbnail("plants", record),
    api.thumbnail("plants", record),
  ]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({ operation: "thumbnail" }),
  );
  await api.thumbnail("plants", { ...record, revision: 2 });
  expect(send).toHaveBeenCalledTimes(2);
  for (let n = 0; n < 65; n++)
    await api.thumbnail("plants", { ...record, id: `photo-${n}` });
  const calls = send.mock.calls.length;
  await api.thumbnail("plants", record);
  expect(send).toHaveBeenCalledTimes(calls + 1);
  api.close();
  expect(() => api.thumbnail("plants", record)).toThrow();
});

describe("resumable import transport", () => {
  it("calculates an incremental CRC-32 matching the standard test vector", () => {
    const bytes = new TextEncoder().encode("123456789");
    expect(importChecksum(bytes)).toBe(0xcbf43926);
    expect(
      importChecksum(bytes.slice(4), importChecksum(bytes.slice(0, 4))),
    ).toBe(0xcbf43926);
  });
  it("uses HTTP even during WebSocket reconnect and repeats a transient gateway failure", async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(new Response("gateway timeout", { status: 504 }))
        .mockResolvedValueOnce(new Response("12"));
      const hass = host(fetch);
      hass.connected = false;
      const notice = vi.fn();
      const result = retryImport<number>(
        new PlannerApi(hass),
        "import_upload_chunk",
        { id: "test", offset: 0, chunk: "YQ==" },
        new AbortController().signal,
        notice,
      );
      await vi.advanceTimersByTimeAsync(1000);
      await expect(result).resolves.toBe(12);
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(notice.mock.calls).toEqual([[1], [0]]);
      expect(hass.callWS).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it("never retries denied authentication", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response("denied", { status: 401 }));
    const api = new PlannerApi(host(fetch));
    await expect(
      retryImport(
        api,
        "import_upload_chunk",
        {},
        new AbortController().signal,
        vi.fn(),
      ),
    ).rejects.toMatchObject({ code: "auth_required" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
