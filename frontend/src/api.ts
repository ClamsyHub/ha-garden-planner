import {
  type Hass,
  type Tables,
  type Entity,
  type Table,
  type AiProgress,
} from "./types";

// Shared across panel/API instances for the same authenticated HA session.
// A 401/403 opens the circuit until a new connection or page/login session.
interface Session {
  tail: Promise<void>;
  blocked: boolean;
}
const sessions = new WeakMap<Hass["connection"], Map<string, Session>>();
const authRequired = () => ({ code: "auth_required" });

export class PlannerApi {
  private readonly connection: Hass["connection"];
  private readonly user: string;
  private readonly session: Session;
  private loading?: Promise<Tables>;
  private closed = false;
  constructor(public hass: Hass) {
    this.hass = { ...hass };
    this.connection = hass.connection;
    this.user = hass.user?.id ?? "";
    let users = sessions.get(this.connection);
    if (!users) sessions.set(this.connection, (users = new Map()));
    let session = users.get(this.user);
    if (!session) {
      session = { tail: Promise.resolve(), blocked: false };
      users.set(this.user, session);
    }
    this.session = session;
  }
  updateHass(hass: Hass): void {
    // Never rebind queued work to a different account/connection.
    if (hass.connection === this.connection && hass.user?.id === this.user)
      this.hass = hass;
    else this.close();
  }
  close(): void {
    this.closed = true;
    this.clearRecords();
  }
  private assertSession(hass = this.hass, allowDisconnected = false): void {
    if (
      this.closed ||
      this.session.blocked ||
      !this.user ||
      hass.user?.id !== this.user ||
      hass.connection !== this.connection
    )
      throw authRequired();
    if (
      !allowDisconnected &&
      (hass.connected === false || this.connection.connected === false)
    )
      throw { code: "not_loaded" };
  }
  private http<T>(
    task: (hass: Hass) => Promise<T>,
    host?: Hass,
    allowDisconnected = false,
  ): Promise<T> {
    const run = this.session.tail.then(async () => {
      const hass = host ?? this.hass;
      this.assertSession(hass, allowDisconnected);
      // HA owns tokens. Refresh through its Auth object before near-expiry
      // requests, not after rejected requests. The session queue coalesces this.
      const auth = hass.auth;
      if (
        auth &&
        (auth.expired ||
          (auth.data?.expires !== undefined &&
            auth.data.expires <= Date.now() + 60_000))
      ) {
        try {
          await auth.refreshAccessToken();
        } catch {
          this.session.blocked = true;
          throw authRequired();
        }
      }
      this.assertSession(hass, allowDisconnected);
      return task(hass);
    });
    this.session.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
  private checkResponse(response: Response): void {
    // Check status before JSON: HA auth failures may be plain text/HTML.
    // Never retry 401/403, including writes with an unknown outcome.
    if (response.status === 401 || response.status === 403) {
      this.session.blocked = true;
      throw authRequired();
    }
  }
  fetchImage(path: string, host?: Hass): Promise<Response> {
    if (!/^\/(?:api|media|ai_task)\//.test(path))
      return Promise.reject(new Error("Invalid image URL"));
    return this.http(async (hass) => {
      if (!hass.fetchWithAuth) throw { code: "not_loaded" };
      const response = await hass.fetchWithAuth(path);
      this.checkResponse(response);
      if (!response.ok) throw new Error("Image download failed");
      return response;
    }, host);
  }
  async command<T>(
    operation: string,
    parameters: Record<string, unknown> = {},
  ): Promise<T> {
    if (
      operation === "create" ||
      operation === "update" ||
      operation === "ai_commit"
    ) {
      parameters = await this.stageImages(operation, parameters);
    }
    const staged =
      operation.startsWith("import_upload_") &&
      operation !== "import_upload_apply" &&
      operation !== "import_upload_status" &&
      operation !== "import_upload_preview";
    this.assertSession(this.hass, staged && !!this.hass.fetchWithAuth);
    if (
      this.hass.fetchWithAuth &&
      (staged ||
        [
          "export",
          "preview_import",
          "import",
          "list",
          "history",
          "ai_commit",
          "snapshot",
          "get",
          "original_image",
          "stage_image",
        ].includes(operation))
    ) {
      return this.http(
        async (hass) => {
          const response = await hass.fetchWithAuth!(
            "/api/garden_planner/exchange",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ operation, parameters }),
              ...(staged ? { signal: AbortSignal.timeout(30_000) } : {}),
            },
          );
          this.checkResponse(response);
          if (
            staged &&
            (response.status >= 500 ||
              response.status === 429 ||
              response.status === 408)
          )
            throw { code: "import_transport" };
          const value: unknown = await response.json();
          if (!response.ok) throw value;
          return value as T;
        },
        undefined,
        staged,
      );
    }
    const message = { type: "garden_planner/command", operation, parameters };
    return this.connection.sendMessagePromise
      ? this.connection.sendMessagePromise<T>(message)
      : this.hass.callWS<T>(message);
  }
  private async stageImages(
    operation: string,
    parameters: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const stage = async (value: unknown): Promise<unknown> =>
      typeof value === "string" &&
      /^data:image\/(?:png|jpeg|webp);base64,/.test(value)
        ? this.command<string>("stage_image", { image: value })
        : value;
    if (operation === "ai_commit") {
      const images = parameters.images as
        { plant?: string; pruning?: Record<string, string> } | undefined;
      if (!images) return parameters;
      const pruning: Record<string, unknown> = {};
      for (const [key, image] of Object.entries(images.pruning ?? {}))
        pruning[key] = await stage(image);
      return {
        ...parameters,
        images: {
          ...images,
          ...(images.plant ? { plant: await stage(images.plant) } : {}),
          ...(images.pruning ? { pruning } : {}),
        },
      };
    }
    const data = parameters.data as Record<string, unknown> | undefined;
    if (!data) return parameters;
    const next = { ...data };
    if (typeof data.image_data === "string")
      next.image_data = await stage(data.image_data);
    if (Array.isArray(data.pruning_images)) {
      const images: unknown[] = [];
      for (const image of data.pruning_images) images.push(await stage(image));
      next.pruning_images = images;
    }
    return { ...parameters, data: next };
  }
  async exportArchive(): Promise<Blob> {
    return this.http(async (hass) => {
      if (!hass.fetchWithAuth) throw { code: "not_loaded" };
      const response = await hass.fetchWithAuth(
        "/api/garden_planner/exchange",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ operation: "export_archive" }),
        },
      );
      this.checkResponse(response);
      if (!response.ok) throw await response.json();
      return response.blob();
    });
  }
  async originalImage(
    table: Table,
    record: Entity,
    imageIndex = 0,
  ): Promise<string> {
    return (
      await this.command<{ image_data: string }>("original_image", {
        table,
        id: record.id,
        image_index: imageIndex,
      })
    ).image_data;
  }
  load(): Promise<Tables> {
    // Subscription signals and an explicit post-save refresh can coincide.
    if (this.loading) return this.loading;
    this.loading = this.command<Tables>("snapshot").finally(() => {
      this.loading = undefined;
    });
    return this.loading;
  }
  private previews = new Map<string, Promise<string>>();
  thumbnail(table: Table, record: Entity, imageIndex = 0): Promise<string> {
    this.assertSession();
    const key = `${table}:${record.id}:${record.revision}:${imageIndex}`;
    const cached = this.previews.get(key);
    if (cached) return cached;
    const value = this.command<{ image_data: string }>("thumbnail", {
      table,
      id: record.id,
      image_index: imageIndex,
    })
      .then((result) => result.image_data)
      .catch((error) => {
        if (this.previews.get(key) === value) this.previews.delete(key);
        throw error;
      });
    this.previews.set(key, value);
    while (this.previews.size > 64)
      this.previews.delete(this.previews.keys().next().value!);
    return value;
  }
  private records = new Map<
    string,
    { value: Promise<Entity>; bytes: number }
  >();
  private recordBytes = 0;
  record(table: Table, record: Entity): Promise<Entity> {
    this.assertSession();
    const key = `${table}:${record.id}:${record.revision}`;
    const cached = this.records.get(key);
    if (cached) {
      this.records.delete(key);
      this.records.set(key, cached);
      return cached.value;
    }
    const entry = { value: Promise.resolve(record), bytes: 0 };
    entry.value = this.command<Entity>("get", { table, id: record.id }).then(
      (full) => {
        if (this.records.get(key) === entry) {
          entry.bytes =
            (typeof full.data.image_data === "string"
              ? full.data.image_data.length
              : 0) +
            (Array.isArray(full.data.pruning_images)
              ? full.data.pruning_images.reduce<number>(
                  (n, v) => n + (typeof v === "string" ? v.length : 0),
                  0,
                )
              : 0);
          this.recordBytes += entry.bytes;
          while (
            this.records.size > 16 ||
            this.recordBytes > 24 * 1024 * 1024
          ) {
            const oldest = this.records.keys().next().value!;
            this.recordBytes -= this.records.get(oldest)!.bytes;
            this.records.delete(oldest);
          }
        }
        return full;
      },
      (error) => {
        if (this.records.get(key) === entry) this.records.delete(key);
        throw error;
      },
    );
    this.records.set(key, entry);
    return entry.value;
  }
  clearRecords(): void {
    this.previews.clear();
    this.records.clear();
    this.recordBytes = 0;
  }
  async subscribeAiProgress(
    token: string,
    callback: (progress: AiProgress) => void,
  ): Promise<() => Promise<void>> {
    this.assertSession();
    return this.connection.subscribeMessage<AiProgress>(callback, {
      type: "garden_planner/ai_progress",
      token,
    });
  }
  async subscribe(callback: () => void): Promise<() => Promise<void>> {
    this.assertSession();
    return this.connection.subscribeMessage(callback, {
      type: "garden_planner/subscribe",
    });
  }
}
