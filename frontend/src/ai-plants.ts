import { readFormDraft, storeFormDraft } from "./form-draft-storage";
import "./tours";
import { alphabeticalOptions } from "./select-options";
import { categoryLabel, categoryOptions } from "./categories";
import type { Entity } from "./types";
import type { AiProgress } from "./types";
import { type PropertyValues, LitElement, css, html, nothing } from "lit";
import { styles } from "./styles";
import { PlannerApi } from "./api";
import type { Data, Hass, Language } from "./types";
import { phrase, label } from "./i18n";
import { imagePreview } from "./image";
import "./image-viewer";
import { aiFailure, aiReviewText } from "./ai-feedback";

interface Choice {
  name: string;
  botanical_name: string;
  description: string;
}
interface Identification {
  token: string;
  status: string;
  message: string;
  candidates: Choice[];
}
interface Profile {
  token: string;
  plant: Data;
  windows: Data[];
  neighbors: { good: string[]; bad: string[] };
  warnings: string;
}

type AIFormDraft = {
  query: string;
  environments: string[];
  identification?: Identification;
  profile?: Profile;
  imageProblems: string[];
  discardedImages: string[];
};

class AIPlants extends LitElement {
  static properties = {
    categoryRecords: { attribute: false },
    api: { attribute: false },
    draftKey: { attribute: false },
    hass: { attribute: false },
    language: {},
    environments: { state: true },
    imageProblems: { state: true },
    editing: { state: true },
    fieldEdits: { state: true },
    busy: { state: true },
    saving: { state: true },
    preparing: { state: true },
    progress: { state: true },
    imageWork: { state: true },
    imageErrors: { state: true },
    identification: { state: true },
    profile: { state: true },
    error: { state: true },
    images: { state: true },
    query: { state: true },
    config: { state: true },
  };
  static styles = [
    styles,
    css`
      :host {
        min-height: 0;
      }
    `,
  ];
  api?: PlannerApi;
  draftKey = "";
  hass?: Hass;
  language: Language = "de";
  private environments = ["outdoors", "greenhouse", "cold_frame", "indoors"];
  private imageProblems: string[] = [];
  private discardedImages: string[] = [];
  private editing = false;
  private fieldEdits = new Set<string>();
  private busy = false;
  private saving = false;
  private preparing = false;
  private progress?: AiProgress;
  private progressGeneration = 0;
  private stopProgress?: () => Promise<void>;
  private imageWork?: { kind: string; current: number; total: number };
  private imageErrors: Record<string, string> = {};
  private query = "";
  private error = "";
  private identification?: Identification;
  private profile?: Profile;
  categoryRecords: Entity[] = [];
  private config?: Record<string, string>;
  private images: { plant?: string; pruning: Record<string, string> } = {
    pruning: {},
  };
  private tr(a: string, b: string) {
    return phrase(this.language, a, b);
  }
  private async run(
    task: () => Promise<void>,
    imageKind?: string,
    saving = false,
  ) {
    if (this.busy) return;
    this.busy = true;
    this.saving = saving;
    this.error = "";
    if (imageKind) this.imageErrors = { ...this.imageErrors, [imageKind]: "" };
    try {
      await task();
    } catch (e) {
      const message = aiFailure(e, this.language);
      if (imageKind)
        this.imageErrors = { ...this.imageErrors, [imageKind]: message };
      else this.error = message;
    } finally {
      this.busy = false;
      this.saving = false;
    }
  }
  protected updated(changed: PropertyValues): void {
    if (changed.has("draftKey")) {
      const saved = readFormDraft<AIFormDraft>(this.draftKey);
      if (
        saved &&
        typeof saved.query === "string" &&
        Array.isArray(saved.environments)
      ) {
        this.query = saved.query;
        this.environments = saved.environments;
        this.identification = saved.identification;
        this.profile = saved.profile;
        this.imageProblems = saved.imageProblems ?? [];
        this.discardedImages = saved.discardedImages ?? [];
        void this.open().catch(() => undefined);
        return;
      }
    }
    if (!this.renderRoot.querySelector<HTMLDialogElement>("dialog")?.open)
      return;
    const draft: AIFormDraft = {
      query: this.query,
      environments: this.environments,
      identification: this.identification,
      profile: this.profile,
      imageProblems: [
        ...new Set([
          ...this.imageProblems,
          ...(this.images.plant ? ["plant"] : []),
          ...Object.keys(this.images.pruning).map((key) => `prune:${key}`),
        ]),
      ],
      discardedImages: this.discardedImages,
    };
    storeFormDraft(this.draftKey, draft);
  }

  private async open() {
    this.renderRoot.querySelector<HTMLDialogElement>("dialog")?.showModal();
    await this.run(async () => {
      this.config = await this.api!.command("ai_config");
    });
  }
  private async identify() {
    await this.run(async () => {
      this.profile = undefined;
      this.identification = undefined;
      this.images = { pruning: {} };
      this.imageErrors = {};
      this.imageProblems = [];
      this.discardedImages = [];
      this.editing = false;
      const identified = await this.api!.command<Identification>(
        "ai_identify",
        { query: this.query, language: this.language },
      );
      this.identification = identified;
      this.fieldEdits = new Set();
    });
  }
  private async prepare(candidate: number) {
    const api = this.api!,
      generation = ++this.progressGeneration;
    this.preparing = true;
    this.progress = undefined;
    await this.updateComplete;
    this.renderRoot
      .querySelector("[data-ai-progress]")
      ?.scrollIntoView({ block: "nearest" });
    try {
      this.stopProgress = await api.subscribeAiProgress?.(
        this.identification!.token,
        (value) => {
          if (
            generation === this.progressGeneration &&
            this.preparing &&
            this.api === api &&
            Number.isInteger(value.step) &&
            Number.isInteger(value.total) &&
            value.step >= 1 &&
            value.step <= value.total &&
            value.total <= 8
          )
            this.progress = value;
        },
      );
      if (
        generation !== this.progressGeneration ||
        !this.isConnected ||
        this.api !== api
      )
        return;
      const profile = await api.command<Profile>("ai_prepare", {
        token: this.identification!.token,
        candidate,
        environments: this.environments,
      });
      if (
        generation === this.progressGeneration &&
        this.isConnected &&
        this.api === api
      )
        this.profile = profile;
    } finally {
      this.preparing = false;
      this.progressGeneration++;
      await this.stopProgress?.().catch(() => undefined);
      this.stopProgress = undefined;
    }
  }
  disconnectedCallback(): void {
    this.progressGeneration++;
    void this.stopProgress?.().catch(() => undefined);
    this.stopProgress = undefined;
    super.disconnectedCallback();
  }
  private preparationText(): string {
    const progress = this.progress;
    if (!progress)
      return this.tr(
        "Vorbereitung wird gestartet. Bitte warten …",
        "Starting preparation. Please wait …",
      );
    const labels: Record<string, string> = {
      catalog: this.tr(
        "Vorhandene Pflanzen prüfen",
        "Checking existing plants",
      ),
      profile: this.tr(
        "Pflanzensteckbrief vorbereiten",
        "Preparing plant profile",
      ),
      periods: this.tr(
        "Tätigkeitszeiträume vorbereiten",
        "Preparing activity periods",
      ),
      neighbors: this.tr(
        "Gute und schlechte Nachbarn prüfen",
        "Reviewing good and bad neighbors",
      ),
      validate: this.tr(
        "Vorschlag abschließend prüfen",
        "Validating the completed proposal",
      ),
    };
    const environment = progress.environment
      ? ` – ${label(this.language, progress.environment)}`
      : "";
    const correction = progress.correction
      ? this.tr(
          " – Angaben werden geprüft und korrigiert",
          " – Reviewing and correcting details",
        )
      : "";
    return `${this.tr("Schritt", "Step")} ${progress.step} ${this.tr("von", "of")} ${progress.total}: ${labels[progress.phase] || ""}${environment}${correction}`;
  }
  private async generateImage(kind: string, index?: number) {
    if (this.busy) return;
    this.imageWork = { kind, current: 1, total: 1 };
    try {
      await this.run(() => this.performImage(kind, index), kind);
    } finally {
      this.imageWork = undefined;
    }
  }
  private async generatePruningImages() {
    if (this.busy || !this.profile || !this.config?.ai_image_entity) return;
    const indices = this.profile.windows.flatMap((w, index) =>
      w.activity === "prune" && !this.images.pruning[String(index)]
        ? [index]
        : [],
    );
    if (!indices.length) return;
    this.imageProblems = [
      ...new Set([
        ...this.imageProblems,
        ...indices.map((index) => `prune:${index}`),
      ]),
    ];
    try {
      await this.run(async () => {
        for (const [position, index] of indices.entries()) {
          this.imageWork = {
            kind: "prune",
            current: position + 1,
            total: indices.length,
          };
          await this.performImage("prune", index);
        }
      }, "prune");
    } finally {
      this.imageWork = undefined;
    }
  }
  private async performImage(kind: string, index?: number) {
    const target = kind === "plant" ? "plant" : `prune:${index}`;
    this.imageProblems = [...new Set([...this.imageProblems, target])];
    this.discardedImages = this.discardedImages.filter((k) => k !== target);
    const result = await this.api!.command<{ url: string }>("ai_image", {
      token: this.profile!.token,
      kind,
      profile: this.reviewed(),
      ...(index === undefined ? {} : { index }),
    });
    if (
      !["/api/", "/media/", "/ai_task/"].some((prefix) =>
        result.url.startsWith(prefix),
      )
    )
      throw new Error("Invalid image URL");
    const response = await this.api!.fetchImage(result.url, this.hass!);
    if (!response.ok) throw new Error("Image download failed");
    const blob = await response.blob();
    const preview = await imagePreview(
      new File([blob], "ai-image.png", { type: blob.type }),
      kind === "plant" ? "photo" : "pruning",
    );
    this.images =
      kind === "plant"
        ? { ...this.images, plant: preview }
        : {
            ...this.images,
            pruning: { ...this.images.pruning, [String(index)]: preview },
          };
    this.imageProblems = this.imageProblems.filter((k) => k !== target);
  }
  private discardImage(target: string) {
    this.discardedImages = [...new Set([...this.discardedImages, target])];
    this.imageProblems = this.imageProblems.filter((v) => v !== target);
    const kind = target === "plant" ? "plant" : "prune";
    if (
      !this.imageProblems.some((v) =>
        kind === "plant" ? v === "plant" : v.startsWith("prune:"),
      )
    )
      this.imageErrors = { ...this.imageErrors, [kind]: "" };
    if (target === "plant") this.images = { ...this.images, plant: undefined };
    else {
      const pruning = { ...this.images.pruning };
      delete pruning[target.split(":")[1]!];
      this.images = { ...this.images, pruning };
    }
  }
  private updateNeighbors(kind: "good" | "bad", value: string) {
    this.profile = {
      ...this.profile!,
      neighbors: {
        ...this.profile!.neighbors,
        [kind]: value
          .split("\n")
          .map((v) => v.trim())
          .filter(Boolean),
      },
    };
  }
  private reviewed() {
    const p = this.profile!;
    return {
      plant: p.plant,
      windows: p.windows,
      neighbors: p.neighbors,
      warnings: aiReviewText(p.warnings, this.language),
    };
  }
  private updateField(
    key: string,
    value: string | number | boolean | undefined,
    index?: number,
  ) {
    const p = structuredClone(this.profile!);
    const data = index === undefined ? p.plant : p.windows[index]!;
    if (value === undefined) delete data[key];
    else data[key] = value;
    this.profile = p;
    if (index !== undefined && key === "notes") {
      const pruning = { ...this.images.pruning };
      delete pruning[String(index)];
      if (this.images.pruning[String(index)])
        this.imageProblems = [
          ...new Set([...this.imageProblems, `prune:${index}`]),
        ];
      this.images = { ...this.images, pruning };
    }
  }
  private values(data: Data, index?: number) {
    const groups =
      index === undefined
        ? ([
            [
              this.tr("Pflanze", "Plant"),
              ["name", "botanical_name", "family", "category", "description"],
            ],
            [
              this.tr("Standort & Pflege", "Site & care"),
              [
                "site",
                "light",
                "water",
                "frost",
                "frost_sensitive",
                "care",
                "notes",
              ],
            ],
            [
              this.tr("Keimung", "Germination"),
              [
                "germination_min_c",
                "germination_optimal_min_c",
                "germination_optimal_max_c",
                "germination_max_c",
                "germination_days_min",
                "germination_days_max",
              ],
            ],
            [this.tr("Saattiefe", "Sowing depth"), ["depth_cm"]],
            [
              this.tr("Pflanz- & Reihenabstand", "Plant & row spacing"),
              ["spacing_cm", "row_spacing_cm"],
            ],
            [
              this.tr("Kulturdauer", "Time to first harvest"),
              ["duration_days_min", "duration_days_max"],
            ],
            [this.tr("Quellen", "Sources"), ["source", "source_url"]],
          ] as const)
        : ([
            [
              this.tr("Tätigkeit & Umgebung", "Activity & environment"),
              ["activity", "environment", "method"],
            ],
            [
              this.tr("Zeitraum", "Period"),
              ["start_month", "start_day", "end_month", "end_day"],
            ],
            [
              this.tr("Hinweise", "Guidance"),
              ["notes", "regional_notes", "source", "source_url"],
            ],
          ] as const);
    return html`${groups.map(
      ([heading, keys]) =>
        html`<section>
          ${heading ? html`<h4>${heading}</h4>` : nothing}
          <div class="form-grid">
            ${keys
              .filter((key) => data[key] !== null && data[key] !== undefined)
              .map((key) => {
                const value = data[key]!;
                const title = label(this.language, key);
                const fieldId = `${index ?? "plant"}:${key}`;
                const readonly = [
                  "botanical_name",
                  "activity",
                  "environment",
                  "method",
                ].includes(key);
                const editing =
                  !readonly && (this.editing || this.fieldEdits.has(fieldId));
                const toggle = () => {
                  const fields = new Set(this.fieldEdits);
                  fields.has(fieldId)
                    ? fields.delete(fieldId)
                    : fields.add(fieldId);
                  this.fieldEdits = fields;
                };
                let input;
                if (typeof value === "boolean")
                  input = html`<input
                    aria-label=${title}
                    type="checkbox"
                    .checked=${value}
                    ?disabled=${this.busy}
                    @change=${(e: Event) => this.updateField(key, (e.target as HTMLInputElement).checked, index)}
                  />`;
                else if (typeof value === "number")
                  input = html`<input
                    aria-label=${title}
                    type="number"
                    step=${key.includes("day") || key.includes("month") ? "1" : "any"}
                    .value=${String(value)}
                    ?disabled=${this.busy}
                    @change=${(e: Event) => {
                      const v = (e.target as HTMLInputElement).value;
                      this.updateField(
                        key,
                        v === "" ? undefined : Number(v),
                        index,
                      );
                    }}
                  />`;
                else if (key === "category")
                  input = html`<select
                    aria-label=${title}
                    .value=${String(value)}
                    ?disabled=${this.busy}
                    @change=${(e: Event) => this.updateField(key, (e.target as HTMLSelectElement).value, index)}
                  >
                    ${alphabeticalOptions(
                      html`
                        <option value=""></option>
                        ${categoryOptions(this.categoryRecords, this.language).map((v) => html`<option value=${v.value} ?selected=${value === v.value}>${v.label}</option>`)}
                      `,
                      this.language,
                    )}
                  </select>`;
                else if (
                  ["name", "family", "source", "source_url"].includes(key)
                )
                  input = html`<input
                    type="text"
                    aria-label=${title}
                    .value=${String(value)}
                    ?disabled=${this.busy}
                    @change=${(e: Event) => this.updateField(key, (e.target as HTMLInputElement).value, index)}
                  />`;
                else
                  input = html`<textarea
                    aria-label=${title}
                    rows="3"
                    .value=${String(value)}
                    ?disabled=${this.busy}
                    @change=${(e: Event) => this.updateField(key, (e.target as HTMLTextAreaElement).value, index)}
                  ></textarea>`;
                return html`<div
                  style="min-width:0;padding:10px;border-bottom:1px solid var(--divider-color)"
                >
                  <div
                    style="display:flex;align-items:center;justify-content:space-between;gap:8px"
                  >
                    <strong>${title}</strong
                    >${!readonly ? html`<button type="button" aria-label=${`${this.tr("Bearbeiten", "Edit")}: ${title}`} ?disabled=${this.busy} @click=${toggle}>${this.fieldEdits.has(fieldId) ? "✓" : "✎"}</button>` : nothing}
                  </div>
                  ${editing ? input : html`<p style="margin:8px 0;white-space:pre-wrap;overflow-wrap:anywhere">${typeof value === "boolean" ? (value ? this.tr("Ja", "Yes") : this.tr("Nein", "No")) : key === "category" ? categoryLabel(String(value), this.categoryRecords, this.language) : ["activity", "environment", "method"].includes(key) ? label(this.language, String(value)) : String(value)}</p>`}
                </div>`;
              })}
          </div>
        </section>`,
    )}`;
  }
  protected render() {
    const p = this.profile;
    return html`<button
        aria-label=${this.tr("Pflanze mit KI vorbereiten", "Prepare plant with AI")}
        style="margin-bottom:16px"
        @click=${this.open}
      >
        ✧ ${this.tr("Pflanze mit KI vorbereiten", "Prepare plant with AI")}
      </button>
      <dialog
        @close=${() => storeFormDraft(this.draftKey)}
        aria-label=${this.tr("Pflanze mit KI vorbereiten", "Prepare plant with AI")}
        @cancel=${(e: Event) => {
          if (this.busy) e.preventDefault();
        }}
        style="width:min(900px, calc(100vw - 24px));max-height:90dvh"
      >
        <div class="dialog-head">
          <h2>
            ${this.tr("Pflanze mit KI vorbereiten", "Prepare plant with AI")}
          </h2>
          <button
            ?disabled=${this.busy}
            aria-label=${this.tr("Schließen", "Close")}
            @click=${() => this.renderRoot.querySelector<HTMLDialogElement>("dialog")?.close()}
          >
            ×
          </button>
        </div>
        <div class="dialog-body">
          <garden-tour topic="aiPlant" .language=${this.language}></garden-tour>
          <p class="notice">
            ${this.tr("Die KI liefert einen Vorschlag. Prüfe Pflanzenart, regionale Zeiträume, Nachbarn und Schnittanleitungen vor dem Speichern. Unpassende Angaben bleiben leer. API-Aufrufe können Kosten verursachen.", "AI creates a suggestion. Review species, regional periods, neighbors and pruning guidance before saving. Irrelevant fields remain empty. API calls may incur costs.")}
          </p>
          ${
            this.config
              ? html`<p>
                    ${this.config.region_country} ·
                    ${this.config.region_postal_code}
                    ${this.config.region_locality} ·
                    ${this.config.region_subdivision}
                  </p>
                  ${!this.config.ai_entity || !this.config.region_country || !this.config.region_locality ? html`<p class="notice">${this.tr("Bitte zuerst unter Einstellungen → KI-Pflanzenanlage & Gartenregion eine KI-Aufgabe, Land und Ort speichern. Dort findest du über ⓘ auch die Einrichtungsanleitung. Ein Administrator muss diese Einstellungen vornehmen.", "First save an AI task, country and locality in Settings → AI plant creation & garden region. The ⓘ help explains setup. An administrator must configure these settings.")}</p>` : nothing}`
              : nothing
          }
          <fieldset
            ?disabled=${this.busy || !!this.profile}
            style="border:0;padding:0;margin:16px 0"
          >
            <legend>
              ${this.tr("Anbaubedingungen für diese Pflanze", "Growing environments for this plant")}
            </legend>
            <div class="form-grid">
              ${[
                ["outdoors", this.tr("Freiland", "Outdoors")],
                ["greenhouse", this.tr("Gewächshaus", "Greenhouse")],
                ["cold_frame", this.tr("Frühbeet", "Cold frame")],
                ["indoors", this.tr("Vorziehen", "Starting indoors")],
              ].map(
                ([key, title]) =>
                  html`<label class="check"
                    ><input
                      type="checkbox"
                      .checked=${this.environments.includes(key!)}
                      @change=${(e: Event) => {
                        this.environments = (e.target as HTMLInputElement)
                          .checked
                          ? [...this.environments, key!]
                          : this.environments.filter((v) => v !== key);
                      }}
                    />${title}</label
                  >`,
              )}
            </div>
          </fieldset>
          <form
            @submit=${(e: SubmitEvent) => {
              e.preventDefault();
              void this.identify();
            }}
          >
            <label
              >${this.tr("Pflanzenname", "Plant name")}<input
                minlength="2"
                maxlength="120"
                required
                ?disabled=${this.busy}
                .value=${this.query}
                @input=${(e: Event) => {
                  this.query = (e.target as HTMLInputElement).value;
                }}
                placeholder=${this.tr("z. B. Schnittknoblauch", "e.g. garlic chives")} /></label
            ><button
              style="margin-top:12px"
              ?disabled=${this.busy || !this.environments.length || !this.config?.ai_entity || !this.config?.region_country || !this.config?.region_locality}
            >
              ${this.tr("Pflanze suchen", "Find plant")}
            </button>
          </form>

          ${this.error ? html`<p role="alert" class="notice error">${this.error}</p>` : nothing}
          ${
            this.identification && (!p || this.preparing)
              ? html`<p>${this.identification.message}</p>
                  <p class="notice">
                    <strong
                      >${this.tr("Bitte die gewünschte Pflanze anklicken – auch bei nur einem Treffer. Erst danach werden die Pflanzendaten vorbereitet (API-Kosten). Bilder werden nur auf deinen gesonderten Klick erzeugt.", "Click the plant you want, even for a single match. Only then will plant data be prepared (API costs). Images are generated only on a separate click.")}</strong
                    >
                  </p>
                  ${this.identification.candidates.map((c, i) => html`<button style="display:block;width:100%;margin:8px 0;text-align:left;white-space:normal" ?disabled=${this.busy} @click=${() => this.run(() => this.prepare(i))}><strong>→ ${c.name}</strong> (${c.botanical_name}) — ${c.description}</button>`)}`
              : nothing
          }
          ${this.busy ? html`<p data-ai-progress role="status" aria-live="polite" class="notice">${this.imageWork ? this.tr("Bilder werden erzeugt und für die Speicherung vorbereitet. Bitte warten.", "Generating and preparing images for storage. Please wait.") : this.saving ? this.tr("Der geprüfte Vorschlag wird als Pflanze gespeichert. Bitte warten.", "Saving the reviewed suggestion as a plant. Please wait.") : this.preparing ? this.preparationText() : this.tr("Daten werden geladen …", "Loading data …")}</p>` : nothing}
          ${
            this.imageProblems.length && !this.busy
              ? html`<p class="notice" role="status">
                    ${this.busy ? this.tr("Bild wird erzeugt und für die Speicherung vorbereitet. Bitte warten.", "Generating and preparing image for storage. Please wait.") : this.tr("Ein angefordertes Bild fehlt. Erneut erzeugen oder den Bildwunsch ausdrücklich verwerfen, bevor du speicherst.", "A requested image is missing. Retry or explicitly discard the image request before saving.")}
                  </p>
                  ${this.imageProblems.map(
                    (target) =>
                      html`<button
                        ?disabled=${this.busy}
                        @click=${() => this.discardImage(target)}
                      >
                        ${this.tr("Bildwunsch verwerfen", "Discard image request")}:
                        ${target === "plant" ? this.tr("Pflanzenbild", "Plant image") : this.tr("Schnittskizze", "Pruning diagram")}
                      </button>`,
                  )}`
              : nothing
          }
          ${
            p
              ? html`<h2>${p.plant.name}</h2>
                  <button
                    ?disabled=${this.busy}
                    @click=${() => {
                      this.editing = !this.editing;
                    }}
                  >
                    ${this.editing ? this.tr("Korrektur abschließen", "Finish corrections") : this.tr("Vorschlag vor dem Speichern korrigieren", "Correct suggestion before saving")}
                  </button>
                  <p><em>${p.plant.botanical_name}</em></p>
                  ${this.values(p.plant)}
                  <h3>${this.tr("Bilder (optional)", "Images (optional)")}</h3>
                  ${this.imageWork?.kind === "prune" ? html`<p class="notice" role="status">${this.tr("Bitte noch etwas Geduld: Die Rückschnitt-Skizzen werden gerade erstellt. Sobald alle Bilder fertig sind, kannst du das Pflanzenbild erzeugen.", "Please wait: pruning diagrams are still being generated. You can generate the plant image once all diagrams are ready.")}</p>` : nothing}
                  ${
                    this.images.plant
                      ? html`<img
                            role="button"
                            tabindex="0"
                            style="width:180px;max-width:100%;border-radius:16px"
                            src=${this.images.plant}
                            alt=${this.tr("Fotorealistisches KI-Pflanzenbild", "Photorealistic AI plant image")}
                          /><button
                            ?disabled=${this.busy}
                            @click=${() => {
                              this.discardImage("plant");
                            }}
                          >
                            ${this.tr("Bild verwerfen", "Discard image")}
                          </button>`
                      : nothing
                  }
                  <div
                    class="ai-image-actions"
                    style="display:grid;gap:8px;justify-items:start;max-width:100%"
                  >
                    <button
                      type="button"
                      style="max-width:100%;white-space:normal"
                      ?disabled=${this.busy || !this.config?.ai_image_entity}
                      @click=${() => this.generateImage("plant")}
                    >
                      ${this.tr("Pflanzenbild erzeugen (API-Kosten)", "Generate plant image (API costs)")}</button
                    >${this.imageWork?.kind === "plant" ? html`<p class="notice" role="status" aria-live="polite" data-image-status="plant" style="margin:0">${this.tr("Bild wird gerade erstellt …", "Image is being created …")}</p>` : nothing}${this.imageErrors.plant ? html`<p class="notice error" role="alert" data-image-error="plant" style="margin:0">${this.imageErrors.plant}</p>` : nothing}
                    <button
                      type="button"
                      style="max-width:100%;white-space:normal"
                      ?disabled=${this.busy || !this.config?.ai_image_entity || !p.windows.some((w, i) => w.activity === "prune" && !this.images.pruning[String(i)])}
                      @click=${() => this.generatePruningImages()}
                    >
                      ${this.tr("Rückschnittbild/-er erzeugen (API-Kosten)", "Generate pruning image(s) (API costs)")}</button
                    >${this.imageWork?.kind === "prune" ? html`<p class="notice" role="status" aria-live="polite" data-image-status="prune" style="margin:0">${this.tr("Bild wird gerade erstellt …", "Image is being created …")} ${this.imageWork.total > 1 ? phrase(this.language, "Bild {0} von {1}", "Image {0} of {1}", [this.imageWork.current, this.imageWork.total]) : ""}</p>` : nothing}${this.imageErrors.prune ? html`<p class="notice error" role="alert" data-image-error="prune" style="margin:0">${this.imageErrors.prune}</p>` : nothing}
                    <small class="muted"
                      >${this.tr("Beide Bildfunktionen sind optional. Rückschnittbilder werden nur auf Klick für die noch fehlenden Bilder der Rückschnitt-Tätigkeiten erstellt. Pro Bild können API-Kosten entstehen.", "Both image features are optional. Clicking generates missing images for pruning activities only. API costs may apply per image.")}</small
                    >
                    ${!p.windows.some((w) => w.activity === "prune") ? html`<small>${this.tr("Es sind keine Rückschnitt-Tätigkeiten vorhanden.", "There are no pruning activities.")}</small>` : nothing}
                  </div>
                  <h3>${this.tr("Tätigkeitszeiträume", "Activity periods")}</h3>
                  ${p.windows.some((w) => w.activity === "prune") && !this.config?.ai_image_entity ? html`<p class="notice">${this.tr("Für Rückschnittbilder bitte zuerst eine bildfähige AI Task in den Einstellungen auswählen.", "Select an image-capable AI Task in settings for pruning diagrams.")}</p>` : nothing}
                  ${p.windows.map(
                    (w, i) =>
                      html`<section class="panel" style="margin-bottom:12px">
                        <h4>
                          ${label(this.language, String(w.activity))} ·
                          ${w.start_day}.${w.start_month}. –
                          ${w.end_day}.${w.end_month}.
                        </h4>
                        <p style="white-space:pre-wrap">${w.notes}</p>
                        <details>
                          <summary>
                            ${this.tr("Alle Angaben anzeigen", "Show all fields")}
                          </summary>
                          ${this.values(w, i)}
                        </details>
                        ${
                          w.activity === "prune"
                            ? html`<p class="muted">
                                  ${this.tr("Schnittskizzen sind KI-Illustrationen. Schnittpositionen fachlich prüfen.", "Pruning diagrams are AI illustrations. Verify cut positions.")}
                                </p>
                                ${
                                  this.images.pruning[String(i)]
                                    ? html`<img
                                          role="button"
                                          tabindex="0"
                                          style="width:240px;max-width:100%"
                                          src=${this.images.pruning[String(i)]}
                                          alt=${this.tr("KI-Rückschnittskizze", "AI pruning diagram")}
                                        /><button
                                          ?disabled=${this.busy}
                                          @click=${() => {
                                            const pruning = {
                                              ...this.images.pruning,
                                            };
                                            delete pruning[String(i)];
                                            this.discardedImages = [
                                              ...new Set([
                                                ...this.discardedImages,
                                                `prune:${i}`,
                                              ]),
                                            ];
                                            this.images = {
                                              ...this.images,
                                              pruning,
                                            };
                                          }}
                                        >
                                          ${this.tr("Bild verwerfen", "Discard image")}
                                        </button>`
                                    : nothing
                                }<button
                                  ?disabled=${this.busy || !this.config?.ai_image_entity}
                                  @click=${() => this.generateImage("prune", i)}
                                >
                                  ${this.tr("Schnittskizze erzeugen (API-Kosten)", "Generate pruning diagram (API costs)")}
                                </button>`
                            : nothing
                        }
                      </section>`,
                  )}
                  <h3>${this.tr("Pflanzennachbarn", "Plant neighbors")}</h3>
                  ${(["good", "bad"] as const).map((kind) => {
                    const title =
                      kind === "good"
                        ? this.tr("Gute Nachbarn", "Good neighbors")
                        : this.tr("Schlechte Nachbarn", "Bad neighbors");
                    const key = `neighbors:${kind}`;
                    return html`<section>
                      <div style="display:flex;align-items:center;gap:12px">
                        <strong>${title}</strong
                        ><button
                          type="button"
                          aria-label=${`${this.tr("Bearbeiten", "Edit")}: ${title}`}
                          ?disabled=${this.busy}
                          @click=${() => {
                            const fields = new Set(this.fieldEdits);
                            fields.has(key)
                              ? fields.delete(key)
                              : fields.add(key);
                            this.fieldEdits = fields;
                          }}
                        >
                          ✎
                        </button>
                      </div>
                      ${this.editing || this.fieldEdits.has(key) ? html`<label>${title} (${this.tr("ein Name pro Zeile", "one name per line")})<textarea .value=${p.neighbors[kind].join("\n")} @change=${(e: Event) => this.updateNeighbors(kind, (e.target as HTMLTextAreaElement).value)}></textarea></label>` : html`<p>${p.neighbors[kind].join(", ") || "—"}</p>`}
                    </section>`;
                  })}
                  <p class="muted">
                    ${this.tr("Eindeutig passende Katalogeinträge werden gegenseitig verknüpft; weitere Namen werden als freie Nachbarn ergänzt.", "Unambiguous catalog matches are linked reciprocally; additional names are saved as external neighbors.")}
                  </p>
                  ${
                    p.warnings
                      ? html`<details class="notice">
                          <summary>
                            ${this.tr("KI-Prüfhinweise & Begründungen anzeigen", "Show AI review notes & reasoning")}
                          </summary>
                          <p>
                            ${this.tr("Hier stehen zusätzliche Hinweise zu Anbauumgebungen, Unsicherheiten und die Begründungen der Nachbar-Empfehlungen. Dies sind KI-Einschätzungen, keine unabhängig geprüften Nachweise. Beim Speichern werden diese Hinweise in den Pflanzennotizen aufbewahrt.", "These notes explain growing environments, uncertainties and neighbor recommendations. They are AI assessments, not independently verified evidence. They are retained in the plant notes when saved.")}
                          </p>
                          <p style="white-space:pre-wrap">
                            ${aiReviewText(p.warnings, this.language)}
                          </p>
                        </details>`
                      : nothing
                  }`
              : nothing
          }
        </div>
        <div class="dialog-foot">
          <button
            ?disabled=${this.busy}
            @click=${() => this.renderRoot.querySelector<HTMLDialogElement>("dialog")?.close()}
          >
            ${this.tr("Abbrechen", "Cancel")}</button
          >${
            p
              ? html`<button
                  class="primary"
                  ?disabled=${this.busy || this.imageProblems.length > 0}
                  @click=${() =>
                    this.run(
                      async () => {
                        await this.api!.command("ai_commit", {
                          token: p.token,
                          confirm: true,
                          discard_images: this.discardedImages,
                          profile: this.reviewed(),
                          images: {
                            ...(this.images.plant
                              ? { plant: this.images.plant }
                              : {}),
                            pruning: this.images.pruning,
                          },
                        });
                        this.profile = undefined;
                        this.identification = undefined;
                        this.images = { pruning: {} };
                        this.renderRoot
                          .querySelector<HTMLDialogElement>("dialog")
                          ?.close();
                        this.dispatchEvent(
                          new CustomEvent("planner-changed", {
                            bubbles: true,
                            composed: true,
                          }),
                        );
                      },
                      undefined,
                      true,
                    )}
                >
                  ${this.tr("Geprüften Vorschlag als Pflanze anlegen", "Create plant from reviewed suggestion")}
                </button>`
              : nothing
          }
        </div>
      </dialog>
      <garden-image-viewer .language=${this.language}></garden-image-viewer>`;
  }
}
if (!customElements.get("garden-ai-plants"))
  customElements.define("garden-ai-plants", AIPlants);
