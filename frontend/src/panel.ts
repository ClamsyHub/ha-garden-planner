import "./dashboard-card";
import "./tours";
import { alphabeticalOptions } from "./select-options";
import { categoryLabel, categoryOptions } from "./categories";
import {
  languageNames,
  languages,
  resolveLanguage,
  dateLocale,
} from "./languages";
import {
  recommendedRange,
  temperatureReading,
  temperatureSensors,
} from "./temperature";
import type {
  Capabilities,
  HostSettings,
  SettingsResponse,
  NotificationRoute,
  PersonalReminders,
  WeatherResponse,
} from "./types";
import {
  LitElement,
  html,
  svg,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import { repeat } from "lit/directives/repeat.js";
import { live } from "lit/directives/live.js";
import { guard } from "lit/directives/guard.js";
import "./journal-photo";
import { ImageViewer } from "./image-viewer";
import "./ai-plants";
import "./ai-settings";
import { BedPlanner } from "./bed-plan";
import { harvestRows, type HarvestBy } from "./harvest";
import { imagePreview, isImage } from "./image";
import { aiFailure } from "./ai-feedback";
import { PlannerApi } from "./api";
import {
  activeInMonth,
  addDays,
  cultureEvents,
  cultureStatus,
  formatDate,
  taskDateLabel,
  monthLabel,
  monthSegments,
  nextDay,
  sowingDate,
  todayInZone,
  weekDays,
  windowLabel,
  windowWeekSegments,
} from "./dates";
import { fieldsFor, formData, initialData } from "./fields";
import { csvZip, download, MAX_BYTES, readCsvZip } from "./files";
import { errorText, label, t, phrase } from "./i18n";
import {
  importChecksum,
  importPause,
  newImportRequest,
  retryableImportError,
  retryImport,
} from "./import-transfer";
import { styles } from "./styles";
import {
  emptyTables,
  TABLES,
  text,
  type Data,
  type Entity,
  type Field,
  type Hass,
  type ImportPlan,
  type Json,
  type Language,
  type Page,
  type Table,
  type Tables,
} from "./types";

type Editor = { table: Table; record?: Entity; draft: Data };
type RecordRef = Pick<Entity, "id" | "revision">;
type FormDrafts = {
  editor?: { table: Table; record?: RecordRef; data: Data };
  postpone?: { task: RecordRef; date: string };
  neighbors?: {
    plant: RecordRef;
    good: string[];
    bad: string[];
    goodNames: string;
    badNames: string;
  };
  seed?: { id: string; state: string; revision: number }[];
  settings?: { base: HostSettings; data: HostSettings };
};
const recordRef = ({ id, revision }: Entity): RecordRef => ({ id, revision });
type ReminderChange = { plant_id: string; activity: string; enabled: boolean };
type Selection = { kind: "plant" | "culture" | "window"; id: string };
type BackupDetails = { name: string; created_at?: string; size_bytes?: number };
type ImportDecision = "keep" | "incoming";
type Reviewed = {
  plan: ImportPlan;
  originalPlan?: ImportPlan;
  resolutions?: Record<string, ImportDecision>;
  conflictPage?: number;
  payload?: unknown;
  format?: "json" | "csv";
  backup?: string;
  upload?: string;
};
const maxJsonImportBytes = 256 * 1024 * 1024;
const importChunkBytes = 1536 * 1024;
const pages: Page[] = [
  "overview",
  "calendar",
  "bedplan",
  "plants",
  "cultures",
  "history",
  "locations",
  "reminders",
  "neighbors",
  "seeds",
  "settings",
];
const activities = [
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
const paths: Record<string, string> = {
  temperature: "M9 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0M12 8v10",
  clock: "M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  ruler: "M3 7l4-4 14 14-4 4zM7 7l2-2M10 10l2-2M13 13l2-2",
  camera: "M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  harvest: "M6 10h12l2 11H4zM9 10V7a3 3 0 0 1 6 0v3",
  menu: "M3 6h18M3 12h18M3 18h18",
  overview: "M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
  calendar: "M4 5h16v16H4zM8 2v6m8-6v6M4 10h16",
  bedplan: "M3 3h18v18H3zM3 9h18M9 9v12M15 3v6M9 15h12",
  plants: "M12 21V10M12 15C3 15 3 6 3 6s9-1 9 9zm0-5c0-8 9-8 9-8s1 9-9 8z",
  cultures:
    "M5 20h14l2-10H3zM12 10V4m0 4C6 8 6 3 6 3s6 0 6 5zm0-2c0-5 6-5 6-5s0 5-6 5z",
  history: "M3 11a9 9 0 1 1 2 7M3 4v7h7m2-4v6l4 2",
  neighbors:
    "M4 20V8m16 12V8M4 10c0-6 8-6 8 0M12 10c0-6 8-6 8 0M8 20v-6m8 6v-6M2 20h20",
  seeds: "M4 5h16v16H4zM8 2v6m8-6v6M8 12h8M8 16h5",
  reminders: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4",
  locations: "M3 3l6 3 6-3 6 3v15l-6-3-6 3-6-3zm6 3v15m6-18v15",
  settings:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0-6v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2",
  edit: "M4 20h4L20 8l-4-4L4 16v4ZM14 6l4 4",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M6 18 18 6",
  arrow: "M9 5l7 7-7 7",
  refresh: "M20 7a9 9 0 1 0 1 8M20 2v5h-5",
  check: "M4 12l5 5L20 6",
};
function icon(name: string): TemplateResult {
  return svg`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${paths[name] ?? paths.plants!}></path></svg>`;
}
function preference(): string {
  try {
    return localStorage.getItem("garden-planner-language") ?? "";
  } catch {
    return "";
  }
}

const settingsSections = [
  "appearance",
  "plantCategories",
  "dataManagement",
  "integrationSettings",
  "tours",
] as const;
type SettingsSection = (typeof settingsSections)[number];

const fontSizeMin = 50;
const fontSizeMax = 200;
const fontSizeStep = 5;
const validFontSize = (size: number) =>
  size >= fontSizeMin &&
  size <= fontSizeMax &&
  (size - fontSizeMin) % fontSizeStep === 0;
const fontSizeKey = "garden-planner-font-size";

function readFontSize(): number {
  try {
    const saved = Number(localStorage.getItem(fontSizeKey));
    if (validFontSize(saved)) return saved;
  } catch {
    // Browser storage is optional.
  }
  return 100;
}

export class GardenPlannerPanel extends LitElement {
  static styles = styles;
  static properties = {
    hass: { attribute: false },
    narrow: { type: Boolean },
    embedded: { type: Boolean, reflect: true },
    initialPage: { attribute: false },
    dashboardBackPath: { attribute: false },
    monthlyHidden: { state: true },
    monthlyFilter: { state: true },
    monthlySaving: { state: true },
    reminderSaving: { state: true },
    personalReminders: { state: true },
    reminderQuery: { state: true },
    capabilities: { state: true },
    hostSettings: { state: true },
    hostDraft: { state: true },
    deliveries: { state: true },
    page: { state: true },
    tables: { state: true },
    loaded: { state: true },
    busy: { state: true },
    error: { state: true },
    toast: { state: true },
    languagePreference: { state: true },
    fontSize: { state: true },
    fontSizePreview: { state: true },
    settingsSection: { state: true },
    query: { state: true },
    category: { state: true },
    method: { state: true },
    sort: { state: true },
    showArchived: { state: true },
    calendarMode: { state: true },
    anchor: { state: true },
    calendarCategories: { state: true },
    calendarActivities: { state: true },
    selected: { state: true },
    editor: { state: true },
    sensorOpen: { state: true },
    sensorIndex: { state: true },
    sensorAbove: { state: true },
    sensorMaxHeight: { state: true },
    deleting: { state: true },
    completing: { state: true },
    neighborPlant: { state: true },
    neighborEditor: { state: true },
    neighborQuery: { state: true },
    seedDraft: { state: true },
    imageLoading: { state: true },
    editorAiLoading: { state: true },
    matrixQuery: { state: true },
    postponedTask: { state: true },
    postponeDate: { state: true },
    weather: { state: true },
    weatherLoading: { state: true },
    stockPlant: { state: true },
    cultureView: { state: true },
    gardenCulture: { state: true },
    harvestBy: { state: true },
    harvestYear: { state: true },
    harvestPlant: { state: true },
    harvestVariety: { state: true },
    harvestLocation: { state: true },
    seedSaving: { state: true },
    seedFailed: { state: true },
    seedFlight: { state: true },
    cultureScope: { state: true },
    historySuccessOnly: { state: true },
    seedQuery: { state: true },
    seedFilter: { state: true },
    reviewed: { state: true },
    importMode: { state: true },
    exportImages: { state: true },
    pendingImport: { state: true },
    importProgress: { state: true },
    applyingImport: { state: true },
    importError: { state: true },
    replaceConfirmed: { state: true },
    backups: { state: true },
    historyYear: { state: true },
    historyPlant: { state: true },
  };
  declare hass?: Hass;
  embedded = false;
  initialPage?: Page;
  dashboardBackPath = "";
  declare narrow: boolean;
  private monthlyHidden: string[] | null = null;
  private monthlyFilter: "all" | "visible" | "hidden" = "visible";
  private monthlySaving = new Set<string>();
  private monthlyGeneration = 0;
  private personalReminders: PersonalReminders | null = null;
  private reminderConfirmed: PersonalReminders | null = null;
  private reminderPending = new Map<string, ReminderChange>();
  private reminderFlush?: Promise<boolean>;
  private reminderTimer?: ReturnType<typeof setTimeout>;
  private reminderSaving = false;
  private reminderTasksDirty = false;
  private reminderTaskVersion = 0;
  private navigationGeneration = 0;
  private reminderQuery = "";
  private preferencesGeneration = 0;
  private capabilities: Capabilities | null = null;
  private hostSettings: SettingsResponse | null = null;
  private hostDraftRevision = 0;
  private hostDraft: HostSettings | null = null;
  private deliveries: { state: string; description: string; at: string }[] = [];
  private page: Page = "overview";
  private tables: Tables = emptyTables();
  private loaded = false;
  private busy = false;
  private error = "";
  private toast = "";
  private languagePreference = preference();
  private fontSize = readFontSize();
  private fontSizePreview = this.fontSize;
  private settingsSection: SettingsSection = "appearance";
  private query = "";
  private category = "";
  private method = "";
  private sort = "name";
  private showArchived = false;
  private calendarMode: "month" | "year" | "week" = "month";
  private anchor = "";
  private calendarCategories: string[] = [];
  private calendarActivities: string[] = [];
  private selected: Selection | null = null;
  private editor: Editor | null = null;
  private sensorOpen = false;
  private sensorIndex = -1;
  private sensorAbove = false;
  private sensorMaxHeight = 240;
  private completing: Entity | null = null;
  private neighborPlant = "";
  private neighborQuery = "";
  private neighborEditor: {
    plant: Entity;
    good: Set<string>;
    bad: Set<string>;
    goodNames: string;
    badNames: string;
  } | null = null;
  private postponedTask: Entity | null = null;
  private postponeDate = "";
  private weather?: WeatherResponse;
  private weatherLoading = false;
  private weatherTimer?: ReturnType<typeof setInterval>;
  private stockPlant = "";
  private cultureView: "list" | "garden" | "harvest" = "list";
  private gardenCulture = "";
  private harvestBy: HarvestBy = "plant";
  private harvestYear = "";
  private harvestPlant = "";
  private harvestVariety = "";
  private harvestLocation = "";
  private imageLoading = false;
  private editorAiLoading = false;
  private imageGeneration = 0;
  private matrixQuery = "";
  private cultureScope = "current";
  private historySuccessOnly = false;
  private layoutObserver?: ResizeObserver;
  private layoutNodes = new Set<Element>();
  private seedSaving = false;
  private seedFailed = false;
  private seedFlight = new Map<string, { state: string; revision: number }>();
  private seedFlush?: Promise<boolean>;
  private seedTimer?: ReturnType<typeof setTimeout>;
  private seedDraft = new Map<string, string>();
  private seedRevisions = new Map<string, number>();
  private seedQuery = "";
  private seedFilter = "";
  private deleting: { table: Table; record: Entity } | null = null;
  private reviewed: Reviewed | null = null;
  private applyingImport: [string, number, number] | null = null;
  private pendingImport: File | null = null;
  private importProgress: {
    sent: number;
    size: number;
    validation?: [string, number, number] | null;
    retry?: number;
  } | null = null;
  private importError = "";
  private importController?: AbortController;
  private uploadRequest?: string;
  private pendingArchive = false;
  private uploadId?: string;
  private importMode: "merge" | "replace" = "merge";
  private exportImages = false;
  private replaceConfirmed = false;
  private backups: BackupDetails[] = [];
  private historyYear = "";
  private historyPlant = "";
  private api?: PlannerApi;
  private unsubscribe?: () => Promise<void>;
  private boundConnection?: Hass["connection"];
  private boundUser = "";
  private connectionGeneration = 0;
  private loadGeneration = 0;
  private toastTimer?: ReturnType<typeof setTimeout>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private retryCount = 0;
  private subscribing = false;
  private reconnect = () => {
    this.retryCount = 0;
    void this.refresh();
  };
  private viewStorageKey = "";
  private pendingSelection: Selection | null = null;

  private pendingDrafts: FormDrafts = {};
  private pendingHostDraft?: FormDrafts["settings"];

  private editorDraftFields(draft: Data): Data {
    // Keep form values only. Image files can exceed the browser storage quota.
    return Object.fromEntries(
      Object.entries(draft).filter(
        ([key, value]) =>
          !["image_data", "pruning_images", "snapshot"].includes(key) &&
          (value === null ||
            ["string", "number", "boolean"].includes(typeof value)),
      ),
    );
  }

  private restoreView(user: string): void {
    this.page = this.embedded ? (this.initialPage ?? "overview") : "overview";
    this.pendingSelection = null;
    this.pendingDrafts = {};
    this.pendingHostDraft = undefined;
    this.settingsSection = "appearance";
    const path = location.pathname.replace(/\/+$/, "");
    const shortcut = new URLSearchParams(location.search).get("garden_page");
    const context = this.embedded
      ? [path, this.initialPage, shortcut]
      : ["sidebar"];
    this.viewStorageKey = user
      ? `garden-planner-view:${JSON.stringify([user, ...context])}`
      : "";
    if (!this.viewStorageKey) return;
    try {
      const saved = JSON.parse(
        sessionStorage.getItem(this.viewStorageKey) ?? "null",
      );
      const legacy = this.embedded
        ? null
        : (sessionStorage.getItem(
            `garden-planner-page:${user}:${location.pathname}`,
          ) ??
          sessionStorage.getItem(
            `garden-planner-page:${user}:/garden-planner`,
          ));
      const page = pages.find(
        (candidate) => candidate === (saved?.page ?? legacy),
      );
      if (page) this.page = page;
      this.stockPlant =
        typeof saved?.stockPlant === "string" ? saved.stockPlant : "";
      this.settingsSection =
        settingsSections.find(
          (section) => section === saved?.settingsSection,
        ) ?? "appearance";
      const selection = saved?.selection;
      if (
        ["plant", "culture", "window"].includes(selection?.kind) &&
        typeof selection.id === "string"
      )
        this.pendingSelection = selection;
      if (saved?.drafts && typeof saved.drafts === "object") {
        this.pendingDrafts = saved.drafts;
        this.pendingHostDraft = this.pendingDrafts.settings;
      } else if (saved?.plantDraft && typeof saved.plantDraft === "object") {
        this.pendingDrafts.editor = { table: "plants", data: saved.plantDraft };
      }
    } catch {
      // The view is still usable if session storage is disabled or corrupt.
    }
  }

  private formDrafts(): FormDrafts {
    const editor = this.editor;
    const neighbors = this.neighborEditor;
    const host = this.hostSettings?.settings;
    return {
      editor:
        editor && this.editable
          ? {
              table: editor.table,
              record: editor.record && recordRef(editor.record),
              data: this.editorDraftFields(editor.draft),
            }
          : undefined,
      postpone: this.postponedTask
        ? {
            task: recordRef(this.postponedTask),
            date: this.postponeDate,
          }
        : undefined,
      neighbors:
        neighbors && this.editable
          ? {
              plant: recordRef(neighbors.plant),
              good: [...neighbors.good],
              bad: [...neighbors.bad],
              goodNames: neighbors.goodNames,
              badNames: neighbors.badNames,
            }
          : undefined,
      seed: this.editable
        ? [
            ...new Map([
              ...this.seedFlight,
              ...Array.from(
                this.seedDraft,
                ([id, state]) =>
                  [
                    id,
                    {
                      state,
                      revision: this.seedRevisions.get(id) ?? 0,
                    },
                  ] as const,
              ),
            ]),
          ].map(([id, entry]) => ({ id, ...entry }))
        : undefined,
      settings:
        this.admin &&
        host &&
        this.hostDraft &&
        JSON.stringify(host) !== JSON.stringify(this.hostDraft)
          ? { base: host, data: this.hostDraft }
          : this.pendingHostDraft,
    };
  }

  private restoreFormDrafts(tables: Tables, capabilities: Capabilities): void {
    const drafts = this.pendingDrafts;
    this.pendingDrafts = {};
    const reopenRecord = (table: Table, ref: RecordRef): Entity | undefined => {
      const current = tables[table].find((record) => record.id === ref.id);
      if (!current || !Number.isInteger(ref.revision)) return;
      return { ...current, revision: ref.revision };
    };
    if (capabilities.can_edit && Array.isArray(drafts.seed)) {
      for (const change of drafts.seed) {
        const plant = tables.plants.find((record) => record.id === change.id);
        if (
          !plant ||
          !["unplanned", "available", "buy", "unneeded"].includes(
            change.state,
          ) ||
          !Number.isInteger(change.revision) ||
          change.revision < 1 ||
          (text(plant, "seed_state") || "unplanned") === change.state
        )
          continue;
        this.seedDraft.set(change.id, change.state);
        this.seedRevisions.set(change.id, change.revision);
      }
      if (this.seedDraft.size) this.seedFailed = true;
    }
    const editor = drafts.editor;
    if (
      editor &&
      capabilities.can_edit &&
      !this.editor &&
      TABLES.includes(editor.table) &&
      editor.data &&
      typeof editor.data === "object"
    ) {
      const record = editor.record && reopenRecord(editor.table, editor.record);
      if (!editor.record || record) {
        this.editor = {
          table: editor.table,
          record,
          draft: { ...record?.data, ...this.editorDraftFields(editor.data) },
        };
      }
    }
    const postpone = drafts.postpone;
    if (
      postpone?.task &&
      typeof postpone.date === "string" &&
      !this.postponedTask
    ) {
      const task = reopenRecord("tasks", postpone.task);
      if (
        task &&
        !task.data.completed &&
        (capabilities.can_edit || task.data.personal_generated)
      ) {
        this.postponedTask = task;
        this.postponeDate = postpone.date;
      }
    }
    const neighbors = drafts.neighbors;
    if (
      neighbors?.plant &&
      capabilities.can_edit &&
      !this.neighborEditor &&
      Array.isArray(neighbors.good) &&
      Array.isArray(neighbors.bad) &&
      typeof neighbors.goodNames === "string" &&
      typeof neighbors.badNames === "string"
    ) {
      const plant = reopenRecord("plants", neighbors.plant);
      if (plant)
        this.neighborEditor = {
          plant,
          good: new Set(neighbors.good),
          bad: new Set(neighbors.bad),
          goodNames: neighbors.goodNames,
          badNames: neighbors.badNames,
        };
    }
  }

  private rememberView(): void {
    if (!this.viewStorageKey || !this.capabilities) return;
    try {
      sessionStorage.setItem(
        this.viewStorageKey,
        JSON.stringify({
          page: this.page,
          settingsSection: this.settingsSection,
          stockPlant: this.stockPlant,
          selection: this.selected,
          drafts: this.formDrafts(),
        }),
      );
    } catch {
      // Session storage is optional.
    }
  }

  private get language(): Language {
    return resolveLanguage(
      this.languagePreference ||
        this.hass?.locale?.language ||
        this.hass?.language ||
        "de",
    );
  }
  private tr(key: string): string {
    return t(this.language, key);
  }
  private lab(value: string): string {
    return label(this.language, value);
  }
  private get timeZone(): string {
    return (
      this.hass?.config.time_zone ||
      Intl.DateTimeFormat().resolvedOptions().timeZone
    );
  }
  private get today(): string {
    return todayInZone(this.timeZone);
  }
  private get editable(): boolean {
    return this.capabilities?.can_edit ?? this.hass?.user?.is_admin === true;
  }
  private get admin(): boolean {
    return this.hass?.user?.is_admin === true;
  }
  private get plantList(): Entity[] {
    return this.tables.plants.filter((p) => !p.data.archived);
  }
  private get year(): number {
    return Number((this.anchor || this.today).slice(0, 4));
  }
  private get month(): number {
    return Number((this.anchor || this.today).slice(5, 7));
  }
  private get categories(): string[] {
    return categoryOptions(this.tables.plant_categories, this.language).map(
      (c) => c.value,
    );
  }
  private categoryLabel(value: string): string {
    return categoryLabel(value, this.tables.plant_categories, this.language);
  }
  private get categoryPlants(): Entity[] {
    return this.deleting?.table === "plant_categories"
      ? this.tables.plants.filter(
          (p) =>
            text(p, "category") ===
            text(this.deleting!.record, "category_value"),
        )
      : [];
  }

  private lastTrigger?: HTMLElement;
  private readonly dialogTriggers = new Map<string, HTMLElement>();
  private readonly rememberTrigger = (event: Event): void => {
    const trigger = event
      .composedPath()
      .find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement &&
          node.matches("button, input, select, a[href]"),
      );
    if (trigger) this.lastTrigger = trigger;
  };
  private readonly restoreDialogFocus = (event: Event): void => {
    if (!(event.target instanceof HTMLDialogElement)) return;
    const trigger = this.dialogTriggers.get(event.target.id);
    this.dialogTriggers.delete(event.target.id);
    queueMicrotask(() => {
      const activeDialogs = [
        ...this.renderRoot.querySelectorAll<HTMLDialogElement>("dialog[open]"),
      ];
      if (
        trigger?.isConnected &&
        (!activeDialogs.length || activeDialogs.at(-1)!.contains(trigger))
      ) {
        trigger.focus({ preventScroll: true });
      }
    });
  };

  private readonly dismissCalendarFilters = (event: Event): void => {
    const group = event
      .composedPath()
      .find(
        (node) =>
          node instanceof HTMLElement &&
          node.classList.contains("multi-filter"),
      );
    for (const details of this.renderRoot.querySelectorAll<HTMLDetailsElement>(
      ".multi-filter details[open]",
    )) {
      if (!(group instanceof HTMLElement) || !group.contains(details))
        details.open = false;
    }
  };
  private readonly closeCalendarFilters = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || this.renderRoot.querySelector("dialog[open]"))
      return;
    const details = [
      ...this.renderRoot.querySelectorAll<HTMLDetailsElement>(
        ".multi-filter details[open]",
      ),
    ];
    if (!details.length) return;
    const focused = details.find((item) =>
      event
        .composedPath()
        .some((node) => node instanceof Node && item.contains(node)),
    );
    details.forEach((item) => {
      item.open = false;
    });
    focused?.querySelector<HTMLElement>("summary")?.focus();
    event.preventDefault();
  };
  private readonly flushHiddenReminders = (): void => {
    if (document.visibilityState === "hidden") {
      void this.flushReminderChanges();
      void this.saveSeedInventory();
    }
  };
  private readonly confirmPendingReminders = (
    event: BeforeUnloadEvent,
  ): void => {
    if (this.reminderSaving || this.seedDraft.size || this.seedSaving) {
      event.preventDefault();
      event.returnValue = "";
    }
  };
  connectedCallback(): void {
    super.connectedCallback();
    this.weatherTimer = setInterval(
      () => {
        void this.loadWeather();
      },
      15 * 60 * 1000,
    );
    document.addEventListener("pointerdown", this.dismissCalendarFilters, true);
    document.addEventListener("keydown", this.closeCalendarFilters, true);
    document.addEventListener("visibilitychange", this.flushHiddenReminders);
    window.addEventListener("beforeunload", this.confirmPendingReminders);
    this.addEventListener("click", this.rememberTrigger, true);
    this.renderRoot.addEventListener("close", this.restoreDialogFocus, true);
    this.renderRoot.addEventListener(
      "scroll",
      this.positionSensorOptions,
      true,
    );
    window.addEventListener("resize", this.positionSensorOptions);
    window.visualViewport?.addEventListener(
      "resize",
      this.positionSensorOptions,
    );
    window.visualViewport?.addEventListener(
      "scroll",
      this.positionSensorOptions,
    );
    if (this.hass) void this.bind();
  }
  disconnectedCallback(): void {
    if (this.weatherTimer) clearInterval(this.weatherTimer);
    void this.flushReminderChanges();
    void this.saveSeedInventory();
    this.layoutObserver?.disconnect();
    this.layoutObserver = undefined;
    this.layoutNodes.clear();
    super.disconnectedCallback();
    document.removeEventListener(
      "pointerdown",
      this.dismissCalendarFilters,
      true,
    );
    document.removeEventListener("keydown", this.closeCalendarFilters, true);
    document.removeEventListener("visibilitychange", this.flushHiddenReminders);
    window.removeEventListener("beforeunload", this.confirmPendingReminders);
    this.removeEventListener("click", this.rememberTrigger, true);
    this.renderRoot.removeEventListener(
      "scroll",
      this.positionSensorOptions,
      true,
    );
    window.removeEventListener("resize", this.positionSensorOptions);
    window.visualViewport?.removeEventListener(
      "resize",
      this.positionSensorOptions,
    );
    window.visualViewport?.removeEventListener(
      "scroll",
      this.positionSensorOptions,
    );
    this.renderRoot.removeEventListener("close", this.restoreDialogFocus, true);
    this.api?.close();
    clearTimeout(this.retryTimer);
    this.connectionGeneration++;
    this.loadGeneration++;
    this.boundConnection?.removeEventListener?.("ready", this.reconnect);
    void this.unsubscribe?.().catch(() => undefined);
    this.unsubscribe = undefined;
    this.boundConnection = undefined;
    if (this.toastTimer) clearTimeout(this.toastTimer);
  }
  protected willUpdate(changed: PropertyValues): void {
    if (
      changed.has("hass") &&
      this.isConnected &&
      (this.hass?.connection !== this.boundConnection ||
        this.hass?.user?.id !== this.boundUser)
    )
      void this.bind();
    else if (changed.has("hass") && this.hass) {
      this.api?.updateHass(this.hass);
      if (
        (changed.get("hass") as Hass | undefined)?.connected === false &&
        this.hass.connected === true &&
        this.isConnected
      )
        this.reconnect();
    }
  }
  protected updated(changed: PropertyValues): void {
    if (changed.has("fontSize")) {
      this.style.setProperty("--gp-font-scale", String(this.fontSize / 100));
      this.toggleAttribute("large-text", this.fontSize > 100);
    }
    if (
      changed.has("page") ||
      changed.has("selected") ||
      changed.has("loaded") ||
      changed.has("editor") ||
      changed.has("postponedTask") ||
      changed.has("postponeDate") ||
      changed.has("stockPlant") ||
      changed.has("seedSaving") ||
      changed.has("seedFailed") ||
      changed.has("neighborEditor") ||
      changed.has("hostDraft") ||
      changed.has("settingsSection")
    )
      this.rememberView();
    this.observeOverviewLayout();
    this.setAttribute("lang", this.language);
    if (this.hass?.themes)
      this.toggleAttribute("dark", this.hass.themes.darkMode);
    this.syncDialog("detail-dialog", this.selected !== null);
    this.syncDialog("editor-dialog", this.editor !== null);
    this.syncDialog("delete-dialog", this.deleting !== null);
    this.syncDialog("complete-task-dialog", this.completing !== null);
    this.syncDialog("postpone-dialog", this.postponedTask !== null);
    this.syncDialog("neighbors-dialog", this.neighborEditor !== null);
    this.syncDialog("review-dialog", this.reviewed !== null);
  }
  private syncDialog(id: string, open: boolean): void {
    const dialog = this.renderRoot.querySelector<HTMLDialogElement>(`#${id}`);
    if (open && dialog && !dialog.open) {
      const previous = this.dialogTriggers.get(id);
      const trigger =
        (this.lastTrigger?.isConnected ? this.lastTrigger : undefined) ??
        (previous?.isConnected ? previous : undefined) ??
        this.shadowRoot?.activeElement ??
        this.ownerDocument.activeElement;
      if (trigger instanceof HTMLElement) this.dialogTriggers.set(id, trigger);
      dialog.showModal();
    }
    if (!open && dialog?.open) dialog.close();
  }
  private async bind(): Promise<void> {
    const previousUser = this.boundUser;
    const user = this.hass?.user?.id ?? "";
    const sameUser = !!user && user === previousUser;
    void this.flushReminderChanges();
    void this.saveSeedInventory();
    this.connectionGeneration++;
    clearTimeout(this.retryTimer);
    this.retryCount = 0;
    this.subscribing = false;
    this.loadGeneration++;
    this.boundConnection?.removeEventListener?.("ready", this.reconnect);
    void this.unsubscribe?.().catch(() => undefined);
    this.unsubscribe = undefined;
    this.api?.close();
    this.boundConnection = this.hass?.connection;
    this.boundUser = user;
    this.api = this.hass?.user ? new PlannerApi(this.hass) : undefined;
    if (sameUser) {
      this.busy = false;
    } else {
      this.renderRoot
        .querySelector<ImageViewer>("garden-image-viewer")
        ?.close();
      this.tables = emptyTables();
      this.monthlyHidden = null;
      this.monthlyFilter = "visible";
      this.monthlySaving = new Set();
      this.monthlyGeneration++;
      this.personalReminders = null;
      this.reminderConfirmed = null;
      this.reminderPending = new Map();
      this.reminderFlush = undefined;
      this.reminderSaving = false;
      this.reminderTasksDirty = false;
      this.reminderTaskVersion = 0;
      this.navigationGeneration++;
      this.preferencesGeneration++;
      this.capabilities = null;
      this.hostSettings = null;
      this.hostDraft = null;
      this.deliveries = [];
      this.loaded = false;
      this.selected = null;
      this.editor = null;
      this.deleting = null;
      this.completing = null;
      this.neighborEditor = null;
      this.neighborPlant = "";
      this.neighborQuery = "";
      this.resetSeeds();
      this.weather = undefined;
      this.weatherLoading = false;
      this.postponedTask = null;
      this.stockPlant = "";
      this.gardenCulture = "";
      this.cultureView = "list";
      this.harvestYear =
        this.harvestPlant =
        this.harvestVariety =
        this.harvestLocation =
          "";
      this.seedQuery = "";
      this.seedFilter = "";
      this.cultureScope = "current";
      this.historySuccessOnly = false;
      this.reviewed = null;
      this.importController?.abort();
      this.importController = undefined;
      this.pendingImport = this.importProgress = null;
      this.uploadRequest = this.uploadId = undefined;
      this.applyingImport = null;
      this.importError = "";
      this.backups = [];
      this.exportImages = false;
      this.lastTrigger = undefined;
      this.dialogTriggers.clear();
      this.error = "";
      this.toast = "";
      this.busy = false;
      if (this.toastTimer) clearTimeout(this.toastTimer);
      this.restoreView(user);
    }
    if (!this.api || !this.boundConnection) return;
    if (!this.anchor) this.anchor = this.today;
    this.boundConnection.addEventListener?.("ready", this.reconnect);
    await this.refresh();
  }
  private async subscribeToChanges(): Promise<void> {
    if (!this.api || this.unsubscribe || this.subscribing) return;
    const generation = this.connectionGeneration;
    this.subscribing = true;
    try {
      const unsubscribe = await this.api.subscribe(() => {
        void this.refresh();
      });
      if (generation !== this.connectionGeneration || !this.isConnected) {
        await unsubscribe();
        return;
      }
      this.unsubscribe = unsubscribe;
    } catch {
      if (generation === this.connectionGeneration && this.isConnected)
        this.scheduleRefresh();
    } finally {
      if (generation === this.connectionGeneration) this.subscribing = false;
    }
  }
  private refreshing?: Promise<void>;
  private refreshPending = false;
  private scheduleRefresh(): void {
    if (this.retryCount >= 4 || this.hass?.connection.connected === false)
      return;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(
      () => void this.refresh(),
      1000 * 2 ** this.retryCount++,
    );
  }
  private refresh(): Promise<void> {
    clearTimeout(this.retryTimer);
    this.refreshPending = true;
    if (!this.refreshing)
      this.refreshing = (async () => {
        do {
          this.refreshPending = false;
          await this.refreshOnce();
        } while (this.refreshPending && this.isConnected);
      })().finally(() => {
        this.refreshing = undefined;
      });
    return this.refreshing;
  }
  private async refreshOnce(): Promise<void> {
    if (!this.api) return;
    const generation = ++this.loadGeneration;
    try {
      const [tables, capabilities] = await Promise.all([
        this.api.load(),
        this.api.command<Capabilities>("capabilities"),
      ]);
      if (generation !== this.loadGeneration || !this.isConnected) return;
      this.tables = tables;
      this.capabilities = capabilities;
      if (this.pendingSelection) {
        const { kind, id } = this.pendingSelection;
        const table =
          kind === "plant"
            ? "plants"
            : kind === "culture"
              ? "cultivations"
              : "growing_windows";
        if (tables[table].some((record) => record.id === id))
          this.selected = this.pendingSelection;
        this.pendingSelection = null;
      }
      this.restoreFormDrafts(tables, capabilities);
      if (!capabilities.can_edit) {
        this.neighborEditor = null;
        if (this.postponedTask && !this.postponedTask.data.personal_generated)
          this.postponedTask = null;
        this.resetSeeds();
        if (this.completing && !this.completing.data.personal_generated)
          this.completing = null;
      }
      this.loaded = true;
      if (this.unsubscribe) this.retryCount = 0;
      void this.subscribeToChanges();
      if (
        this.page === "settings" &&
        this.admin &&
        this.hostSettings === null
      ) {
        void this.loadBackups();
        void this.loadHostSettings();
      }
      if (this.capabilities?.weather) void this.loadWeather();
      this.error = "";
      if (this.page === "overview") void this.loadMonthlyVisibility();
      if (this.page === "reminders") await this.loadPersonalReminders();
    } catch (error) {
      if (generation === this.loadGeneration) {
        const code =
          error && typeof error === "object" && "code" in error
            ? error.code
            : undefined;
        if (
          code === "not_loaded" ||
          this.hass?.connection.connected === false
        ) {
          this.scheduleRefresh();
          if (
            this.loaded ||
            this.retryCount < 4 ||
            this.hass?.connection.connected === false
          )
            return;
        }
        this.error = errorText(this.language, error);
        if (
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "unauthorized"
        ) {
          this.renderRoot
            .querySelector<ImageViewer>("garden-image-viewer")
            ?.close();
          this.pendingSelection = null;
          this.pendingDrafts = {};
          this.pendingHostDraft = undefined;
          this.api?.clearRecords();
          this.tables = emptyTables();
          this.monthlyHidden = null;
          this.monthlyGeneration++;
          this.personalReminders = null;
          this.completing = null;
          this.neighborEditor = null;
          this.resetSeeds();
          this.preferencesGeneration++;
          this.capabilities = null;
          this.selected = null;
          this.postponedTask = null;
          this.weather = undefined;
          this.editor = null;
          this.loaded = true;
        }
      }
    }
  }
  private announce(key: string): void {
    this.toast = this.tr(key);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toast = "";
    }, 4500);
  }
  private async action<T>(
    operation: string,
    parameters: Record<string, unknown>,
    success = "saved",
  ): Promise<T | undefined> {
    if (!this.api || this.busy) return;
    this.busy = true;
    this.error = "";
    const generation = this.connectionGeneration;
    try {
      const value = await this.api.command<T>(operation, parameters);
      if (generation !== this.connectionGeneration) return undefined;
      await this.refresh();
      if (generation !== this.connectionGeneration) return undefined;
      if (success) this.announce(success);
      return value;
    } catch (error) {
      if (generation === this.connectionGeneration)
        this.error = errorText(this.language, error);
      return undefined;
    } finally {
      if (generation === this.connectionGeneration) this.busy = false;
    }
  }
  private async navigate(page: Page): Promise<void> {
    if (this.page === "bedplan" && page !== "bedplan") {
      const bed =
        this.renderRoot.querySelector<BedPlanner>("garden-bed-planner");
      if (bed?.hasUnsavedChanges && !window.confirm(this.tr("discardBedPlan")))
        return;
      bed?.discardStoredDraft();
    }
    const navigation = ++this.navigationGeneration;
    const connection = this.connectionGeneration;
    if (
      this.page === "seeds" &&
      page !== "seeds" &&
      (this.seedDraft.size || this.seedSaving)
    ) {
      if (!(await this.saveSeedInventory())) return;
      if (
        connection !== this.connectionGeneration ||
        navigation !== this.navigationGeneration ||
        !this.isConnected
      )
        return;
    }
    if (this.page === "reminders" && page !== "reminders") {
      do {
        if (!(await this.flushReminderChanges())) return;
        if (
          connection !== this.connectionGeneration ||
          navigation !== this.navigationGeneration ||
          !this.isConnected
        )
          return;
        if (this.reminderTasksDirty && !(await this.refreshReminderTasks()))
          return;
      } while (
        this.reminderPending.size ||
        this.reminderSaving ||
        this.reminderTasksDirty
      );
    } else if (this.page === "reminders" && page === "reminders") return;
    if (
      connection !== this.connectionGeneration ||
      navigation !== this.navigationGeneration
    )
      return;
    this.page = page;
    if (page === "overview") void this.loadMonthlyVisibility();
    if (page === "cultures") {
      this.cultureScope = "current";
      this.cultureView = "list";
    }
    if (page === "history") this.historySuccessOnly = false;
    this.error = "";
    if (page === "reminders") {
      this.personalReminders = null;
      void this.loadPersonalReminders();
    }
    if (page === "settings" && this.admin) {
      void this.loadBackups();
      void this.loadHostSettings();
    }
  }
  private async backToOverview(): Promise<void> {
    await this.navigate("overview");
    if (this.page === "overview" && this.dashboardBackPath) {
      await this.updateComplete;
      try {
        sessionStorage.removeItem(this.viewStorageKey);
      } catch {
        // Session storage is optional.
      }
      window.history.pushState(
        { from: location.pathname + location.search },
        "",
        this.dashboardBackPath,
      );
      window.dispatchEvent(
        new CustomEvent("location-changed", { detail: { replace: false } }),
      );
    }
  }

  private plantName(culture: Entity): string {
    const snapshot = culture.data.snapshot;
    if (snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)) {
      const plant = snapshot.plant;
      if (
        plant &&
        typeof plant === "object" &&
        !Array.isArray(plant) &&
        typeof plant.name === "string"
      )
        return plant.name;
    }
    return (
      text(
        this.tables.plants.find((p) => p.id === text(culture, "plant_id")),
        "name",
      ) || this.tr("untitled")
    );
  }
  private nameFor(id: string, table: Table): string {
    return (
      text(
        this.tables[table].find((r) => r.id === id),
        "name",
      ) || "—"
    );
  }
  private plantWindows(id: string): Entity[] {
    return this.tables.growing_windows
      .filter((w) => text(w, "plant_id") === id)
      .sort((a, b) => this.compareWindows(a, b));
  }
  private compareWindows(a: Entity, b: Entity): number {
    return (
      activities.indexOf(text(a, "activity")) -
        activities.indexOf(text(b, "activity")) ||
      Number(a.data.start_month) - Number(b.data.start_month) ||
      Number(a.data.start_day) - Number(b.data.start_day) ||
      this.nameFor(text(a, "plant_id"), "plants").localeCompare(
        this.nameFor(text(b, "plant_id"), "plants"),
        this.language,
      ) ||
      a.id.localeCompare(b.id)
    );
  }

  private status(culture: Entity): string {
    return cultureStatus(culture, this.tables.cultivation_events);
  }
  private startEditor(table: Table, record?: Entity, seed: Data = {}): void {
    if (
      (["plants", "varieties", "cultivations", "cultivation_events"].includes(
        table,
      ) &&
        record?.image_present) ||
      (table === "growing_windows" && !!record?.pruning_image_count)
    ) {
      void this.editJournal(record, table);
      return;
    }
    this.imageGeneration++;
    this.imageLoading = false;
    this.editorAiLoading = false;
    this.sensorOpen = false;
    this.sensorIndex = -1;
    this.error = "";
    this.editor = {
      table,
      record,
      draft: record
        ? structuredClone(record.data)
        : initialData(table, this.timeZone, seed),
    };
    if (table === "plant_categories" && record && this.editor)
      this.editor.draft.name = this.categoryLabel(
        text(record, "category_value"),
      );
    if (
      table === "plants" &&
      !record &&
      this.editor &&
      !seed.category &&
      !this.categories.includes(String(this.editor.draft.category))
    )
      this.editor.draft.category = this.categories[0] || "";
    if (table === "cultivations" && this.editor) {
      const snapshot = record?.data.snapshot as { plant?: Data } | undefined;
      const plant = this.tables.plants.find(
        (p) => p.id === this.editor!.draft.plant_id,
      );
      this.editor.draft.frost_sensitive =
        record?.data.frost_sensitive ??
        snapshot?.plant?.frost_sensitive ??
        plant?.data.frost_sensitive ??
        false;
    }
  }
  private fieldList(editor: Editor): Field[] {
    return fieldsFor(
      editor.table,
      editor.draft,
      this.tables,
      this.language,
      !!editor.record,
    );
  }
  private changeField(key: string, value: Json): void {
    if (!this.editor) return;
    let draft = { ...this.editor.draft, [key]: value };
    if (
      this.editor.table === "growing_windows" &&
      key === "activity" &&
      value !== "prune"
    ) {
      draft.pruning_images = [];
      this.imageGeneration++;
      this.imageLoading = false;
      this.editorAiLoading = false;
    }
    if (
      key === "plant_id" &&
      (!this.editor.record || this.editor.table === "seed_lots")
    )
      draft = { ...draft, variety_id: "" };
    if (
      key === "plant_id" &&
      this.editor.table === "cultivations" &&
      !this.editor.record
    )
      draft = {
        ...draft,
        frost_sensitive:
          this.tables.plants.find((p) => p.id === value)?.data
            .frost_sensitive === true,
      };
    if (key === "cultivation_id" && this.editor.table === "tasks") {
      const culture = this.tables.cultivations.find((c) => c.id === value);
      if (culture)
        draft = {
          ...draft,
          plant_id: text(culture, "plant_id"),
          location_id: text(culture, "location_id"),
        };
    }
    this.editor = { ...this.editor, draft };
  }
  private async saveEditor(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!this.editor || this.busy || this.imageLoading) return;
    const form = event.currentTarget as HTMLFormElement;
    if (!form.reportValidity()) return;
    const editor = this.editor;
    let data: Data;
    try {
      data = formData(
        editor.table,
        editor.draft,
        this.fieldList(editor),
        editor.record,
      );
    } catch {
      this.error = this.tr("numberRange");
      return;
    }
    if (
      editor.table === "plant_categories" &&
      editor.record &&
      data.name === this.categoryLabel(text(editor.record, "category_value"))
    )
      data.name = text(editor.record, "name");
    const result = await this.action<Entity>(
      editor.record ? "update" : "create",
      {
        table: editor.table,
        ...(editor.record
          ? { id: editor.record.id, revision: editor.record.revision }
          : {}),
        data,
      },
    );
    if (result) this.editor = null;
  }
  private async removeRecord(): Promise<void> {
    if (!this.deleting) return;
    const { table, record } = this.deleting;
    await this.action(
      "delete",
      { table, id: record.id, revision: record.revision, confirm: true },
      "deleted",
    );
    if (!this.error) {
      this.deleting = null;
      if (this.selected?.id === record.id) this.selected = null;
    }
  }
  private async archive(record: Entity, table: Table): Promise<void> {
    await this.action("update", {
      table,
      id: record.id,
      revision: record.revision,
      data: { archived: !record.data.archived },
    });
  }
  private async duplicate(record: Entity): Promise<void> {
    const result = await this.action<Entity>(
      "duplicate_plant",
      { id: record.id, name: `${text(record, "name")} · ${this.tr("new")}` },
      "copied",
    );
    if (result) {
      this.selected = { kind: "plant", id: result.id };
      this.startEditor("plants", result);
    }
  }
  private readonly positionSensorOptions = (): void => {
    if (!this.sensorOpen) return;
    const input = this.renderRoot.querySelector<HTMLInputElement>(
      "#field-sensor_entity_id",
    );
    if (!input) return;
    const rect = input.getBoundingClientRect();
    const dialog = input.closest("dialog")?.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = Math.max(
      (viewport?.offsetTop ?? 0) + 8,
      (dialog?.top ?? 0) + 8,
    );
    const bottom = Math.min(
      (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight) - 8,
      (dialog?.bottom ?? window.innerHeight) - 8,
    );
    if (rect.bottom < top || rect.top > bottom) {
      this.sensorMaxHeight = 0;
      return;
    }
    const above = Math.max(0, rect.top - top - 4);
    const below = Math.max(0, bottom - rect.bottom - 4);
    this.sensorAbove = below < 240 && above > below;
    this.sensorMaxHeight = Math.floor(
      Math.min(240, this.sensorAbove ? above : below),
    );
  };
  private openSensorOptions(): void {
    this.renderRoot
      .querySelector<HTMLInputElement>("#field-sensor_entity_id")
      ?.scrollIntoView({ block: "nearest" });
    this.sensorOpen = true;
    this.positionSensorOptions();
  }
  private chooseSensor(id: string): void {
    this.changeField("sensor_entity_id", id);
    this.renderRoot
      .querySelector<HTMLInputElement>("#field-sensor_entity_id")
      ?.focus();
    this.sensorOpen = false;
    this.sensorIndex = -1;
  }
  private renderSensorField(field: Field): TemplateResult {
    const value = String(this.editor?.draft.sensor_entity_id ?? "");
    const options = temperatureSensors(this.hass, value);
    const active =
      this.sensorOpen &&
      this.sensorIndex >= 0 &&
      this.sensorIndex < options.length;
    return html`<div class="sensor-field">
      <label id="field-sensor_entity_id-label" for="field-sensor_entity_id"
        >${this.tr(field.key)}</label
      >
      <div
        class="sensor-picker"
        @focusout=${(event: FocusEvent) => {
          if (
            !(event.relatedTarget instanceof Node) ||
            !(event.currentTarget as HTMLElement).contains(event.relatedTarget)
          ) {
            this.sensorOpen = false;
            this.sensorIndex = -1;
          }
        }}
      >
        <input
          id="field-sensor_entity_id"
          name="sensor_entity_id"
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-labelledby="field-sensor_entity_id-label"
          aria-controls="temperature-sensor-options"
          aria-expanded=${String(this.sensorOpen)}
          aria-activedescendant=${active ? `temperature-sensor-option-${this.sensorIndex}` : nothing}
          autocomplete="off"
          .value=${value}
          ?disabled=${this.busy || field.disabled}
          @focus=${() => this.openSensorOptions()}
          @click=${() => this.openSensorOptions()}
          @input=${(event: Event) => {
            this.changeField(
              field.key,
              (event.target as HTMLInputElement).value,
            );
            this.openSensorOptions();
            this.sensorIndex = -1;
          }}
          @keydown=${(event: KeyboardEvent) => {
            if (event.key === "Escape" && this.sensorOpen) {
              event.preventDefault();
              event.stopPropagation();
              this.sensorOpen = false;
              this.sensorIndex = -1;
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              this.openSensorOptions();
              if (options.length) {
                this.sensorIndex =
                  event.key === "ArrowDown"
                    ? Math.min(this.sensorIndex + 1, options.length - 1)
                    : this.sensorIndex < 0
                      ? options.length - 1
                      : Math.max(
                          0,
                          Math.min(this.sensorIndex - 1, options.length - 1),
                        );
                void this.updateComplete.then(() =>
                  this.renderRoot
                    .querySelector(
                      `#temperature-sensor-option-${this.sensorIndex}`,
                    )
                    ?.scrollIntoView({ block: "nearest" }),
                );
              }
            } else if (event.key === "Enter" && active) {
              event.preventDefault();
              this.chooseSensor(options[this.sensorIndex]!.id);
            }
          }}
        />
        <div
          id="temperature-sensor-options"
          role="listbox"
          aria-labelledby="field-sensor_entity_id-label"
          class=${`sensor-options ${this.sensorAbove ? "above" : ""}`}
          style=${`--sensor-max-height:${this.sensorMaxHeight}px`}
          ?hidden=${!this.sensorOpen}
        >
          ${options.map(
            (option, index) =>
              html`<button
                type="button"
                role="option"
                tabindex="-1"
                id=${`temperature-sensor-option-${index}`}
                aria-selected=${String(index === this.sensorIndex)}
                @mousedown=${(event: MouseEvent) => event.preventDefault()}
                @click=${() => this.chooseSensor(option.id)}
              >
                <strong>${option.name}</strong><small>${option.id}</small>
              </button>`,
          )}
          ${!options.length ? html`<div class="sensor-empty" role="option" aria-disabled="true">${this.tr("noSensors")}</div>` : nothing}
        </div>
      </div>
    </div>`;
  }
  private renderField(field: Field): TemplateResult {
    if (field.key === "sensor_entity_id") return this.renderSensorField(field);
    if (field.type === "checkbox")
      return html`<label class="check"
        ><input
          type="checkbox"
          .checked=${this.editor?.draft[field.key] === true}
          ?disabled=${this.busy || field.disabled}
          @change=${(e: Event) => this.changeField(field.key, (e.target as HTMLInputElement).checked)}
        />${this.tr(field.label ?? field.key)}</label
      >`;
    const editor = this.editor!;
    const value = editor.draft[field.key];
    const input = (event: Event) =>
      this.changeField(field.key, (event.target as HTMLInputElement).value);
    const id = `field-${field.key}`;
    return html`<label
      class=${[field.type === "textarea" || field.wide ? "wide" : "", field.rowStart ? "row-start" : ""].filter(Boolean).join(" ")}
      for=${id}
    >
      <span id=${`${id}-label`}
        >${this.tr(field.label ?? field.key)}${field.required ? " *" : ""}</span
      >
      ${
        field.type === "select"
          ? html`<select
              id=${id}
              aria-labelledby=${`${id}-label`}
              name=${field.key}
              ?required=${field.required}
              ?disabled=${field.disabled || this.busy}
              @change=${input}
            >
              ${alphabeticalOptions(
                html`
                  <option
                    value=""
                    ?disabled=${field.required}
                    .selected=${value === "" || value === undefined || value === null}
                  >
                    ${this.tr("optional")}
                  </option>
                  ${field.options?.map((option) => html`<option value=${option.value} .selected=${String(value ?? "") === option.value}>${option.label}</option>`)}
                `,
                this.language,
              )}
            </select>`
          : field.type === "textarea"
            ? html`<textarea
                id=${id}
                aria-labelledby=${`${id}-label`}
                name=${field.key}
                .value=${String(value ?? "")}
                ?disabled=${this.busy}
                maxlength="20000"
                @input=${input}
              ></textarea>`
            : html`<input
                id=${id}
                aria-labelledby=${`${id}-label`}
                name=${field.key}
                type=${field.type ?? "text"}
                .value=${String(value ?? "")}
                ?required=${field.required}
                ?disabled=${field.disabled || this.busy}
                min=${field.min ?? nothing}
                max=${field.max ?? nothing}
                step=${field.step ?? "any"}
                maxlength="20000"
                @input=${input}
              />`
      }
    </label>`;
  }
  private async uploadImage(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !this.editor || this.busy || !this.editable) return;
    const generation = ++this.imageGeneration;
    const connection = this.connectionGeneration;
    this.imageLoading = true;
    this.error = "";
    try {
      const data = await imagePreview(
        file,
        ["plants", "varieties"].includes(this.editor.table)
          ? "photo"
          : "preview",
      );
      if (
        generation === this.imageGeneration &&
        connection === this.connectionGeneration &&
        this.editor &&
        this.editable
      )
        this.changeField("image_data", data);
    } catch {
      if (
        generation === this.imageGeneration &&
        connection === this.connectionGeneration &&
        this.editor
      )
        this.error = this.tr("imageInvalid");
    } finally {
      if (generation === this.imageGeneration) this.imageLoading = false;
      input.value = "";
    }
  }
  private cultureImageSource(culture: Entity):
    | {
        record: Entity;
        table: "cultivation_journal" | "cultivations" | "varieties" | "plants";
      }
    | undefined {
    const hasImage = (e: Entity | undefined): boolean =>
      !!e && (!!e.image_present || isImage(text(e, "image_data")));
    const journalPhoto = this.tables.cultivation_journal
      .filter((e) => text(e, "cultivation_id") === culture.id && hasImage(e))
      .sort(
        (a, b) =>
          text(b, "date").localeCompare(text(a, "date")) ||
          b.created_at.localeCompare(a.created_at) ||
          b.id.localeCompare(a.id),
      )[0];
    if (journalPhoto)
      return { record: journalPhoto, table: "cultivation_journal" };
    if (hasImage(culture)) return { record: culture, table: "cultivations" };
    const variety = this.tables.varieties.find(
      (v) =>
        v.id === text(culture, "variety_id") &&
        v.data.plant_id === culture.data.plant_id,
    );
    if (variety && hasImage(variety))
      return { record: variety, table: "varieties" };
    const plant = this.tables.plants.find(
      (p) => p.id === text(culture, "plant_id"),
    );
    return plant && hasImage(plant)
      ? { record: plant, table: "plants" }
      : undefined;
  }
  private compareCultures(a: Entity, b: Entity): number {
    const names = this.plantName(a).localeCompare(
      this.plantName(b),
      this.language,
      { numeric: true, sensitivity: "base" },
    );
    return (
      names ||
      text(a, "date").localeCompare(text(b, "date")) ||
      a.id.localeCompare(b.id)
    );
  }
  private plantImage(
    record: Entity,
    className = "plant-photo",
    table:
      | "plants"
      | "varieties"
      | "cultivations"
      | "cultivation_journal"
      | "cultivation_events" = "plants",
  ): TemplateResult {
    if (table === "cultivations") {
      const source = this.cultureImageSource(record);
      if (source && source.table !== "cultivations")
        return this.plantImage(source.record, className, source.table);
    }
    if (record.image_present)
      return html`<garden-journal-photo
        class=${className}
        .api=${this.api}
        .record=${record}
        .table=${table}
        .language=${this.language}
      ></garden-journal-photo>`;
    const image = text(record, "image_data");
    return isImage(image)
      ? html`<img
          role="button"
          tabindex="0"
          class=${className}
          src=${image}
          alt=${text(record, "name") || text(record, "title") || this.tr("imagePreview")}
          loading="lazy"
        />`
      : html`<span class=${`${className} photo-placeholder`} aria-hidden="true"
          >${icon("plants")}</span
        >`;
  }
  private async uploadPruningImages(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    if (
      !files.length ||
      !this.editor ||
      this.editor.table !== "growing_windows" ||
      this.editor.draft.activity !== "prune" ||
      this.busy ||
      this.imageLoading ||
      !this.editable
    )
      return;
    const current = this.editor.draft.pruning_images;
    const images = Array.isArray(current) ? current : [];
    if (images.length + files.length > 3) {
      this.error = this.tr("pruningImagesLimit");
      input.value = "";
      return;
    }
    const generation = ++this.imageGeneration,
      connection = this.connectionGeneration;
    this.imageLoading = true;
    this.error = "";
    try {
      const previews = [];
      for (const file of files)
        previews.push(await imagePreview(file, "pruning"));
      if (
        generation === this.imageGeneration &&
        connection === this.connectionGeneration &&
        this.editor?.draft.activity === "prune" &&
        this.editable
      )
        this.changeField("pruning_images", [...images, ...previews]);
    } catch {
      if (generation === this.imageGeneration)
        this.error = this.tr("imageInvalid");
    } finally {
      if (generation === this.imageGeneration) this.imageLoading = false;
      input.value = "";
    }
  }
  private pruningGallery(window: Entity): TemplateResult | typeof nothing {
    if (text(window, "activity") !== "prune") return nothing;
    const stored = window.data.pruning_images;
    const count = Math.min(
      3,
      window.pruning_image_count ?? (Array.isArray(stored) ? stored.length : 0),
    );
    return count
      ? html`<section aria-label=${this.tr("pruningImages")}>
          <h4>${this.tr("pruningImages")}</h4>
          <div class="pruning-gallery">
            ${Array.from({ length: count }, (_, index) => html`<garden-journal-photo .api=${this.api} .record=${window} .table=${"growing_windows"} .imageIndex=${index} .language=${this.language}></garden-journal-photo>`)}
          </div>
        </section>`
      : nothing;
  }
  private async generateEditorImage(kind: "plant" | "prune") {
    const editor = this.editor;
    if (
      !editor ||
      !this.api ||
      !this.editable ||
      this.busy ||
      this.imageLoading
    )
      return;
    const images = Array.isArray(editor.draft.pruning_images)
      ? editor.draft.pruning_images
      : [];
    if (kind === "prune" && images.length >= 3) {
      this.error = this.tr("pruningImagesLimit");
      return;
    }
    const generation = ++this.imageGeneration,
      connection = this.connectionGeneration;
    this.imageLoading = true;
    this.editorAiLoading = true;
    this.error = "";
    const draft = structuredClone(editor.draft);
    // Never transmit existing image data for regeneration.
    delete draft.image_data;
    delete draft.pruning_images;
    try {
      const result = await this.api.command<{ url: string }>(
        "ai_editor_image",
        kind === "plant"
          ? { kind, plant: draft, language: this.language }
          : {
              kind,
              plant_id: String(draft.plant_id || ""),
              window: draft,
              language: this.language,
            },
      );
      if (
        !["/api/", "/media/", "/ai_task/"].some((prefix) =>
          result.url.startsWith(prefix),
        )
      )
        throw Error("Invalid image URL");
      const response = await this.api.fetchImage(result.url, this.hass!);
      if (!response.ok) throw Error("Image download failed");
      const blob = await response.blob();
      const image = await imagePreview(
        new File([blob], "ai-image.png", { type: blob.type }),
        kind === "plant" ? "photo" : "pruning",
      );
      if (
        generation === this.imageGeneration &&
        connection === this.connectionGeneration &&
        this.editor === editor &&
        this.editable
      ) {
        this.changeField(
          kind === "plant" ? "image_data" : "pruning_images",
          kind === "plant" ? image : [...images, image],
        );
        const marker =
          kind === "plant"
            ? phrase(
                this.language,
                "KI-generiertes Pflanzenbild",
                "AI-generated plant image",
              )
            : phrase(
                this.language,
                "KI-Rückschnittskizze; Schnittpositionen prüfen",
                "AI pruning diagram; verify cut positions",
              );
        const source = String(draft.source || "");
        if (!source.includes(marker))
          this.changeField(
            "source",
            [source, marker].filter(Boolean).join(" · "),
          );
      }
    } catch (error) {
      if (generation === this.imageGeneration && this.editor === editor)
        this.error = aiFailure(error, this.language);
    } finally {
      if (generation === this.imageGeneration) {
        this.imageLoading = false;
        this.editorAiLoading = false;
      }
    }
  }
  private editorAiButton(kind: "plant" | "prune") {
    return html`<button
        type="button"
        ?disabled=${this.busy || this.imageLoading}
        @click=${() => this.generateEditorImage(kind)}
      >
        ✧
        ${kind === "plant" ? phrase(this.language, "Pflanzenbild mit KI erzeugen (API-Kosten)", "Generate plant image with AI (API costs)") : phrase(this.language, "Rückschnittskizze mit KI ergänzen (API-Kosten)", "Add AI pruning diagram (API costs)")}</button
      ><small class="muted"
        >${kind === "plant" ? phrase(this.language, "Das neue Bild wird als Vorschau angezeigt und ersetzt das bisherige Bild erst beim Speichern.", "The new image is previewed and replaces the existing image only when saved.") : phrase(this.language, "Die neue Skizze wird erst mit Speichern übernommen. Vorhandene Schnittskizzen bleiben erhalten; zum Ersetzen zuerst das gewünschte Bild entfernen.", "The new diagram is applied only when saved. Existing diagrams are retained; remove an image first to replace it.")}</small
      >${this.editorAiLoading ? html`<p role="status">${phrase(this.language, "Das KI-Bild wird erzeugt. Bitte warten und das Formular geöffnet lassen.", "Generating the AI image. Please wait and keep the form open.")}</p>` : nothing}`;
  }
  private renderPruningImageEditor(): TemplateResult | typeof nothing {
    const editor = this.editor;
    if (
      editor?.table !== "growing_windows" ||
      editor.draft.activity !== "prune"
    )
      return nothing;
    const value = editor.draft.pruning_images;
    const images = Array.isArray(value) ? value : [];
    return html`<section class="pruning-editor">
      <h3>${this.tr("pruningImages")} (${images.length}/3)</h3>
      ${images.length < 3 ? this.editorAiButton("prune") : nothing}
      <div class="pruning-gallery">
        ${images.map(
          (image, index) =>
            html`<figure>
              <img
                role="button"
                tabindex="0"
                src=${String(image)}
                alt=${`${this.tr("imagePreview")} ${index + 1}`}
              /><button
                type="button"
                ?disabled=${this.busy || this.imageLoading}
                @click=${() =>
                  this.changeField(
                    "pruning_images",
                    images.filter((_, i) => i !== index),
                  )}
              >
                ${this.tr("removeImage")} ${index + 1}
              </button>
            </figure>`,
        )}
      </div>
      <label
        >${this.tr("uploadImage")}<input
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          ?disabled=${this.busy || this.imageLoading || images.length >= 3}
          @change=${this.uploadPruningImages} /></label
      ><small>${this.tr("pruningImagesLimit")} · ${this.tr("imageHint")}</small
      >${this.imageLoading ? html`<p role="status">${this.tr("imageProcessing")}</p>` : nothing}
    </section>`;
  }
  private renderImageEditor(): TemplateResult | typeof nothing {
    const editor = this.editor;
    if (
      !editor ||
      ![
        "plants",
        "varieties",
        "cultivation_journal",
        "cultivations",
        "cultivation_events",
      ].includes(editor.table)
    )
      return nothing;
    return html`<section class="image-editor">
      ${typeof editor.draft.image_data === "string" && editor.draft.image_data ? html`<img role="button" tabindex="0" class="plant-photo" src=${editor.draft.image_data} alt=${this.tr("imagePreview")} />` : nothing}
      <div class="image-editor-controls">
        <div class="image-upload-action">
          <button
            type="button"
            ?disabled=${this.busy || this.imageLoading}
            @click=${() => this.renderRoot.querySelector<HTMLInputElement>("#editor-image-upload")?.click()}
          >
            ${icon("plus")}${this.tr("uploadImage")}</button
          ><input
            id="editor-image-upload"
            type="file"
            hidden
            aria-label=${this.tr("uploadImage")}
            accept="image/jpeg,image/png,image/webp"
            ?disabled=${this.busy || this.imageLoading}
            @change=${this.uploadImage}
          />
        </div>
        ${["cultivation_journal", "cultivation_events"].includes(editor.table) ? html`<label class="camera-input">${this.tr("takePhoto")}<input class="camera-file" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" ?disabled=${this.busy || this.imageLoading} @change=${this.uploadImage} /></label>` : nothing}
        <small class="muted">${this.tr("imageHint")}</small>
        ${editor.table === "plants" ? html`<div class="image-ai-action">${this.editorAiButton("plant")}</div>` : nothing}
        ${this.imageLoading ? html`<p role="status">${this.tr("imageProcessing")}</p>` : nothing}
        ${editor.draft.image_data ? html`<button type="button" ?disabled=${this.busy || this.imageLoading} @click=${() => this.changeField("image_data", null)}>${this.tr("removeImage")}</button>` : nothing}
      </div>
    </section>`;
  }
  private renderEditor(): TemplateResult {
    const editor = this.editor;
    const titles: Partial<Record<Table, string>> = {
      plant_categories: "newCategory",
      seed_lots: "newSeedLot",
      cultivation_journal: "newJournal",
      plants: "newPlant",
      cultivations: "newSowing",
      locations: "newLocation",
      growing_windows: "newWindow",
      varieties: "newVariety",
      cultivation_events: "newEvent",
      tasks: "newTask",
    };
    return html`<dialog
      id="editor-dialog"
      aria-labelledby="editor-title"
      @cancel=${(event: Event) => {
        if (this.busy) event.preventDefault();
      }}
      @close=${() => {
        this.editor = null;
      }}
    >
      ${
        editor
          ? html`<form @submit=${this.saveEditor}>
              <div class="dialog-head">
                <h2 id="editor-title">
                  ${this.tr(editor.record ? "edit" : (titles[editor.table] ?? "new"))}
                </h2>
                <button
                  type="button"
                  class="icon"
                  aria-label=${this.tr("close")}
                  ?disabled=${this.busy}
                  @click=${() => {
                    this.editor = null;
                  }}
                >
                  ${icon("close")}
                </button>
              </div>
              <div class="dialog-body">
                ${!editor.record ? html`<garden-tour .topic=${editor.table === "plants" ? "plantCreate" : editor.table === "cultivations" ? "sowing" : editor.table} .language=${this.language}></garden-tour>` : nothing}
                ${this.error ? html`<p class="notice error" role="alert">${this.error}</p>` : nothing}
                ${["plants", "varieties", "growing_windows", "cultivations", "locations"].includes(editor.table) ? html`<p class="notice">${this.tr("temperatureHint")}</p>` : nothing}
                ${editor.draft.origin === "initial" ? html`<p class="notice">${this.tr("initialEventHint")}</p>` : nothing}
                ${editor.table === "cultivations" ? html`<p class="notice">${this.tr("plantCountHint")} ${this.tr("cultureWeatherHint")}</p>` : nothing}
                ${editor.table === "tasks" ? html`<p class="notice">${this.tr("repeatHint")}</p>` : nothing}
                ${editor.table === "seed_lots" ? html`<p class="notice">${this.tr("seedLotHint")}</p>` : nothing}
                ${editor.table === "cultivation_journal" ? html`<p class="notice">${this.tr("journalHint")}</p>` : nothing}
                ${this.renderImageEditor()} ${this.renderPruningImageEditor()}
                <fieldset
                  ?disabled=${this.editorAiLoading}
                  style="border:0;padding:0;margin:0"
                >
                  <div class="form-grid">
                    ${this.fieldList(editor).map((field) => this.renderField(field))}
                  </div>
                </fieldset>
              </div>
              <div class="dialog-foot">
                <button
                  type="button"
                  ?disabled=${this.busy}
                  @click=${() => {
                    this.editor = null;
                  }}
                >
                  ${this.tr("cancel")}</button
                ><button
                  class="primary"
                  type="submit"
                  ?disabled=${this.busy || this.imageLoading}
                >
                  ${this.tr(this.busy ? "busy" : "save")}
                </button>
              </div>
            </form>`
          : nothing
      }
    </dialog>`;
  }
  private renderMultiFilter(
    kind: "category" | "activity",
    values: string[],
    selected: string[],
  ): TemplateResult {
    const allLabel = this.tr(
      kind === "category" ? "allCategories" : "allActivities",
    );
    return html`<div
      class="multi-filter"
      role="group"
      aria-label=${this.tr(kind)}
    >
      <span class="filter-label">${this.tr(kind)}</span>
      <details>
        <summary
          title=${selected.length ? selected.map((value) => this.lab(value)).join(" · ") : allLabel}
        >
          ${selected.length ? selected.map((value) => this.lab(value)).join(" · ") : allLabel}
        </summary>
        <div class="multi-filter-options">
          <p class="muted">${this.tr("multiFilterHint")}</p>
          ${[...values]
            .sort((a, b) =>
              (kind === "category"
                ? this.categoryLabel(a)
                : this.lab(a)
              ).localeCompare(
                kind === "category" ? this.categoryLabel(b) : this.lab(b),
                this.language,
              ),
            )
            .map(
              (value) =>
                html`<label class="check"
                  ><input
                    type="checkbox"
                    .checked=${selected.includes(value)}
                    @change=${(event: Event) => {
                      const next = (event.target as HTMLInputElement).checked
                        ? [...selected, value]
                        : selected.filter((item) => item !== value);
                      if (kind === "category") this.calendarCategories = next;
                      else this.calendarActivities = next;
                    }}
                  />${kind === "category" ? this.categoryLabel(value) : this.lab(value)}</label
                >`,
            )}
          <button
            type="button"
            @click=${() => {
              if (kind === "category") this.calendarCategories = [];
              else this.calendarActivities = [];
            }}
          >
            ${allLabel}
          </button>
        </div>
      </details>
    </div>`;
  }
  private calendarActivityMatches(value: string): boolean {
    return (
      !this.calendarActivities.length || this.calendarActivities.includes(value)
    );
  }
  private renderFilters(calendar = false): TemplateResult {
    return html`<div class=${calendar ? "filters calendar-filters" : "filters"}>
      <label
        >${this.tr("search")}<input
          type="search"
          .value=${this.query}
          @input=${(e: Event) => {
            this.query = (e.target as HTMLInputElement).value;
          }}
      /></label>
      ${
        calendar
          ? html`${this.renderMultiFilter("category", this.categories, this.calendarCategories)}${this.renderMultiFilter("activity", activities, this.calendarActivities)}`
          : html`
              <label
                >${this.tr("category")}<select
                  aria-label=${this.tr("category")}
                  @change=${(e: Event) => {
                    this.category = (e.target as HTMLSelectElement).value;
                  }}
                >
                  ${alphabeticalOptions(
                    html`
                      <option value="">${this.tr("allCategories")}</option>
                      ${this.categories.map((c) => html`<option value=${c} .selected=${this.category === c}>${this.categoryLabel(c)}</option>`)}
                    `,
                    this.language,
                  )}
                </select></label
              >
              <label
                >${this.tr("method")}<select
                  aria-label=${this.tr("method")}
                  @change=${(e: Event) => {
                    this.method = (e.target as HTMLSelectElement).value;
                  }}
                >
                  ${alphabeticalOptions(
                    html`
                      <option value="">${this.tr("allMethods")}</option>
                      ${["direct", "indoors", "transplant"].map((value) => html`<option value=${value} .selected=${this.method === value}>${this.lab(value)}</option>`)}
                    `,
                    this.language,
                  )}
                </select></label
              >
            `
      }
      ${
        !calendar
          ? html`<label
                >${this.tr("sort")}<select
                  @change=${(e: Event) => {
                    this.sort = (e.target as HTMLSelectElement).value;
                  }}
                >
                  ${alphabeticalOptions(
                    html`
                      <option value="name" .selected=${this.sort === "name"}>
                        ${this.tr("alphabetical")}
                      </option>
                      <option value="next" .selected=${this.sort === "next"}>
                        ${this.tr("nextSowing")}
                      </option>
                    `,
                    this.language,
                  )}
                </select></label
              ><label class="check"
                ><input
                  type="checkbox"
                  .checked=${this.showArchived}
                  @change=${(e: Event) => {
                    this.showArchived = (e.target as HTMLInputElement).checked;
                  }}
                />${this.tr("showArchived")}</label
              >`
          : nothing
      }
    </div>`;
  }
  private filteredPlants(calendar = false): Entity[] {
    const next = new Map<string, string>();
    if (this.sort === "next" && !calendar)
      for (const plant of this.tables.plants)
        next.set(
          plant.id,
          nextDay(
            this.plantWindows(plant.id).filter(
              (w) =>
                !this.method ||
                text(w, "method") === this.method ||
                text(w, "activity") === this.method,
            ),
            this.today,
          ) ?? "9999",
        );
    return this.tables.plants
      .filter(
        (p) =>
          ((this.showArchived && !calendar) || !p.data.archived) &&
          (calendar
            ? !this.calendarCategories.length ||
              this.calendarCategories.includes(text(p, "category"))
            : !this.category || text(p, "category") === this.category) &&
          (!this.query ||
            `${text(p, "name")} ${text(p, "botanical_name")}`
              .toLocaleLowerCase(this.language)
              .includes(this.query.toLocaleLowerCase(this.language))) &&
          (calendar ||
            !this.method ||
            this.plantWindows(p.id).some(
              (w) =>
                text(w, "method") === this.method ||
                text(w, "activity") === this.method,
            )),
      )
      .sort((a, b) =>
        this.sort === "next" && !calendar
          ? (next.get(a.id) ?? "").localeCompare(next.get(b.id) ?? "") ||
            text(a, "name").localeCompare(text(b, "name"), this.language)
          : text(a, "name").localeCompare(text(b, "name"), this.language),
      );
  }
  private empty(
    title: string,
    body = "",
    action?: string,
    callback?: () => void,
  ): TemplateResult {
    return html`<div class="empty">
      ${icon("plants")}
      <h2>${this.tr(title)}</h2>
      ${body ? html`<p>${this.tr(body)}</p>` : nothing}${action && this.editable ? html`<button class="primary" @click=${callback}>${icon("plus")}${this.tr(action)}</button>` : nothing}
    </div>`;
  }
  private plantRange(
    plant: Entity,
    low: string,
    high: string,
    unit: string,
  ): string {
    const a = plant.data[low],
      b = plant.data[high];
    const fmt = (v: unknown) =>
      typeof v === "number" ? v.toLocaleString(this.language) : "—";
    return typeof a === "number" || typeof b === "number"
      ? `${fmt(a)}–${fmt(b)} ${unit}`
      : "—";
  }
  private renderPlantCard(plant: Entity): TemplateResult {
    const days = this.tr("days");
    const facts = [
      [
        "temperature",
        "optimalGermination",
        this.plantRange(
          plant,
          "germination_optimal_min_c",
          "germination_optimal_max_c",
          "°C",
        ),
      ],
      [
        "clock",
        "germinationDuration",
        this.plantRange(
          plant,
          "germination_days_min",
          "germination_days_max",
          days,
        ),
      ],
      [
        "ruler",
        "plantRowSpacing",
        `${plant.data.spacing_cm ?? "—"} × ${plant.data.row_spacing_cm ?? "—"} cm`,
      ],
      [
        "calendar",
        "cultivationDuration",
        this.plantRange(plant, "duration_days_min", "duration_days_max", days),
      ],
    ];
    return html`<article class="plant catalog-card">
      <div class="catalog-card-heading">
        ${this.plantImage(plant)}
        <div>
          <h2>
            <button
              class="link"
              @click=${() => {
                this.selected = { kind: "plant", id: plant.id };
              }}
            >
              ${text(plant, "name")}
            </button>
          </h2>
          <i>${text(plant, "botanical_name")}</i>
          <div>
            <span class="badge"
              >${this.categoryLabel(text(plant, "category")) || this.tr("other")}</span
            >${plant.data.archived ? html`<span class="badge unknown">${this.tr("archived")}</span>` : nothing}
          </div>
        </div>
      </div>
      <dl class="catalog-facts">
        ${facts.map(
          ([symbol, key, value]) =>
            html`<div title=${this.tr(key!)}>
              <dt class="visually-hidden">${this.tr(key!)}</dt>
              <dd>${icon(symbol!)}<span>${value}</span></dd>
            </div>`,
        )}
      </dl>
      <div class="catalog-neighbors">
        <span>${this.tr("plantNeighbors")}</span
        ><span class="neighbor-good"
          >✓
          ${this.neighborIds(plant, "good").length + this.neighborNames(plant, "good").length}</span
        ><span class="neighbor-bad"
          >×
          ${this.neighborIds(plant, "bad").length + this.neighborNames(plant, "bad").length}</span
        >
      </div>
      <div class="actions">
        <button
          class="catalog-details"
          @click=${() => {
            this.selected = { kind: "plant", id: plant.id };
          }}
        >
          ${this.tr("details")}${icon("arrow")}</button
        >${this.editable && !plant.data.archived ? html`<button class="primary icon" aria-label=${`${this.tr("newSowing")}: ${text(plant, "name")}`} @click=${() => this.startEditor("cultivations", undefined, { plant_id: plant.id })}>${icon("plus")}</button>` : nothing}
      </div>
    </article>`;
  }
  private readonly measureOverviewLayout = (): void => {
    const header = this.renderRoot.querySelector<HTMLElement>(".ha-navigation");
    const aside = this.renderRoot.querySelector<HTMLElement>("aside");
    const stats = this.renderRoot.querySelector<HTMLElement>(".stats");
    const headerHeight =
      header?.getBoundingClientRect().height ?? (this.embedded ? 0 : 56);
    const top =
      headerHeight +
      (window.matchMedia("(max-width: 760px)").matches
        ? (aside?.getBoundingClientRect().height ?? 0)
        : 0);
    const values = {
      "--gp-header-height": `${headerHeight}px`,
      "--gp-sticky-top": `${top}px`,
      "--gp-summary-height": `${stats?.getBoundingClientRect().height ?? 0}px`,
    };
    for (const [key, value] of Object.entries(values))
      if (this.style.getPropertyValue(key) !== value)
        this.style.setProperty(key, value);
  };
  private observeOverviewLayout(): void {
    if (!this.isConnected) return;
    this.layoutObserver ??= new ResizeObserver(this.measureOverviewLayout);
    const nodes = new Set(
      this.renderRoot.querySelectorAll(".ha-navigation, aside, .stats"),
    );
    for (const node of this.layoutNodes)
      if (!nodes.has(node)) this.layoutObserver.unobserve(node);
    for (const node of nodes)
      if (!this.layoutNodes.has(node)) this.layoutObserver.observe(node);
    this.layoutNodes = nodes;
    this.measureOverviewLayout();
  }
  private async activateOverviewStat(key: string): Promise<void> {
    const connection = this.connectionGeneration;
    if (key === "openTasks") {
      const target =
        this.renderRoot.querySelector<HTMLElement>("#upcoming-work");
      const box = target?.getBoundingClientRect();
      const stats = this.renderRoot
        .querySelector<HTMLElement>(".stats")
        ?.getBoundingClientRect();
      const alreadyVisible =
        !window.matchMedia("(max-width: 1100px)").matches &&
        box &&
        stats &&
        box.top >= stats.bottom &&
        box.top < window.innerHeight - 60;
      if (!alreadyVisible)
        target?.scrollIntoView({ block: "start", behavior: "auto" });
      target?.focus({ preventScroll: true });
    } else if (key === "managedPlants") {
      this.query = "";
      this.category = "";
      this.method = "";
      this.showArchived = false;
      await this.navigate("plants");
    } else if (key === "successful") {
      await this.navigate("history");
      if (connection === this.connectionGeneration && this.page === "history") {
        this.historyPlant = "";
        this.historyYear = "";
        this.historySuccessOnly = true;
      }
    } else {
      await this.navigate("cultures");
      if (connection === this.connectionGeneration && this.page === "cultures")
        this.cultureScope = key;
    }
  }
  private async loadWeather(): Promise<void> {
    if (!this.api || !this.capabilities?.weather || this.weatherLoading) return;
    const api = this.api,
      generation = this.connectionGeneration;
    this.weatherLoading = true;
    try {
      const value = await api.command<WeatherResponse>("get_weather");
      if (generation === this.connectionGeneration) this.weather = value;
    } catch {
      if (generation === this.connectionGeneration)
        this.weather = { status: "unavailable", alerts: [] };
    } finally {
      if (generation === this.connectionGeneration) this.weatherLoading = false;
    }
  }
  private renderWeather(): TemplateResult | typeof nothing {
    const weather = this.weather;
    if (!weather || weather.status === "disabled") return nothing;
    return html`<section
      class=${`panel weather-hints ${weather.alerts.length ? "weather-warning" : ""}`}
      role="status"
    >
      <h2>${this.tr("weatherHints")}</h2>
      ${
        weather.status === "unavailable"
          ? html`<p>${this.tr("weatherUnavailable")}</p>`
          : html`<p>
                <strong
                  >${this.tr("forecastMinimum")}:
                  ${weather.minimum_c?.toLocaleString(this.language, { maximumFractionDigits: 2 })}
                  °C</strong
                >
                · ${weather.hours} ${this.tr("hoursAhead")}
              </p>
              <small class="muted"
                >${weather.name || weather.entity} ·
                ${this.tr("weatherForecastHint")}</small
              >${
                weather.alerts.length
                  ? html`<p>${this.tr("frostAffected")}</p>
                      <div class="actions">
                        ${weather.alerts.map(
                          (c) =>
                            html`<button
                              @click=${() => {
                                this.selected = { kind: "culture", id: c.id };
                              }}
                            >
                              ${c.name}
                            </button>`,
                        )}
                      </div>`
                  : html`<p class="muted">${this.tr("noFrostHint")}</p>`
              }`
      }
    </section>`;
  }
  private async loadMonthlyVisibility(): Promise<void> {
    const api = this.api;
    if (
      !api ||
      !this.capabilities?.monthly_visibility ||
      this.monthlySaving.size
    )
      return;
    const generation = ++this.monthlyGeneration;
    try {
      const value = await api.command<{ hidden: string[] }>(
        "get_monthly_visibility",
      );
      if (
        generation === this.monthlyGeneration &&
        api === this.api &&
        this.isConnected
      )
        this.monthlyHidden = value.hidden;
    } catch (error) {
      if (generation === this.monthlyGeneration && api === this.api)
        this.error = errorText(this.language, error);
    }
  }
  private async setMonthlyHidden(
    window: Entity,
    hidden: boolean,
  ): Promise<void> {
    const api = this.api;
    if (
      !api ||
      this.monthlyHidden === null ||
      this.monthlySaving.has(window.id)
    )
      return;
    this.monthlyGeneration++;
    const previous = this.monthlyHidden.includes(window.id);
    const apply = (value: boolean) => {
      const next = new Set(this.monthlyHidden ?? []);
      if (value) next.add(window.id);
      else next.delete(window.id);
      this.monthlyHidden = [...next];
    };
    const trigger = this.shadowRoot?.activeElement;
    apply(hidden);
    this.monthlySaving = new Set([...this.monthlySaving, window.id]);
    void this.updateComplete.then(() => {
      if (api === this.api && trigger && !trigger.isConnected)
        this.renderRoot
          .querySelector<HTMLSelectElement>(".monthly-controls select")
          ?.focus({ preventScroll: true });
    });
    try {
      await api.command("set_monthly_visibility", { id: window.id, hidden });
    } catch (error) {
      if (
        api === this.api &&
        this.isConnected &&
        this.capabilities?.monthly_visibility
      ) {
        apply(previous);
        this.error = errorText(this.language, error);
      }
    } finally {
      if (api === this.api) {
        this.monthlySaving = new Set(
          [...this.monthlySaving].filter((id) => id !== window.id),
        );
        if (!this.monthlySaving.size) void this.loadMonthlyVisibility();
      }
    }
  }
  private renderOverview(): TemplateResult {
    const windows = this.tables.growing_windows
      .filter(
        (w) =>
          this.plantList.some((p) => p.id === text(w, "plant_id")) &&
          activeInMonth(
            w,
            Number(this.today.slice(0, 4)),
            Number(this.today.slice(5, 7)),
          ),
      )
      .sort((a, b) => this.compareWindows(a, b));
    const hidden = new Set(this.monthlyHidden ?? []);
    const visibleWindows = windows.filter(
      (w) =>
        this.monthlyFilter === "all" ||
        hidden.has(w.id) === (this.monthlyFilter === "hidden"),
    );
    const cultures = this.tables.cultivations;
    const stats: [string, number][] = [
      ["managedPlants", this.plantList.length],
      ["planned", cultures.filter((c) => this.status(c) === "planned").length],
      [
        "active",
        cultures.filter(
          (c) => !["planned", "completed", "failed"].includes(this.status(c)),
        ).length,
      ],
      [
        "successful",
        cultures.filter((c) => text(c, "result") === "successful").length,
      ],
      [
        "openTasks",
        this.tables.tasks.filter((task) => !task.data.completed).length,
      ],
    ];
    return html`<section class="hero">
        <div>
          <div class="eyebrow">${this.tr("garden")}</div>
          <h2>${this.tr("welcome")}</h2>
          <p>${this.tr("tagline")}</p>
          <p>
            ${monthLabel(Number(this.today.slice(0, 4)), Number(this.today.slice(5, 7)), this.language)}
          </p>
        </div>
        <div class="art">
          ${svg`<svg viewBox="0 0 100 120" width="100" height="120" fill="none" aria-hidden="true"><path d="M49 115V35M49 79C10 81 10 41 10 41s40 1 39 38ZM49 53C48 16 89 10 89 10s4 42-40 43Z" stroke="currentColor" stroke-width="2"/><path d="M49 103c25 0 34-21 34-21s-29-2-34 21Z" fill="currentColor" opacity=".25"/></svg>`}
        </div>
      </section>
      <div class="stats">
        ${stats.map(([key, count]) => html`<button type="button" class="stat" aria-label=${`${count} ${this.tr(key)}`} aria-controls=${key === "openTasks" ? "upcoming-work" : nothing} title=${this.tr(key)} @click=${() => this.activateOverviewStat(key)}><strong>${count}</strong><span class="stat-label-full">${this.tr(key)}</span><span class="stat-label-short" aria-hidden="true">${this.tr("compact_" + key)}</span></button>`)}
      </div>
      ${!this.tables.plants.length ? html`<section class="panel">${this.empty("emptyPlants", "emptyPlantsBody", "newPlant", () => this.startEditor("plants"))}</section>` : nothing}
      ${this.renderWeather()}
      <div class="columns">
        <section class="panel">
          <div class="section-head">
            <h2>${this.tr("thisMonth")}</h2>
            <button class="link" @click=${() => this.navigate("calendar")}>
              ${this.tr("calendar")}${icon("arrow")}
            </button>
          </div>
          <p class="muted">${this.tr("recommendation")}</p>
          ${
            this.capabilities?.monthly_visibility
              ? html`<div class="monthly-controls">
                  <label
                    >${this.tr("monthlyFilter")}<select
                      .value=${this.monthlyFilter}
                      @change=${(event: Event) => {
                        this.monthlyFilter = (event.target as HTMLSelectElement)
                          .value as "all" | "visible" | "hidden";
                      }}
                    >
                      ${alphabeticalOptions(
                        html`
                          <option
                            value="all"
                            .selected=${this.monthlyFilter === "all"}
                          >
                            ${this.tr("monthlyAll")} (${windows.length})
                          </option>
                          <option
                            value="visible"
                            .selected=${this.monthlyFilter === "visible"}
                          >
                            ${this.tr("monthlyVisible")}
                            (${windows.filter((w) => !hidden.has(w.id)).length})
                          </option>
                          <option
                            value="hidden"
                            .selected=${this.monthlyFilter === "hidden"}
                          >
                            ${this.tr("monthlyHidden")}
                            (${windows.filter((w) => hidden.has(w.id)).length})
                          </option>
                        `,
                        this.language,
                      )}
                    </select></label
                  >
                  <small class="muted"
                    >${this.tr("monthlyVisibilityHint")}</small
                  >
                  <p role="status" aria-live="polite">
                    ${this.monthlySaving.size ? this.tr("saving") : nothing}
                  </p>
                </div>`
              : nothing
          }
          ${
            this.capabilities?.monthly_visibility && this.monthlyHidden === null
              ? this.error
                ? nothing
                : html`<p role="status">${this.tr("loading")}</p>`
              : visibleWindows.length
                ? visibleWindows.map(
                    (w) =>
                      html`<div
                        class=${`item activity overview-window ${text(w, "activity")} ${hidden.has(w.id) ? "monthly-is-hidden" : ""}`}
                      >
                        <span class="plant-symbol">${icon("plants")}</span>
                        <div class="item-content">
                          <button
                            class="link"
                            @click=${() => {
                              this.selected = {
                                kind: "plant",
                                id: text(w, "plant_id"),
                              };
                            }}
                          >
                            ${this.nameFor(text(w, "plant_id"), "plants")}
                          </button>
                          <p>
                            <span class="badge"
                              >${this.lab(text(w, "activity"))}</span
                            >
                            · ${this.lab(text(w, "environment"))}
                          </p>
                          <small>${windowLabel(w, this.language)}</small>
                        </div>
                        ${this.capabilities?.monthly_visibility ? html`<div class="monthly-visibility-action"><button type="button" ?disabled=${this.monthlySaving.has(w.id)} @click=${() => this.setMonthlyHidden(w, !hidden.has(w.id))}>${this.tr(hidden.has(w.id) ? "showMonthlyActivity" : "hideMonthlyActivity")}</button></div>` : nothing}
                        ${
                          text(w, "notes").trim()
                            ? html`<details class="window-notes">
                                <summary>${this.tr("notes")}</summary>
                                <p>${text(w, "notes")}</p>
                              </details>`
                            : nothing
                        }
                      </div>`,
                  )
                : html`<p class="empty">
                    ${this.tr(windows.length ? "noResults" : "noWindows")}
                  </p>`
          }
        </section>
        <section
          class="panel upcoming-panel"
          id="upcoming-work"
          tabindex="-1"
          aria-labelledby="upcoming-title"
        >
          <div class="section-head">
            <h2 id="upcoming-title">${this.tr("upcoming")}</h2>
            ${this.editable ? html`<button class="icon" aria-label=${this.tr("newTask")} @click=${() => this.startEditor("tasks")}>${icon("plus")}</button>` : nothing}
          </div>
          ${this.renderTasks(false)}
        </section>
      </div>`;
  }
  private openPostpone(task: Entity): void {
    this.postponedTask = task;
    this.postponeDate = text(task, "date");
    this.error = "";
  }
  private async savePostpone(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const task = this.postponedTask;
    if (!task || this.busy) return;
    const data: Data = { date: this.postponeDate };
    if (
      text(task, "repeat_until") &&
      this.postponeDate > text(task, "repeat_until")
    ) {
      data.repeat_until = null;
      data.repeat_every_days = null;
    }
    const result = task.data.personal_generated
      ? await this.action("postpone_personal_task", {
          id: task.id,
          revision: task.revision,
          date: this.postponeDate,
        })
      : await this.action("update", {
          table: "tasks",
          id: task.id,
          revision: task.revision,
          data,
        });
    if (result !== undefined) this.postponedTask = null;
  }
  private renderPostpone(): TemplateResult {
    return html`<dialog
      id="postpone-dialog"
      aria-labelledby="postpone-title"
      @close=${() => {
        this.postponedTask = null;
      }}
      @cancel=${(e: Event) => {
        if (this.busy) e.preventDefault();
      }}
    >
      ${
        this.postponedTask
          ? html`<form @submit=${this.savePostpone}>
              <div class="dialog-head">
                <h2 id="postpone-title">${this.tr("postponeTask")}</h2>
              </div>
              <div class="dialog-body">
                <h3>${text(this.postponedTask, "title")}</h3>
                <p>${this.tr("postponeHint")}</p>
                <label
                  >${this.tr("newDueDate")}<input
                    type="date"
                    required
                    .value=${this.postponeDate}
                    @input=${(e: Event) => {
                      this.postponeDate = (e.target as HTMLInputElement).value;
                    }} /></label
                >${this.error ? html`<p class="notice error" role="alert">${this.error}</p>` : nothing}
              </div>
              <div class="dialog-foot">
                <button
                  type="button"
                  ?disabled=${this.busy}
                  @click=${() => {
                    this.postponedTask = null;
                  }}
                >
                  ${this.tr("cancel")}</button
                ><button type="submit" class="primary" ?disabled=${this.busy}>
                  ${this.tr("save")}
                </button>
              </div>
            </form>`
          : nothing
      }
    </dialog>`;
  }
  private toggleTask(task: Entity): void {
    if (this.busy) return;
    if (!task.data.completed) this.completing = task;
    else void this.setTaskCompleted(task, false);
  }
  private async setTaskCompleted(
    task: Entity,
    completed: boolean,
  ): Promise<boolean> {
    const value = task.data.personal_generated
      ? await this.action("set_personal_task_completed", {
          id: task.id,
          revision: task.revision,
          completed,
        })
      : await this.action("update", {
          table: "tasks",
          id: task.id,
          revision: task.revision,
          data: { completed },
        });
    return value !== undefined;
  }
  private renderTaskConfirmation(): TemplateResult {
    const task = this.completing;
    return html`<dialog
      id="complete-task-dialog"
      aria-labelledby="complete-task-title"
      @cancel=${(e: Event) => {
        if (this.busy) e.preventDefault();
      }}
      @close=${() => {
        this.completing = null;
      }}
    >
      <div class="dialog-head">
        <h2 id="complete-task-title">${this.tr("completeTaskTitle")}</h2>
      </div>
      <div class="dialog-body">
        <p>${this.tr("completeTaskBody")}</p>
        ${
          task
            ? html`<h3>${text(task, "title")}</h3>
                <p>${taskDateLabel(task, this.language)}</p>`
            : nothing
        }
        ${this.error ? html`<p role="alert" class="notice error">${this.error}</p>` : nothing}
      </div>
      <div class="dialog-foot">
        <button
          ?disabled=${this.busy}
          @click=${() => {
            this.completing = null;
          }}
        >
          ${this.tr("cancel")}
        </button>
        <button
          class="primary"
          ?disabled=${this.busy || !task}
          @click=${async () => {
            if (task && (await this.setTaskCompleted(task, true)))
              this.completing = null;
          }}
        >
          ${this.tr("confirmTask")}
        </button>
      </div>
    </dialog>`;
  }
  private neighborIds(plant: Entity, group: "good" | "bad"): string[] {
    const value = plant.data[`neighbor_${group}_ids`];
    return Array.isArray(value)
      ? value.filter((v): v is string => typeof v === "string")
      : [];
  }
  private neighborNames(plant: Entity, group: "good" | "bad"): string[] {
    const value = plant.data[`neighbor_${group}_names`];
    return Array.isArray(value)
      ? value.filter((v): v is string => typeof v === "string")
      : [];
  }
  private beginNeighbors(plant: Entity): void {
    this.error = "";
    this.neighborQuery = "";
    this.neighborEditor = {
      plant,
      good: new Set(this.neighborIds(plant, "good")),
      bad: new Set(this.neighborIds(plant, "bad")),
      goodNames: this.neighborNames(plant, "good").join("\n"),
      badNames: this.neighborNames(plant, "bad").join("\n"),
    };
  }
  private changeNeighbor(
    group: "good" | "bad",
    id: string,
    checked: boolean,
  ): void {
    const draft = this.neighborEditor;
    if (!draft) return;
    const next = {
      ...draft,
      good: new Set(draft.good),
      bad: new Set(draft.bad),
    };
    if (checked) {
      next[group].add(id);
      next[group === "good" ? "bad" : "good"].delete(id);
    } else next[group].delete(id);
    this.neighborEditor = next;
  }
  private async saveNeighbors(): Promise<void> {
    const draft = this.neighborEditor;
    if (!draft || this.busy) return;
    const good = new Set(draft.good),
      bad = new Set(draft.bad);
    const resolve = (raw: string, ids: Set<string>): string[] => {
      const names: string[] = [];
      for (const name of raw
        .split(/\r?\n/)
        .map((v) => v.trim())
        .filter(Boolean)) {
        const matches = this.tables.plants.filter(
          (p) =>
            text(p, "name").toLocaleLowerCase(this.language) ===
            name.toLocaleLowerCase(this.language),
        );
        if (matches.length > 1 || matches[0]?.id === draft.plant.id)
          throw new Error("neighbors");
        if (matches[0]) ids.add(matches[0].id);
        else names.push(name);
      }
      return names;
    };
    let goodNames: string[], badNames: string[];
    try {
      goodNames = resolve(draft.goodNames, good);
      badNames = resolve(draft.badNames, bad);
      if ([...good].some((id) => bad.has(id))) throw new Error("neighbors");
    } catch {
      this.error = this.tr("neighborConflict");
      return;
    }
    const result = await this.action("set_neighbors", {
      plant_id: draft.plant.id,
      revision: draft.plant.revision,
      neighbors: {
        neighbor_good_ids: [...good].sort(),
        neighbor_bad_ids: [...bad].sort(),
        neighbor_good_names: goodNames,
        neighbor_bad_names: badNames,
      },
    });
    if (result !== undefined) this.neighborEditor = null;
  }
  private async cycleNeighbor(a: Entity, b: Entity): Promise<void> {
    if (this.busy || !this.editable || a.id === b.id) return;
    const good = new Set(this.neighborIds(a, "good")),
      bad = new Set(this.neighborIds(a, "bad"));
    if (good.has(b.id)) {
      good.delete(b.id);
      bad.add(b.id);
    } else if (bad.has(b.id)) bad.delete(b.id);
    else good.add(b.id);
    await this.action("set_neighbors", {
      plant_id: a.id,
      revision: a.revision,
      neighbors: {
        neighbor_good_ids: [...good].sort(),
        neighbor_bad_ids: [...bad].sort(),
        neighbor_good_names: this.neighborNames(a, "good"),
        neighbor_bad_names: this.neighborNames(a, "bad"),
      },
    });
  }
  private renderNeighborMatrix(plants: Entity[]): TemplateResult {
    const query = this.matrixQuery.trim().toLocaleLowerCase(this.language);
    const filtered = plants.filter(
      (p) =>
        !query ||
        text(p, "name").toLocaleLowerCase(this.language).includes(query),
    );
    return html`<label class="matrix-search"
        >${this.tr("matrixFilter")}<input
          type="search"
          .value=${this.matrixQuery}
          @input=${(e: Event) => {
            this.matrixQuery = (e.target as HTMLInputElement).value;
          }}
      /></label>
      <p class="muted">${this.tr("matrixHint")}</p>
      <div
        class="neighbor-matrix-scroll"
        tabindex="0"
        role="region"
        aria-label=${this.tr("neighborMatrix")}
      >
        <table class="neighbor-matrix">
          <thead>
            <tr>
              <th scope="col">${this.tr("plants")}</th>
              ${filtered.map((p) => html`<th scope="col" class=${p.id === this.neighborPlant ? "matrix-highlight" : ""}>${text(p, "name")}</th>`)}
            </tr>
          </thead>
          <tbody>
            ${filtered.map((a) => {
              const good = new Set(this.neighborIds(a, "good"));
              const bad = new Set(this.neighborIds(a, "bad"));
              return html`<tr
                class=${a.id === this.neighborPlant ? "matrix-highlight" : ""}
              >
                <th scope="row">${text(a, "name")}</th>
                ${filtered.map((b) => {
                  const state =
                    a.id === b.id
                      ? "self"
                      : good.has(b.id)
                        ? "good"
                        : bad.has(b.id)
                          ? "bad"
                          : "neutral";
                  const label = this.tr("neighbor_" + state);
                  return html`<td
                    class=${b.id === this.neighborPlant ? "matrix-highlight" : ""}
                  >
                    ${state === "self" ? html`<span aria-label=${label}>·</span>` : html`<button class=${"matrix-cell neighbor-" + state} title=${`${text(a, "name")} / ${text(b, "name")}: ${label}`} aria-label=${`${text(a, "name")} / ${text(b, "name")}: ${label}`} ?disabled=${this.busy || !this.editable} @click=${() => this.cycleNeighbor(a, b)}>${state === "good" ? "✓" : state === "bad" ? "×" : "−"}</button>`}
                  </td>`;
                })}
              </tr>`;
            })}
          </tbody>
        </table>
      </div>
      ${!filtered.length ? html`<p class="muted">${this.tr("noPlantsMatch")}</p>` : nothing}
      <p class="matrix-legend">
        <span class="neighbor-good">✓ ${this.tr("goodNeighbors")}</span
        ><span class="neighbor-bad">× ${this.tr("badNeighbors")}</span
        ><span>− ${this.tr("neighbor_neutral")}</span>
      </p>`;
  }
  private renderNeighbors(): TemplateResult {
    const plants = [...this.plantList].sort((a, b) =>
      text(a, "name").localeCompare(text(b, "name"), this.language),
    );
    const plant = plants.find((p) => p.id === this.neighborPlant) ?? plants[0];
    const group = (kind: "good" | "bad") =>
      html`<section class="panel neighbor-group">
        <h2>${this.tr(kind === "good" ? "goodNeighbors" : "badNeighbors")}</h2>
        ${
          plant &&
          (this.neighborIds(plant, kind).length ||
            this.neighborNames(plant, kind).length)
            ? html`<ul>
                ${this.neighborIds(plant, kind).map((id) => html`<li>${this.nameFor(id, "plants")}</li>`)}${this.neighborNames(plant, kind).map((name) => html`<li>${name} <small class="muted">${this.tr("freeNeighbor")}</small></li>`)}
              </ul>`
            : html`<p class="muted">${this.tr("noNeighbors")}</p>`
        }
      </section>`;
    return html`<p>${this.tr("neighborIntro")}</p>
      ${
        plant
          ? html`<div class="toolbar neighbor-toolbar">
                <label
                  >${this.tr("chooseNeighborPlant")}<select
                    aria-label=${this.tr("chooseNeighborPlant")}
                    .value=${plant.id}
                    @change=${(e: Event) => {
                      this.neighborPlant = (
                        e.target as HTMLSelectElement
                      ).value;
                    }}
                  >
                    ${alphabeticalOptions(
                      html`
                        ${plants.map((p) => html`<option value=${p.id} .selected=${p.id === plant.id}>${text(p, "name")}</option>`)}
                      `,
                      this.language,
                    )}
                  </select></label
                >${this.editable ? html`<button class="primary" @click=${() => this.beginNeighbors(plant)}>${this.tr("editNeighbors")}</button>` : nothing}
              </div>
              ${this.renderNeighborMatrix(plants)}
              <div class="neighbor-grid">${group("good")}${group("bad")}</div>`
          : this.empty("emptyPlants")
      }`;
  }
  private renderNeighborEditor(): TemplateResult {
    const draft = this.neighborEditor;
    const candidates = draft
      ? this.tables.plants
          .filter(
            (p) =>
              p.id !== draft.plant.id &&
              (!p.data.archived ||
                draft.good.has(p.id) ||
                draft.bad.has(p.id)) &&
              text(p, "name")
                .toLocaleLowerCase(this.language)
                .includes(this.neighborQuery.toLocaleLowerCase(this.language)),
          )
          .sort((a, b) =>
            text(a, "name").localeCompare(text(b, "name"), this.language),
          )
      : [];
    const group = (kind: "good" | "bad") =>
      html`<section>
        <h3>${this.tr(kind === "good" ? "goodNeighbors" : "badNeighbors")}</h3>
        <div class="neighbor-options">
          ${candidates.map((p) => html`<label class="check"><input type="checkbox" .checked=${draft?.[kind].has(p.id) ?? false} ?disabled=${this.busy} aria-label=${`${text(p, "name")}: ${this.tr(kind === "good" ? "goodNeighbors" : "badNeighbors")}`} @change=${(e: Event) => this.changeNeighbor(kind, p.id, (e.target as HTMLInputElement).checked)} />${text(p, "name")}${p.data.archived ? html` <small>${this.tr("archived")}</small>` : nothing}</label>`)}
        </div>
        <label
          >${this.tr(kind === "good" ? "extraGoodNeighbors" : "extraBadNeighbors")}<textarea
            .value=${draft?.[kind === "good" ? "goodNames" : "badNames"] ?? ""}
            ?disabled=${this.busy}
            @input=${(e: Event) => {
              if (this.neighborEditor)
                this.neighborEditor = {
                  ...this.neighborEditor,
                  [kind === "good" ? "goodNames" : "badNames"]: (
                    e.target as HTMLTextAreaElement
                  ).value,
                };
            }}
          ></textarea>
        </label>
      </section>`;
    return html`<dialog
      id="neighbors-dialog"
      aria-labelledby="neighbors-title"
      @cancel=${(e: Event) => {
        if (this.busy) e.preventDefault();
      }}
      @close=${() => {
        this.neighborEditor = null;
      }}
    >
      <form
        @submit=${(e: SubmitEvent) => {
          e.preventDefault();
          void this.saveNeighbors();
        }}
      >
        <div class="dialog-head">
          <h2 id="neighbors-title">
            ${this.tr("editNeighbors")}${draft ? ` · ${text(draft.plant, "name")}` : ""}
          </h2>
        </div>
        <div class="dialog-body">
          <p>${this.tr("neighborIntro")}</p>
          <label
            >${this.tr("neighborSearch")}<input
              type="search"
              .value=${this.neighborQuery}
              @input=${(e: Event) => {
                this.neighborQuery = (e.target as HTMLInputElement).value;
              }}
          /></label>
          <div class="neighbor-grid">${group("good")}${group("bad")}</div>
          ${this.error ? html`<p role="alert" class="notice error">${this.error}</p>` : nothing}
        </div>
        <div class="dialog-foot">
          <button
            type="button"
            ?disabled=${this.busy}
            @click=${() => {
              this.neighborEditor = null;
            }}
          >
            ${this.tr("cancel")}</button
          ><button type="submit" class="primary" ?disabled=${this.busy}>
            ${this.tr("save")}
          </button>
        </div>
      </form>
    </dialog>`;
  }
  private resetSeeds(): void {
    if (this.seedTimer) clearTimeout(this.seedTimer);
    this.seedTimer = undefined;
    this.seedDraft = new Map();
    this.seedRevisions = new Map();
    this.seedFlight = new Map();
    this.seedSaving = false;
    this.seedFailed = false;
    this.seedFlush = undefined;
  }
  private seedState(plant: Entity): string {
    return (
      this.seedDraft.get(plant.id) ??
      this.seedFlight.get(plant.id)?.state ??
      (text(plant, "seed_state") || "unplanned")
    );
  }
  private changeSeed(plant: Entity, state: string): void {
    if (!this.editable || this.busy) return;
    if (
      state === (text(plant, "seed_state") || "unplanned") &&
      !this.seedFlight.has(plant.id)
    ) {
      this.seedDraft.delete(plant.id);
      this.seedRevisions.delete(plant.id);
    } else {
      this.seedDraft.set(plant.id, state);
      if (!this.seedRevisions.has(plant.id))
        this.seedRevisions.set(plant.id, plant.revision);
    }
    this.seedFailed = false;
    this.error = "";
    this.seedSaving = !!(this.seedDraft.size || this.seedFlight.size);
    this.rememberView();
    this.requestUpdate();
    if (this.seedTimer) clearTimeout(this.seedTimer);
    if (!this.seedFlush && this.seedDraft.size)
      this.seedTimer = setTimeout(() => {
        void this.saveSeedInventory();
      }, 80);
  }
  private saveSeedInventory(retry = false): Promise<boolean> {
    if (this.seedTimer) clearTimeout(this.seedTimer);
    this.seedTimer = undefined;
    if (this.seedFlush) return this.seedFlush;
    if (this.seedFailed && !retry) return Promise.resolve(false);
    if (!this.seedDraft.size) return Promise.resolve(true);
    if (!this.api || !this.editable || this.busy) return Promise.resolve(false);
    const api = this.api,
      generation = this.connectionGeneration,
      queue = this.seedDraft,
      revisions = this.seedRevisions;
    const confirmed = new Map(this.tables.plants.map((p) => [p.id, p]));
    const current = () =>
      generation === this.connectionGeneration && queue === this.seedDraft;
    this.seedSaving = true;
    this.seedFailed = false;
    this.error = "";
    const run = (async (): Promise<boolean> => {
      try {
        while (queue.size) {
          if (!current()) return false;
          const batch = [...queue].slice(0, 500).map(([id, state]) => ({
            id,
            state,
            revision: revisions.get(id) ?? confirmed.get(id)!.revision,
          }));
          for (const p of batch) queue.delete(p.id);
          this.seedFlight = new Map(
            batch.map((p) => [p.id, { state: p.state, revision: p.revision }]),
          );
          this.requestUpdate();
          try {
            const plants = await api.command<Entity[]>("set_seed_inventory", {
              changes: batch,
            });
            if (!current()) return false;
            this.loadGeneration++;
            const saved = new Map(plants.map((p) => [p.id, p]));
            this.tables = {
              ...this.tables,
              plants: this.tables.plants.map((p) => saved.get(p.id) ?? p),
            };
            for (const p of plants) {
              confirmed.set(p.id, p);
              if (queue.has(p.id)) revisions.set(p.id, p.revision);
              else revisions.delete(p.id);
            }
            this.seedFlight = new Map();
          } catch (error) {
            if (current()) {
              for (const p of batch)
                if (!queue.has(p.id)) queue.set(p.id, p.state);
              this.seedFlight = new Map();
              this.seedFailed = true;
              this.error = errorText(this.language, error);
            }
            return false;
          }
        }
        if (current()) this.announce("saved");
        return true;
      } finally {
        if (current()) {
          this.seedSaving = false;
          this.requestUpdate();
        }
      }
    })();
    this.seedFlush = run;
    void run.then(() => {
      if (this.seedFlush === run) this.seedFlush = undefined;
    });
    return run;
  }
  private renderSeedLots(): TemplateResult {
    const plant = this.plantList.find((p) => p.id === this.stockPlant);
    if (!plant) return html``;
    const lots = this.tables.seed_lots
      .filter((l) => text(l, "plant_id") === plant.id)
      .sort(
        (a, b) =>
          (text(a, "best_before") || "9999").localeCompare(
            text(b, "best_before") || "9999",
          ) ||
          Number(a.data.purchase_year || 9999) -
            Number(b.data.purchase_year || 9999) ||
          text(a, "lot_label").localeCompare(text(b, "lot_label")),
      );
    const sums = new Map<string, number>();
    for (const lot of lots)
      sums.set(
        text(lot, "unit"),
        (sums.get(text(lot, "unit")) || 0) + Number(lot.data.quantity),
      );
    return html`<section id="seed-lots" class="panel stock-panel">
      <div class="section-head">
        <div>
          <h2>${this.tr("seedLots")} · ${text(plant, "name")}</h2>
          <p class="muted">${this.tr("useOlderStock")}</p>
        </div>
        ${this.editable ? html`<button class="primary" @click=${() => this.startEditor("seed_lots", undefined, { plant_id: plant.id })}>${icon("plus")}${this.tr("newSeedLot")}</button>` : nothing}
      </div>
      <p class="stock-total">
        ${this.tr("stockTotal")}:
        ${[...sums].map(([unit, quantity]) => `${quantity.toLocaleString(this.language, { maximumFractionDigits: 3 })} ${this.tr("unit_" + unit)}`).join(" · ") || "—"}
      </p>
      ${lots.map(
        (lot) =>
          html`<article class="stock-lot">
            <div class="section-head">
              <div>
                <h3>
                  ${text(lot, "lot_label")}${text(lot, "variety_id") ? ` · ${this.nameFor(text(lot, "variety_id"), "varieties")}` : ""}
                </h3>
                <strong
                  >${Number(lot.data.quantity).toLocaleString(this.language)}
                  ${this.tr("unit_" + text(lot, "unit"))}</strong
                >
              </div>
              ${
                this.editable
                  ? html`<div class="actions">
                      <button
                        @click=${() => this.startEditor("seed_lots", lot)}
                      >
                        ${this.tr("edit")}</button
                      ><button
                        class="danger"
                        @click=${() => {
                          this.deleting = { table: "seed_lots", record: lot };
                        }}
                      >
                        ${this.tr("delete")}
                      </button>
                    </div>`
                  : nothing
              }
            </div>
            ${text(lot, "opened_on") ? html`<span class="badge">${this.tr("opened_on")}: ${formatDate(text(lot, "opened_on"), this.language)}</span>` : nothing}
            ${text(lot, "best_before") && text(lot, "best_before") < this.today ? html`<p class="notice">${this.tr("seedPastDate")}</p>` : nothing}
            ${this.renderData(lot.data, ["plant_id", "variety_id", "lot_label", "quantity", "unit"])}
          </article>`,
      )}${!lots.length ? html`<p class="muted">${this.tr("noSeedLots")}</p>` : nothing}
    </section>`;
  }
  private async editJournal(
    entry: Entity,
    table: Table = "cultivation_journal",
  ): Promise<void> {
    if (!this.api || !this.editable || this.busy) return;
    const api = this.api,
      generation = this.connectionGeneration;
    this.busy = true;
    try {
      const full = await api.record(table, entry);
      if (generation === this.connectionGeneration && this.editable)
        this.startEditor(table, full);
    } catch (error) {
      if (generation === this.connectionGeneration)
        this.error = errorText(this.language, error);
    } finally {
      if (generation === this.connectionGeneration) this.busy = false;
    }
  }
  private async newJournal(
    culture: Entity,
    kind = "observation",
    photo = false,
  ): Promise<void> {
    if (!this.editable || this.busy) return;
    this.startEditor("cultivation_journal", undefined, {
      cultivation_id: culture.id,
      entry_kind: kind,
    });
    if (photo) {
      await this.updateComplete;
      this.renderRoot
        .querySelector<HTMLInputElement>("#editor-dialog .camera-file")
        ?.click();
    }
  }
  private renderHarvestSummary(culture: Entity): TemplateResult {
    const total = harvestRows(
      this.tables.cultivation_journal,
      this.tables.cultivations,
      "culture",
    ).find((row) => row.key === culture.id);
    return html`<section class="harvest-total">
      <h3>${this.tr("totalHarvest")}</h3>
      ${
        total
          ? html`<div class="harvest-total-values">
                <strong
                  >${total.kg.toLocaleString(this.language, { maximumFractionDigits: 6 })}
                  kg</strong
                ><strong
                  >${total.pieces.toLocaleString(this.language)}
                  ${this.tr("pieces")}</strong
                ><small>${total.harvests} ${this.tr("singleHarvests")}</small>
              </div>
              <p>
                ${this.tr("perPlant")}:
                ${total.kgPerPlant === null ? "—" : `${total.kgPerPlant.toLocaleString(this.language, { maximumFractionDigits: 6 })} kg`}
                ·
                ${total.piecesPerPlant === null ? "—" : `${total.piecesPerPlant.toLocaleString(this.language, { maximumFractionDigits: 3 })} ${this.tr("pieces")}`}
              </p>`
          : html`<p>${this.tr("noHarvests")}</p>`
      }<small class="muted">${this.tr("plantCountHint")}</small>
    </section>`;
  }
  private renderJournal(culture: Entity): TemplateResult {
    const entries = this.tables.cultivation_journal
      .filter((e) => text(e, "cultivation_id") === culture.id)
      .sort(
        (a, b) =>
          text(b, "date").localeCompare(text(a, "date")) ||
          b.created_at.localeCompare(a.created_at) ||
          b.id.localeCompare(a.id),
      );
    return html`<section class="culture-journal">
      <div class="section-head">
        <h3>${this.tr("cultureJournal")}</h3>
        ${this.editable ? html`<div class="actions"><button @click=${() => this.newJournal(culture)}>${this.tr("addObservation")}</button><button class="primary" @click=${() => this.newJournal(culture, "harvest")}>${this.tr("recordHarvest")}</button></div>` : nothing}
      </div>
      ${repeat(
        entries,
        (entry) => entry.id,
        (entry) =>
          html`<article class="journal-entry">
            <div class="section-head">
              <div>
                <span class="badge"
                  >${this.tr("kind_" + text(entry, "entry_kind"))}</span
                ><time datetime=${text(entry, "date")}
                  >${formatDate(text(entry, "date"), this.language)}</time
                >
                ${text(entry, "title") ? html`<h4>${text(entry, "title")}</h4>` : nothing}
              </div>
              ${
                this.editable
                  ? html`<div class="actions">
                      <button @click=${() => this.editJournal(entry)}>
                        ${this.tr("edit")}</button
                      ><button
                        class="danger"
                        @click=${() => {
                          this.deleting = {
                            table: "cultivation_journal",
                            record: entry,
                          };
                        }}
                      >
                        ${this.tr("delete")}
                      </button>
                    </div>`
                  : nothing
              }
            </div>
            ${entry.data.entry_kind === "harvest" ? html`<strong class="single-harvest">${Number(entry.data.amount).toLocaleString(this.language, { maximumFractionDigits: 6 })} ${this.tr("unit_" + text(entry, "unit"))}</strong>` : nothing}
            ${entry.image_present || text(entry, "image_data") ? html`<garden-journal-photo class="journal-photo" .api=${this.api} .record=${entry} .language=${this.language}></garden-journal-photo>` : nothing}
            <p class="profile-text">${text(entry, "notes")}</p>
          </article>`,
      )}
      ${!entries.length ? html`<p class="muted">${this.tr("emptyJournal")}</p>` : nothing}
    </section>`;
  }
  private cultureTools(): TemplateResult {
    return html`<div
      class="culture-tools"
      role="group"
      aria-label=${this.tr("cultureTools")}
    >
      ${(["list", "garden", "harvest"] as const).map(
        (view) =>
          html`<button
            class=${this.cultureView === view ? "primary" : ""}
            aria-pressed=${this.cultureView === view}
            @click=${() => {
              this.cultureView = view;
            }}
          >
            ${this.tr("cultureView_" + view)}
          </button>`,
      )}
    </div>`;
  }
  private renderGardenMode(): TemplateResult {
    const cultures = [...this.tables.cultivations].sort((a, b) =>
      this.compareCultures(a, b),
    );
    const culture =
      cultures.find((c) => c.id === this.gardenCulture) ||
      cultures.find((c) => !["completed", "failed"].includes(this.status(c))) ||
      cultures[0];
    return html`${this.renderWeather()}
      <section class="panel garden-mode">
        <h2>${this.tr("cultureView_garden")}</h2>
        ${
          culture
            ? html`<label
                  >${this.tr("chooseCulture")}<select
                    aria-label=${this.tr("chooseCulture")}
                    .value=${culture.id}
                    @change=${(e: Event) => {
                      this.gardenCulture = (
                        e.target as HTMLSelectElement
                      ).value;
                    }}
                  >
                    ${alphabeticalOptions(
                      html`
                        ${cultures.map((c) => html`<option value=${c.id} .selected=${c.id === culture.id}>${this.plantName(c)} · ${text(c, "date")} · ${this.nameFor(text(c, "location_id"), "locations")}</option>`)}
                      `,
                      this.language,
                    )}
                  </select></label
                >
                <h3>${this.plantName(culture)}</h3>
                ${
                  this.editable
                    ? html`<div class="garden-actions">
                        <button
                          @click=${() => this.newJournal(culture, "observation", true)}
                        >
                          ${icon("camera")}${this.tr("takePhoto")}</button
                        ><button @click=${() => this.newJournal(culture)}>
                          ${icon("edit")}${this.tr("addObservation")}</button
                        ><button
                          class="primary"
                          @click=${() => this.newJournal(culture, "harvest")}
                        >
                          ${icon("harvest")}${this.tr("recordHarvest")}</button
                        ><button
                          @click=${async () => {
                            await this.navigate("overview");
                            await this.updateComplete;
                            this.renderRoot
                              .querySelector<HTMLElement>("#upcoming-work")
                              ?.scrollIntoView({ block: "start" });
                          }}
                        >
                          ${icon("check")}${this.tr("finishWork")}
                        </button>
                      </div>`
                    : nothing
                }${this.renderHarvestSummary(culture)}${this.renderJournal(culture)}`
            : this.empty("emptyCultures")
        }
      </section>`;
  }
  private renderHarvestAnalysis(): TemplateResult {
    const entries = this.tables.cultivation_journal.filter(
      (e) => e.data.entry_kind === "harvest",
    );
    const years = [...new Set(entries.map((e) => text(e, "date").slice(0, 4)))]
      .sort()
      .reverse();
    const rows = harvestRows(
      entries,
      this.tables.cultivations,
      this.harvestBy,
      {
        year: this.harvestYear,
        plant: this.harvestPlant,
        variety: this.harvestVariety,
        location: this.harvestLocation,
      },
    );
    const choice = (
      key:
        "harvestYear" | "harvestPlant" | "harvestVariety" | "harvestLocation",
      title: string,
      items: { id: string; name: string }[],
    ) =>
      html`<label
        >${this.tr(title)}<select
          aria-label=${this.tr(title)}
          .value=${this[key]}
          @change=${(e: Event) => {
            this[key] = (e.target as HTMLSelectElement).value;
          }}
        >
          ${alphabeticalOptions(
            html`
              <option value="">${this.tr("allValues")}</option>
              ${items.map((i) => html`<option value=${i.id} .selected=${i.id === this[key]}>${i.name}</option>`)}
            `,
            this.language,
          )}
        </select></label
      >`;
    const contextOptions = (key: string, name: string) => {
      const map = new Map<string, string>();
      for (const e of entries) {
        const context = e.data.harvest_context as Data;
        map.set(String(context[key] || "_"), String(context[name] || "—"));
      }
      return [...map]
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name, this.language));
    };
    const fmt = (v: number | null, digits = 6) =>
      v === null
        ? "—"
        : v.toLocaleString(this.language, { maximumFractionDigits: digits });
    return html`<section class="panel harvest-analysis">
      <h2>${this.tr("cultureView_harvest")}</h2>
      <p class="muted">${this.tr("harvestUnitsHint")}</p>
      <details class="harvest-help">
        <summary>${this.tr("calculationHelp")}</summary>
        <p class="notice">${this.tr("harvestAnalysisHint")}</p>
      </details>
      <div class="filters">
        <label
          >${this.tr("groupHarvest")}<select
            aria-label=${this.tr("groupHarvest")}
            .value=${this.harvestBy}
            @change=${(e: Event) => {
              this.harvestBy = (e.target as HTMLSelectElement)
                .value as HarvestBy;
            }}
          >
            ${alphabeticalOptions(
              html`
                ${(["plant", "variety", "location", "year", "culture"] as HarvestBy[]).map((by) => html`<option value=${by} .selected=${this.harvestBy === by}>${this.tr("group_" + by)}</option>`)}
              `,
              this.language,
            )}
          </select></label
        >
        ${choice(
          "harvestYear",
          "harvestYear",
          years.map((y) => ({ id: y, name: y })),
        )}
        <details class="harvest-extra">
          <summary>${this.tr("moreHarvestFilters")}</summary>
          <div class="filters">
            ${choice("harvestPlant", "harvestPlant", contextOptions("plant_id", "plant_name"))}${choice("harvestVariety", "harvestVariety", contextOptions("variety_id", "variety_name"))}${choice("harvestLocation", "harvestLocation", contextOptions("location_id", "location_name"))}
          </div>
        </details>
      </div>
      <div
        class="harvest-table-scroll"
        tabindex="0"
        role="region"
        aria-label=${this.tr("cultureView_harvest")}
      >
        <table class="harvest-table">
          <thead>
            <tr>
              ${["groupHarvest", "singleHarvests", "totalWeight", "totalPieces", "weightPerPlant", "piecesPerPlant"].map((key) => html`<th scope="col">${this.tr(key)}</th>`)}
            </tr>
          </thead>
          <tbody>
            ${rows.map(
              (row) =>
                html`<tr>
                  <th scope="row">${row.label}</th>
                  <td>${row.harvests}</td>
                  <td>${fmt(row.kg)} kg</td>
                  <td>${fmt(row.pieces, 0)}</td>
                  <td>
                    ${fmt(row.kgPerPlant)}${row.kgPerPlant === null ? "" : " kg"}
                  </td>
                  <td>${fmt(row.piecesPerPlant, 3)}</td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>
      ${!rows.length ? html`<p>${this.tr("noHarvests")}</p>` : nothing}
    </section>`;
  }
  private renderSeeds(): TemplateResult {
    const states = ["available", "buy", "unneeded", "unplanned"];
    const rows = this.plantList
      .filter(
        (p) =>
          text(p, "name")
            .toLocaleLowerCase(this.language)
            .includes(this.seedQuery.toLocaleLowerCase(this.language)) &&
          (!this.seedFilter ||
            this.seedDraft.has(p.id) ||
            this.seedFlight.has(p.id) ||
            this.seedState(p) === this.seedFilter),
      )
      .sort((a, b) =>
        text(a, "name").localeCompare(text(b, "name"), this.language),
      );
    return html`<p>${this.tr("seedIntro")}</p>
      <div class="filters">
        <label
          >${this.tr("search")}<input
            type="search"
            .value=${this.seedQuery}
            @input=${(e: Event) => {
              this.seedQuery = (e.target as HTMLInputElement).value;
            }} /></label
        ><label
          >${this.tr("seedFilter")}<select
            aria-label=${this.tr("seedFilter")}
            .value=${this.seedFilter}
            @change=${(e: Event) => {
              this.seedFilter = (e.target as HTMLSelectElement).value;
            }}
          >
            ${alphabeticalOptions(
              html`
                <option value="">${this.tr("seedAll")}</option>
                ${states.map((state) => html`<option value=${state} .selected=${this.seedFilter === state}>${this.tr("seed_" + state)}</option>`)}
              `,
              this.language,
            )}
          </select></label
        >
      </div>
      <p class="muted">${this.tr("seedHint")}</p>
      ${
        this.editable
          ? html`<div class="toolbar seed-save">
              <span role="status" class="seed-save-status"
                >${this.seedSaving ? this.tr("seedSaving") : this.seedFailed ? this.tr("seedSaveFailed") : ""}</span
              >${
                this.seedFailed
                  ? html`<div class="actions">
                      <button
                        ?disabled=${this.seedSaving}
                        @click=${() => {
                          this.resetSeeds();
                          this.error = "";
                          void this.refresh();
                        }}
                      >
                        ${this.tr("discardSeed")}</button
                      ><button
                        class="primary"
                        ?disabled=${this.seedSaving || !this.seedDraft.size}
                        @click=${() => this.saveSeedInventory(true)}
                      >
                        ${this.tr("retrySeed")}
                      </button>
                    </div>`
                  : nothing
              }
            </div>`
          : nothing
      }
      <div
        class="seed-scroll"
        tabindex="0"
        role="region"
        aria-label=${this.tr("seeds")}
      >
        <table class="seed-table">
          <thead>
            <tr>
              <th scope="col">${this.tr("plants")}</th>
              ${states.map((state) => html`<th scope="col">${this.tr("seed_" + state)}</th>`)}
              <th scope="col">${this.tr("seedLots")}</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map(
              (plant) =>
                html`<tr>
                    <th scope="row">
                      <button
                        class="link stock-open"
                        aria-label=${`${this.tr("manageStock")}: ${text(plant, "name")}`}
                        @click=${async () => {
                          this.stockPlant =
                            this.stockPlant === plant.id ? "" : plant.id;
                          await this.updateComplete;
                          this.renderRoot
                            .querySelector("#seed-lots")
                            ?.scrollIntoView({ block: "nearest" });
                        }}
                      >
                        ${text(plant, "name")}
                      </button>
                    </th>
                    ${states.map(
                      (state) =>
                        html`<td>
                          <label class="seed-choice"
                            ><input
                              type="radio"
                              name=${`seed-${plant.id}`}
                              aria-label=${`${text(plant, "name")}: ${this.tr("seed_" + state)}`}
                              .checked=${live(this.seedState(plant) === state)}
                              ?disabled=${!this.editable || this.busy}
                              @change=${() => this.changeSeed(plant, state)}
                          /></label>
                        </td>`,
                    )}
                    <td>
                      <button
                        aria-label=${`${this.tr("seedLots")}: ${text(plant, "name")}`}
                        @click=${async () => {
                          this.stockPlant =
                            this.stockPlant === plant.id ? "" : plant.id;
                          await this.updateComplete;
                          this.renderRoot
                            .querySelector("#seed-lots")
                            ?.scrollIntoView({ block: "nearest" });
                        }}
                      >
                        ${this.tables.seed_lots.filter((l) => text(l, "plant_id") === plant.id).length}
                        · ${this.tr("manageStock")}
                      </button>
                    </td>
                  </tr>
                  ${
                    this.stockPlant === plant.id
                      ? html`<tr class="stock-expanded">
                          <td colspan="6">
                            <div class="stock-expanded-body">
                              ${this.renderSeedLots()}
                            </div>
                          </td>
                        </tr>`
                      : nothing
                  }`,
            )}
          </tbody>
        </table>
      </div>
      ${!rows.length ? this.empty("noResults") : nothing}`;
  }
  private overviewTaskTitle(task: Entity): string {
    const title = text(task, "title");
    const activity = text(task, "activity");
    const suffix = languages
      .map((language) => `: ${label(language, activity)}`)
      .find(
        (value) =>
          title.endsWith(value) && title.slice(0, -value.length).trim(),
      );
    return suffix ? title.slice(0, -suffix.length).trimEnd() : title;
  }
  private renderTasks(all = true): TemplateResult {
    const tasks = this.tables.tasks
      .filter((task) => all || !task.data.completed)
      .sort((a, b) => text(a, "date").localeCompare(text(b, "date")));
    return html`${
      tasks.length
        ? (all ? tasks : tasks.slice(0, 6)).map((task) => {
            const culture = this.tables.cultivations.find(
              (record) => record.id === text(task, "cultivation_id"),
            );
            const plantId = text(task, "plant_id") || text(culture, "plant_id");
            const plant = all
              ? undefined
              : this.tables.plants.find((record) => record.id === plantId);
            const window =
              !all && text(task, "activity") === "prune"
                ? this.tables.growing_windows.find(
                    (record) => record.id === text(task, "source_window_id"),
                  )
                : undefined;
            const gallery = window ? this.pruningGallery(window) : nothing;
            const notes = text(task, "notes").trim();
            const legacyImage = text(plant, "image_data");
            const photo = plant?.image_present || isImage(legacyImage);
            return html`<article
              class=${`item task-card ${all ? "" : "overview-task"}${photo ? " with-task-photo" : ""}`}
              id=${`task-${task.id}`}
              tabindex="-1"
            >
              <div class="date-tile">
                <strong>${text(task, "date").slice(8)}</strong
                ><small
                  >${monthLabel(Number(text(task, "date").slice(0, 4)), Number(text(task, "date").slice(5, 7)), this.language, true)}</small
                >
              </div>
              ${
                plant?.image_present
                  ? html`<garden-journal-photo
                      class="task-photo"
                      passive
                      .api=${this.api}
                      .record=${plant}
                      .table=${"plants"}
                      .language=${this.language}
                    ></garden-journal-photo>`
                  : photo
                    ? html`<img
                        class="task-photo"
                        src=${legacyImage}
                        alt=""
                        loading="lazy"
                      />`
                    : nothing
              }
              <div class="item-content">
                <h3>
                  ${all ? text(task, "title") : this.overviewTaskTitle(task)}
                </h3>
                <small
                  >${this.lab(text(task, "activity"))} ·
                  ${taskDateLabel(task, this.language)}</small
                >${all && text(task, "notes") ? html`<p>${text(task, "notes")}</p>` : nothing}${task.data.completed ? html`<span class="badge">${this.tr("completed")}</span>` : nothing}
              </div>
              ${
                !all && (notes || gallery !== nothing)
                  ? html`<details class="window-notes task-notes">
                      <summary>
                        ${this.tr(notes ? "notes" : "pruningImages")}
                      </summary>
                      ${notes ? html`<p>${notes}</p>` : nothing} ${gallery}
                    </details>`
                  : nothing
              }
              ${all ? this.renderTaskActions(task) : html`<div class="task-actions">${this.renderTaskActions(task)}</div>`}
            </article>`;
          })
        : html`<p class="empty">${this.tr("noTasks")}</p>`
    }`;
  }
  private renderTaskActions(task: Entity): TemplateResult {
    return html`${!task.data.completed && (task.data.personal_generated || this.editable) ? html`<button aria-label=${`${this.tr("postponeTask")}: ${text(task, "title")}`} ?disabled=${this.busy} @click=${() => this.openPostpone(task)}>${this.tr("postponeTask")}</button>` : nothing}
    ${task.data.personal_generated ? html`<span class="badge">${this.tr("personalTask")}</span><button class="icon" aria-label=${this.tr(task.data.completed ? "undoTask" : "taskDone")} ?disabled=${this.busy} @click=${() => this.toggleTask(task)}>${icon("check")}</button>` : this.editable ? html`<button class="icon" aria-label=${this.tr(task.data.completed ? "undoTask" : "taskDone")} ?disabled=${this.busy} @click=${() => this.toggleTask(task)}>${icon("check")}</button><button @click=${() => this.startEditor("tasks", task)}>${this.tr("edit")}</button>` : nothing}`;
  }
  private calendarWindows(): Entity[] {
    const ids = new Set(this.filteredPlants(true).map((p) => p.id));
    return this.tables.growing_windows
      .filter(
        (w) =>
          ids.has(text(w, "plant_id")) &&
          this.calendarActivityMatches(text(w, "activity")),
      )
      .sort((a, b) => this.compareWindows(a, b));
  }

  private shiftCalendar(direction: number): void {
    if (this.calendarMode === "week")
      this.anchor = addDays(this.anchor || this.today, direction * 7);
    else if (this.calendarMode === "year")
      this.anchor = `${Math.min(9998, Math.max(1, this.year + direction))}-01-01`;
    else {
      const day = new Date(
        Date.UTC(this.year, this.month - 1 + direction, 1, 12),
      );
      this.anchor = day.toISOString().slice(0, 10);
    }
  }
  private renderCalendar(): TemplateResult {
    const windows = this.calendarWindows();
    const months = Array.from({ length: 12 }, (_, i) => i + 1);
    return html`${this.renderFilters(true)}
      <div class="toolbar calendar-toolbar">
        <div class="segmented" aria-label=${this.tr("calendar")}>
          ${(["year", "month", "week"] as const).map(
            (mode) =>
              html`<button
                aria-pressed=${this.calendarMode === mode}
                @click=${() => {
                  this.calendarMode = mode;
                }}
              >
                ${this.tr(mode)}
              </button>`,
          )}
        </div>
        <div class="calendar-navigation">
          <button
            class="icon"
            aria-label=${this.tr("previous")}
            @click=${() => this.shiftCalendar(-1)}
          >
            ‹</button
          >${
            this.calendarMode === "year"
              ? html`<label
                  >${this.tr("selectedYear")}<input
                    type="number"
                    min="1"
                    max="9998"
                    .value=${String(this.year)}
                    @change=${(e: Event) => {
                      const value = Number(
                        (e.target as HTMLInputElement).value,
                      );
                      if (value >= 1 && value <= 9998)
                        this.anchor = `${String(value).padStart(4, "0")}-01-01`;
                    }}
                /></label>`
              : html`<label
                  >${this.tr(this.calendarMode === "month" ? "selectedMonth" : "selectedWeek")}<input
                    type=${this.calendarMode === "month" ? "month" : "date"}
                    .value=${this.calendarMode === "month" ? (this.anchor || this.today).slice(0, 7) : this.anchor || this.today}
                    @change=${(e: Event) => {
                      const value = (e.target as HTMLInputElement).value;
                      if (value)
                        this.anchor =
                          this.calendarMode === "month" ? `${value}-01` : value;
                    }}
                /></label>`
          }<button
            class="icon"
            aria-label=${this.tr("next")}
            @click=${() => this.shiftCalendar(1)}
          >
            ›</button
          ><button
            class="calendar-today"
            @click=${() => {
              this.anchor = this.today;
            }}
          >
            ${this.tr("today")}
          </button>
        </div>
      </div>
      <div class="legend" role="group" aria-label=${this.tr("quickActivities")}>
        ${activities.map((activity) => {
          const selected =
            this.calendarActivities.length === 1 &&
            this.calendarActivities[0] === activity;
          return html`<button
            type="button"
            class=${activity}
            aria-pressed=${selected}
            title=${selected ? this.tr("allActivities") : `${this.tr("showOnly")} ${this.lab(activity)}`}
            @click=${() => {
              this.calendarActivities = selected ? [] : [activity];
            }}
          >
            <span class="dot"></span>${this.lab(activity)}
          </button>`;
        })}
      </div>
      ${
        this.calendarMode === "year"
          ? html`<p class="muted">${this.tr("yearlyHint")}</p>
              <div
                class="year-scroll"
                tabindex="0"
                aria-label=${`${this.tr("year")} ${this.year}`}
              >
                <div class="year-grid">
                  <div class="month-head">
                    ${this.tr("plants")} · ${this.year}
                  </div>
                  ${months.map((month) => html`<div class="month-head">${monthLabel(this.year, month, this.language, true)}</div>`)}
                  ${windows.map(
                    (window) =>
                      html`<button
                          class="row-title"
                          @click=${() => {
                            this.selected = {
                              kind: "window",
                              id: window.id,
                            };
                          }}
                        >
                          ${this.nameFor(text(window, "plant_id"), "plants")}<small
                            >${this.lab(text(window, "activity"))} ·
                            ${this.lab(text(window, "environment"))}</small
                          ></button
                        >${months.map((month) =>
                          activeInMonth(window, this.year, month)
                            ? html`<button
                                class=${`year-cell ${text(window, "activity")}`}
                                aria-label=${`${this.nameFor(text(window, "plant_id"), "plants")}, ${this.lab(text(window, "activity"))}, ${monthLabel(this.year, month, this.language)}`}
                                title=${this.windowTooltip(window)}
                                @click=${() => {
                                  this.selected = {
                                    kind: "window",
                                    id: window.id,
                                  };
                                }}
                              >
                                <span aria-hidden="true"
                                  >${monthSegments(window, this.year, month).map((segment) => html`<span class="bar" style=${`left:${segment.offset}%;width:${segment.width}%`}></span>`)}</span
                                >
                              </button>`
                            : html`<div class="year-cell"></div>`,
                        )}`,
                  )}
                </div>
              </div>
              ${!windows.length ? this.empty("noAllWindows") : nothing}`
          : this.calendarMode === "month"
            ? html`<section class="panel">
                <div class="section-head">
                  <h2>${monthLabel(this.year, this.month, this.language)}</h2>
                </div>
                <p class="muted">${this.tr("recommendation")}</p>
                <div class="month-list">
                  ${windows
                    .filter((window) =>
                      activeInMonth(window, this.year, this.month),
                    )
                    .map(
                      (window) =>
                        html`<button
                          type="button"
                          class=${`month-event plant activity ${text(window, "activity")}`}
                          aria-label=${`${this.nameFor(text(window, "plant_id"), "plants")}, ${this.lab(text(window, "activity"))}, ${windowLabel(window, this.language)}`}
                          title=${this.windowTooltip(window)}
                          @click=${() => {
                            this.selected = { kind: "window", id: window.id };
                          }}
                        >
                          <strong class="month-event-title"
                            >${this.nameFor(text(window, "plant_id"), "plants")}</strong
                          >
                          <span
                            class="badge"
                            title=${text(window, "notes") || windowLabel(window, this.language)}
                            >${this.lab(text(window, "activity"))}</span
                          >
                          <small
                            >${windowLabel(window, this.language)} ·
                            ${this.lab(text(window, "environment"))}</small
                          >
                          ${text(window, "regional_notes") ? html`<span class="month-region-note">${text(window, "regional_notes")}</span>` : nothing}
                        </button>`,
                    )}
                </div>
                ${!windows.some((w) => activeInMonth(w, this.year, this.month)) ? this.empty("noWindows") : nothing}
              </section>`
            : this.renderWeek()
      }`;
  }
  private eventActivity(event: Entity, culture: Entity): string {
    const status = text(event, "status");
    if (["planned", "sown"].includes(status)) return text(culture, "method");
    if (status === "planted_out") return "transplant";
    if (["harvesting", "completed"].includes(status)) return "harvest";
    if (status === "pricked_out") return "prick_out";
    return "care";
  }
  private renderWeek(): TemplateResult {
    const days = weekDays(this.anchor || this.today);
    const visible = new Set(this.filteredPlants(true).map((p) => p.id));
    const windows = this.calendarWindows()
      .map((window) => ({
        window,
        segments: windowWeekSegments(window, this.anchor || this.today),
      }))
      .filter(({ segments }) => segments.length);
    return html`<section class="panel" aria-labelledby="week-windows-title">
        <h2 id="week-windows-title">${this.tr("possibleThisWeek")}</h2>
        <p class="muted">${this.tr("recommendation")}</p>
        <div class="week-windows">
          ${windows.map(
            ({ window, segments }) =>
              html`<button
                class=${`week-window ${text(window, "activity")}`}
                title=${this.windowTooltip(window)}
                @click=${() => {
                  this.selected = {
                    kind: "window",
                    id: window.id,
                  };
                }}
              >
                <span
                  ><strong
                    >${this.nameFor(text(window, "plant_id"), "plants")}</strong
                  >
                  <span
                    >${this.lab(text(window, "activity"))} ·
                    ${this.lab(text(window, "environment"))}${text(window, "variety_id") ? ` · ${this.nameFor(text(window, "variety_id"), "varieties")}` : ""}</span
                  ></span
                >
                <small
                  >${segments.map((segment) => (segment.start === segment.end ? formatDate(segment.start, this.language) : `${formatDate(segment.start, this.language)} – ${formatDate(segment.end, this.language)}`)).join(" · ")}</small
                >
              </button>`,
          )}
        </div>
        ${!windows.length ? html`<p class="muted">${this.tr("noWeekWindows")}</p>` : nothing}
      </section>
      <h2 class="week-heading">${this.tr("actualWork")}</h2>
      <div class="scroll" tabindex="0" aria-label=${this.tr("week")}>
        <div class="week-grid">
          ${days.map((day) => {
            const tasks = this.tables.tasks.filter(
              (task) =>
                text(task, "date") === day &&
                this.calendarActivityMatches(text(task, "activity")) &&
                (!text(task, "plant_id") ||
                  visible.has(text(task, "plant_id"))),
            );
            tasks.sort(
              (a, b) =>
                activities.indexOf(text(a, "activity")) -
                activities.indexOf(text(b, "activity")),
            );
            const events = this.tables.cultivation_events.filter(
              (event) =>
                text(event, "date") === day &&
                this.tables.cultivations.some(
                  (c) =>
                    c.id === text(event, "cultivation_id") &&
                    visible.has(text(c, "plant_id")) &&
                    this.calendarActivityMatches(this.eventActivity(event, c)),
                ),
            );
            const appointments = [
              ...tasks.map((record) => ({
                kind: "task" as const,
                record,
                activity: text(record, "activity"),
              })),
              ...events.map((record) => ({
                kind: "event" as const,
                record,
                activity: this.eventActivity(
                  record,
                  this.tables.cultivations.find(
                    (c) => c.id === text(record, "cultivation_id"),
                  )!,
                ),
              })),
            ].sort(
              (a, b) =>
                activities.indexOf(a.activity) -
                  activities.indexOf(b.activity) ||
                a.record.id.localeCompare(b.record.id),
            );
            return html`<section
              class=${`week-day ${day === this.today ? "today" : ""}`}
            >
              <h3>
                ${new Intl.DateTimeFormat(dateLocale(this.language), { weekday: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`))}<br />${formatDate(day, this.language)}
              </h3>
              ${!tasks.length && !events.length ? html`<p class="muted week-empty">${this.tr("noAppointments")}</p>` : nothing}
              ${appointments.map((item) => {
                if (item.kind === "task")
                  return html`<button
                    class=${`week-event ${item.activity}`}
                    ?disabled=${!this.editable && !item.record.data.personal_generated}
                    @click=${async () => {
                      if (item.record.data.personal_generated) {
                        this.navigate("cultures");
                        await this.updateComplete;
                        const task = this.renderRoot.querySelector<HTMLElement>(
                          `#task-${item.record.id}`,
                        );
                        task?.scrollIntoView({ block: "center" });
                        task?.focus({ preventScroll: true });
                      } else this.startEditor("tasks", item.record);
                    }}
                  >
                    ${text(item.record, "title")}${item.record.data.completed ? " ✓" : ""}
                  </button>`;
                const culture = this.tables.cultivations.find(
                  (c) => c.id === text(item.record, "cultivation_id"),
                )!;
                return html`<button
                  class=${`week-event ${item.activity}`}
                  @click=${() => {
                    this.selected = { kind: "culture", id: culture.id };
                  }}
                >
                  ${this.plantName(culture)} ·
                  ${this.lab(text(item.record, "status"))}
                </button>`;
              })}
            </section>`;
          })}
        </div>
      </div>`;
  }
  private renderCultureCard(culture: Entity): TemplateResult {
    const snapshot = culture.data.snapshot as
      { plant?: Data; variety?: Data } | undefined;
    const imageSource = this.cultureImageSource(culture);
    return html`<article class="plant catalog-card culture-card">
      <div class="catalog-card-heading">
        ${this.plantImage(culture, "plant-photo", "cultivations")}
        <div>
          <h2>
            <button
              class="link"
              @click=${() => {
                this.selected = { kind: "culture", id: culture.id };
              }}
            >
              ${this.plantName(culture)}
            </button>
          </h2>
          <i>${String(snapshot?.plant?.botanical_name || "")}</i
          ><span class="badge">${this.lab(this.status(culture))}</span>
          ${imageSource ? html`<small class="culture-image-source muted">${this.tr("imagePreview")}: ${imageSource.table === "cultivation_journal" ? `${this.tr("cultureJournal")} · ${formatDate(text(imageSource.record, "date"), this.language)}` : this.lab(imageSource.table === "varieties" ? "variety_id" : imageSource.table === "plants" ? "plant_id" : "cultivation_id")}${["varieties", "plants"].includes(imageSource.table) ? ` · ${text(imageSource.record, "name")}` : ""}</small>` : nothing}
        </div>
      </div>
      <dl class="catalog-facts">
        <div>
          <dt>${this.tr("sowingDate")}</dt>
          <dd>
            ${formatDate(sowingDate(culture, this.tables.cultivation_events) || text(culture, "date"), this.language)}
          </dd>
        </div>
        <div>
          <dt>${this.tr("variety")}</dt>
          <dd>${String(snapshot?.variety?.name || "—")}</dd>
        </div>
        <div>
          <dt>${this.tr("location_id")}</dt>
          <dd>${this.nameFor(text(culture, "location_id"), "locations")}</dd>
        </div>
        <div>
          <dt>${this.tr("plantCountShort")}</dt>
          <dd>${culture.data.plant_count ?? "—"}</dd>
        </div>
      </dl>
      <div class="actions">
        <button
          class="catalog-details"
          @click=${() => {
            this.selected = { kind: "culture", id: culture.id };
          }}
        >
          ${this.tr("details")}${icon("arrow")}</button
        >${this.editable ? html`<button class="icon" aria-label=${`${this.tr("edit")}: ${this.plantName(culture)}`} @click=${() => this.startEditor("cultivations", culture)}>${icon("edit")}</button><button class="icon" aria-label=${`${this.tr("newEvent")}: ${this.plantName(culture)}`} @click=${() => this.startEditor("cultivation_events", undefined, { cultivation_id: culture.id })}>${icon("plus")}</button>` : nothing}
      </div>
    </article>`;
  }
  private renderCultures(): TemplateResult {
    const cultures = this.tables.cultivations
      .filter((c) =>
        this.cultureScope === "planned"
          ? this.status(c) === "planned"
          : this.cultureScope === "active"
            ? !["planned", "completed", "failed"].includes(this.status(c))
            : !["completed", "failed"].includes(this.status(c)),
      )
      .sort((a, b) => this.compareCultures(a, b));
    if (this.cultureView === "garden")
      return html`${this.cultureTools()}${this.renderGardenMode()}`;
    if (this.cultureView === "harvest")
      return html`${this.cultureTools()}${this.renderHarvestAnalysis()}`;
    return html`${this.cultureTools()}
      <div class="filters culture-scope">
        <label
          >${this.tr("cultureScope")}<select
            aria-label=${this.tr("cultureScope")}
            .value=${this.cultureScope}
            @change=${(e: Event) => {
              this.cultureScope = (e.target as HTMLSelectElement).value;
            }}
          >
            ${alphabeticalOptions(
              html`
                <option
                  value="current"
                  .selected=${this.cultureScope === "current"}
                >
                  ${this.tr("currentCultures")}
                </option>
                <option
                  value="planned"
                  .selected=${this.cultureScope === "planned"}
                >
                  ${this.tr("planned")}
                </option>
                <option
                  value="active"
                  .selected=${this.cultureScope === "active"}
                >
                  ${this.tr("active")}
                </option>
              `,
              this.language,
            )}
          </select></label
        >
      </div>
      ${
        cultures.length
          ? html`<div class="grid">
              ${cultures.map((culture) => this.renderCultureCard(culture))}
            </div>`
          : this.empty(
              this.cultureScope === "current"
                ? "emptyCultures"
                : "noCulturesMatch",
            )
      }
      <section class="panel" style="margin-top:24px">
        <div class="section-head">
          <h2>${this.tr("allTasks")}</h2>
          ${this.editable ? html`<button @click=${() => this.startEditor("tasks")}>${icon("plus")}${this.tr("newTask")}</button>` : nothing}
        </div>
        ${this.renderTasks()}
      </section>`;
  }
  private renderHistory(
    records = this.tables.cultivations,
    compact = false,
  ): TemplateResult {
    const years = [
      ...new Set(
        records.map((c) =>
          (
            sowingDate(c, this.tables.cultivation_events) || text(c, "date")
          ).slice(0, 4),
        ),
      ),
    ]
      .sort()
      .reverse();
    const visible = records
      .filter(
        (c) =>
          (compact ||
            !this.historySuccessOnly ||
            text(c, "result") === "successful") &&
          (compact ||
            !this.historyPlant ||
            text(c, "plant_id") === this.historyPlant) &&
          (compact ||
            !this.historyYear ||
            (
              sowingDate(c, this.tables.cultivation_events) || text(c, "date")
            ).startsWith(this.historyYear)),
      )
      .sort((a, b) =>
        (
          sowingDate(b, this.tables.cultivation_events) || text(b, "date")
        ).localeCompare(
          sowingDate(a, this.tables.cultivation_events) || text(a, "date"),
        ),
      );
    return html`${
      !compact
        ? html`<p class="notice">${this.tr("observationHint")}</p>
            <label class="check history-success-filter"
              ><input
                type="checkbox"
                .checked=${this.historySuccessOnly}
                @change=${(e: Event) => {
                  this.historySuccessOnly = (
                    e.target as HTMLInputElement
                  ).checked;
                }}
              />${this.tr("historySuccessOnly")}</label
            >
            <div class="filters">
              <label
                >${this.tr("plant_id")}<select
                  @change=${(e: Event) => {
                    this.historyPlant = (e.target as HTMLSelectElement).value;
                  }}
                >
                  ${alphabeticalOptions(
                    html`
                      <option value="">${this.tr("allPlants")}</option>
                      ${this.tables.plants.map((p) => html`<option value=${p.id} .selected=${this.historyPlant === p.id}>${text(p, "name")}</option>`)}
                    `,
                    this.language,
                  )}
                </select></label
              ><label
                >${this.tr("year")}<select
                  @change=${(e: Event) => {
                    this.historyYear = (e.target as HTMLSelectElement).value;
                  }}
                >
                  ${alphabeticalOptions(
                    html`
                      <option value="">${this.tr("history")}</option>
                      ${years.map((year) => html`<option value=${year} .selected=${this.historyYear === year}>${year}</option>`)}
                    `,
                    this.language,
                  )}
                </select></label
              >
            </div>`
        : nothing
    }
    ${
      visible.length
        ? html`<div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>${this.tr("plant_id")}</th>
                  <th>${this.tr("sowingDate")}</th>
                  <th>${this.tr("method")}</th>
                  <th>${this.tr("location_id")}</th>
                  <th>${this.tr("result")}</th>
                  <th>${this.tr("details")}</th>
                </tr>
              </thead>
              <tbody>
                ${visible.map(
                  (c) =>
                    html`<tr>
                      <td>${this.plantName(c)}</td>
                      <td>
                        ${formatDate(sowingDate(c, this.tables.cultivation_events), this.language)}${!sowingDate(c, this.tables.cultivation_events) ? html`<small> ${this.tr("planned")}</small>` : nothing}
                      </td>
                      <td>${this.lab(text(c, "method"))}</td>
                      <td>
                        ${this.nameFor(text(c, "location_id"), "locations")}
                      </td>
                      <td>
                        <span class=${`badge ${text(c, "result") || "unknown"}`}
                          >${this.lab(text(c, "result") || "unknown")}</span
                        >
                      </td>
                      <td>
                        <button
                          @click=${() => {
                            this.selected = { kind: "culture", id: c.id };
                          }}
                        >
                          ${this.tr("details")}
                        </button>
                      </td>
                    </tr>`,
                )}
              </tbody>
            </table>
          </div>`
        : this.empty("emptyHistory")
    }`;
  }
  private async loadPersonalReminders(): Promise<void> {
    if (
      !this.api ||
      !this.capabilities?.reminders ||
      this.busy ||
      this.reminderSaving
    )
      return;
    const generation = ++this.preferencesGeneration;
    const connection = this.connectionGeneration;
    try {
      const value =
        await this.api.command<PersonalReminders>("get_user_reminders");
      if (
        generation === this.preferencesGeneration &&
        connection === this.connectionGeneration &&
        this.isConnected
      ) {
        this.personalReminders = value;
        this.reminderConfirmed = value;
      }
    } catch (error) {
      if (
        generation === this.preferencesGeneration &&
        connection === this.connectionGeneration
      )
        this.error = errorText(this.language, error);
    }
  }
  private reminderView(
    value: PersonalReminders,
    pending: Map<string, ReminderChange>,
  ): PersonalReminders {
    const cells = { ...value.cells };
    for (const change of pending.values()) {
      if (cells[change.plant_id]?.[change.activity] !== undefined)
        cells[change.plant_id] = {
          ...cells[change.plant_id],
          [change.activity]: change.enabled,
        };
    }
    return { ...value, cells };
  }
  private setPersonalReminder(
    plant_id: string,
    activity: string,
    enabled: boolean,
  ): void {
    if (!this.api || !this.personalReminders || this.busy) return;
    this.preferencesGeneration++;
    this.reminderPending.set(JSON.stringify([plant_id, activity]), {
      plant_id,
      activity,
      enabled,
    });
    this.personalReminders = this.reminderView(
      this.personalReminders,
      this.reminderPending,
    );
    this.reminderSaving = true;
    this.error = "";
    if (this.reminderTimer) clearTimeout(this.reminderTimer);
    if (!this.reminderFlush)
      this.reminderTimer = setTimeout(() => {
        void this.flushReminderChanges();
      }, 80);
  }
  private flushReminderChanges(): Promise<boolean> {
    if (this.reminderTimer) clearTimeout(this.reminderTimer);
    this.reminderTimer = undefined;
    if (this.reminderFlush) return this.reminderFlush;
    if (!this.api || !this.reminderPending.size) return Promise.resolve(true);
    const api = this.api,
      connection = this.connectionGeneration,
      queue = this.reminderPending;
    let confirmed = this.reminderConfirmed ?? this.personalReminders!;
    const run = (async (): Promise<boolean> => {
      let success = true;
      while (queue.size) {
        const batch = [...queue.values()].slice(0, 500);
        for (const change of batch)
          queue.delete(JSON.stringify([change.plant_id, change.activity]));
        try {
          confirmed = await api.command<PersonalReminders>(
            "set_user_reminders",
            { changes: batch },
          );
          if (connection === this.connectionGeneration && this.isConnected) {
            this.reminderConfirmed = confirmed;
            this.personalReminders = this.reminderView(confirmed, queue);
            this.reminderTasksDirty = true;
            this.reminderTaskVersion++;
          }
        } catch (error) {
          success = false;
          if (connection === this.connectionGeneration && this.isConnected) {
            this.personalReminders = this.reminderView(confirmed, queue);
            this.error = errorText(this.language, error);
          } else
            console.error(
              "Garden Planner: queued reminder changes could not be saved.",
            );
        }
      }
      if (connection === this.connectionGeneration && this.isConnected) {
        this.reminderSaving = false;
        if (success) this.announce("saved");
      }
      return success;
    })();
    this.reminderFlush = run;
    void run.then(() => {
      if (this.reminderFlush === run) this.reminderFlush = undefined;
    });
    return run;
  }
  private async refreshReminderTasks(): Promise<boolean> {
    if (!this.api) return false;
    const connection = this.connectionGeneration,
      generation = ++this.loadGeneration,
      version = this.reminderTaskVersion;
    try {
      const tasks = await this.api.command<Entity[]>("list", {
        table: "tasks",
      });
      if (
        connection !== this.connectionGeneration ||
        generation !== this.loadGeneration ||
        !this.isConnected
      )
        return false;
      this.tables = { ...this.tables, tasks };
      if (version === this.reminderTaskVersion) this.reminderTasksDirty = false;
      return true;
    } catch (error) {
      if (connection === this.connectionGeneration)
        this.error = errorText(this.language, error);
      return false;
    }
  }
  private renderPersonalReminders(): TemplateResult {
    const preferences = this.personalReminders;
    if (!this.capabilities?.reminders)
      return html`<p class="notice">${this.tr("personalUnavailable")}</p>`;
    if (!preferences) return html`<p role="status">${this.tr("loading")}</p>`;
    const plants = this.plantList
      .filter((plant) =>
        text(plant, "name")
          .toLocaleLowerCase(this.language)
          .includes(this.reminderQuery.toLocaleLowerCase(this.language)),
      )
      .sort((a, b) =>
        text(a, "name").localeCompare(text(b, "name"), this.language),
      );
    return html`<section class="panel">
      <p>${this.tr("personalIntro")}</p>
      <p class="notice">
        ${this.tr(preferences.global_enabled ? "personalGlobalOn" : "personalGlobalOff")}
        ${this.tr(preferences.personal_destinations ? "personalChannelOn" : "personalChannelOff")}
      </p>
      ${preferences.shared_channel_enabled ? html`<p class="notice">${this.tr("personalSharedHint")}</p>` : nothing}
      <label
        >${this.tr("search")}<input
          type="search"
          .value=${this.reminderQuery}
          @input=${(event: Event) => {
            this.reminderQuery = (event.target as HTMLInputElement).value;
          }}
      /></label>
      <p role="status" class="reminder-save-status">
        ${this.reminderSaving ? this.tr("savingReminders") : ""}
      </p>
      <p class="matrix-scroll-hint muted">${this.tr("matrixScrollHint")}</p>
      <div
        class="reminders-scroll"
        tabindex="0"
        role="region"
        aria-label=${this.tr("reminders")}
      >
        <table class="reminders-table">
          <thead>
            <tr>
              <th scope="col">${this.tr("plants")}</th>
              ${activities.map((activity) => html`<th scope="col">${this.lab(activity)}</th>`)}
            </tr>
          </thead>
          <tbody>
            ${repeat(
              plants,
              (plant) => plant.id,
              (plant) =>
                guard(
                  [
                    plant,
                    preferences.cells[plant.id],
                    this.busy,
                    this.language,
                  ],
                  () =>
                    html`<tr>
                      <th scope="row" title=${text(plant, "name")}>
                        ${text(plant, "name")}
                      </th>
                      ${activities.map((activity) => {
                        const available =
                          preferences.cells[plant.id]?.[activity] !== undefined;
                        const checked =
                          preferences.cells[plant.id]?.[activity] ?? false;
                        return html`<td
                          class=${available ? "" : "reminder-unavailable"}
                          title=${!available ? this.tr("personalNoWindow") : ""}
                        >
                          <input
                            type="checkbox"
                            aria-label=${`${text(plant, "name")}: ${this.lab(activity)}`}
                            .checked=${live(checked)}
                            ?disabled=${!available || this.busy}
                            @change=${(event: Event) => void this.setPersonalReminder(plant.id, activity, (event.target as HTMLInputElement).checked)}
                          />
                        </td>`;
                      })}
                    </tr>`,
                ),
            )}
          </tbody>
        </table>
      </div>
      ${!plants.length ? html`<p class="muted">${this.tr("noResults")}</p>` : nothing}
      <p class="muted">${this.tr("personalHint")}</p>
    </section>`;
  }
  private renderLocations(): TemplateResult {
    return html`${
      this.tables.locations.length
        ? html`<div class="grid">
            ${this.tables.locations.map(
              (location) =>
                html`<article class="plant">
                  <div class="plant-title">
                    <span class="plant-symbol">${icon("locations")}</span>
                    <h3>${text(location, "name")}</h3>
                  </div>
                  <p class="muted">
                    ${text(location, "location_type")} ·
                    ${text(location, "light")}
                  </p>
                  <p>
                    ${text(location, "description") || text(location, "soil") || this.tr("noNotes")}
                  </p>
                  ${
                    text(location, "sensor_entity_id")
                      ? html`<p class="break">
                          <small
                            >${this.lab(text(location, "measurement_kind"))}<br />${text(location, "sensor_entity_id")}</small
                          >
                        </p>`
                      : nothing
                  }${text(location, "sensor_entity_id") ? this.renderTemperature(location) : nothing}
                  ${location.data.archived ? html`<span class="badge unknown">${this.tr("archived")}</span>` : nothing}${
                    this.editable
                      ? html`<div class="actions">
                          <button
                            @click=${() => this.startEditor("locations", location)}
                          >
                            ${this.tr("edit")}</button
                          ><button
                            @click=${() => this.archive(location, "locations")}
                          >
                            ${this.tr(location.data.archived ? "unarchive" : "archive")}</button
                          ><button
                            class="danger"
                            @click=${() => {
                              this.deleting = {
                                table: "locations",
                                record: location,
                              };
                            }}
                          >
                            ${this.tr("delete")}
                          </button>
                        </div>`
                      : nothing
                  }
                </article>`,
            )}
          </div>`
        : this.empty("emptyLocations", "", "newLocation", () =>
            this.startEditor("locations"),
          )
    }`;
  }
  private renderData(data: Data, omit: string[] = []): TemplateResult {
    return html`<dl>
      ${Object.entries(data)
        .filter(
          ([key, value]) =>
            !omit.includes(key) &&
            key !== "seed_state" &&
            key !== "image_data" &&
            key !== "pruning_images" &&
            value !== undefined &&
            value !== null &&
            value !== "" &&
            !key.endsWith("_id") &&
            typeof value !== "object",
        )
        .map(([key, value]) => {
          const formatted =
            key === "category"
              ? this.categoryLabel(String(value))
              : [
                    "method",
                    "environment",
                    "initial_status",
                    "result",
                    "germination_result",
                    "harvest_result",
                    "measurement_kind",
                  ].includes(key)
                ? this.lab(String(value))
                : typeof value === "boolean"
                  ? value
                    ? "✓"
                    : "—"
                  : [
                        "best_before",
                        "opened_on",
                        "germination_tested_on",
                      ].includes(key)
                    ? formatDate(String(value), this.language)
                    : String(value);
          return html`<dt>${this.tr(key)}</dt>
            <dd>${formatted}</dd>`;
        })}
    </dl>`;
  }
  private windowTooltip(window: Entity): string {
    const notes = text(window, "notes");
    return `${windowLabel(window, this.language)}${notes ? `\n\n${notes}` : ""}`;
  }
  private renderWindowDetail(id: string): TemplateResult {
    const window = this.tables.growing_windows.find((w) => w.id === id);
    const plant = window
      ? this.tables.plants.find((p) => p.id === text(window, "plant_id"))
      : undefined;
    const notes = text(window, "notes");
    const preview =
      notes.length > 360 ? `${notes.slice(0, 360).trimEnd()}…` : notes;
    const extras =
      window &&
      ["regional_notes", "source", "source_url"].some((key) =>
        text(window, key),
      );
    return html`<dialog
      id="detail-dialog"
      aria-labelledby="detail-title"
      @close=${() => {
        this.selected = null;
      }}
    >
      <div class="dialog-head">
        <div>
          <small>${this.tr("windowDetail")}</small>
          <h2 id="detail-title">
            ${window && plant ? `${this.lab(text(window, "activity"))} · ${text(plant, "name")}` : this.tr("windowDetail")}
          </h2>
        </div>
        <button
          class="icon"
          aria-label=${this.tr("close")}
          @click=${() => {
            this.selected = null;
          }}
        >
          ${icon("close")}
        </button>
      </div>
      <div class="dialog-body calendar-detail-body">
        ${this.error ? html`<p class="notice error" role="alert">${this.error}</p>` : nothing}
        ${
          window && plant
            ? html` <section
                  class=${`calendar-window-card ${text(window, "activity")}`}
                  aria-label=${this.tr("windowDetail")}
                >
                  <small>${this.tr("recurringWindow")}</small>
                  <h3 class="calendar-window-dates">
                    ${windowLabel(window, this.language)}
                  </h3>
                  <div class="calendar-window-badges">
                    <span class="badge"
                      >${this.lab(text(window, "environment"))}</span
                    >
                    ${text(window, "method") && text(window, "method") !== text(window, "activity") ? html`<span class="badge">${this.lab(text(window, "method"))}</span>` : nothing}
                  </div>
                  ${
                    notes
                      ? html`<div class="calendar-window-note">
                          <h3>${this.tr("notes")}</h3>
                          <p>${preview}</p>
                          ${
                            notes.length > 360
                              ? html`<details>
                                  <summary>
                                    ${this.tr("fullWindowNote")}
                                  </summary>
                                  <p>${notes}</p>
                                </details>`
                              : nothing
                          }
                        </div>`
                      : nothing
                  }
                  ${
                    extras
                      ? html`<details>
                          <summary>${this.tr("windowExtra")}</summary>
                          ${this.renderData({ regional_notes: window.data.regional_notes, source: window.data.source, source_url: window.data.source_url })}
                        </details>`
                      : nothing
                  }
                  ${this.pruningGallery(window)}
                  ${this.editable ? html`<button type="button" @click=${() => this.startEditor("growing_windows", window)}>${icon("edit")}${this.tr("editWindow")}</button>` : nothing}
                </section>
                <section
                  class="calendar-plant-profile"
                  aria-labelledby="calendar-plant-profile-title"
                >
                  <div class="section-head">
                    <div>
                      <small>${this.tr("plantProfile")}</small>
                      <h3 id="calendar-plant-profile-title">
                        ${text(plant, "name")}
                      </h3>
                    </div>
                    <button
                      type="button"
                      class="link"
                      @click=${() => {
                        this.selected = { kind: "plant", id: plant.id };
                      }}
                    >
                      ${this.tr("openPlant")}${icon("arrow")}
                    </button>
                  </div>
                  ${this.renderPlantSummary(plant)}
                  <details class="plant-full-information">
                    <summary>${this.tr("allPlantInformation")}</summary>
                    ${this.renderData(plant.data, ["name", "botanical_name"])}
                  </details>
                </section>`
            : html`<p role="alert">${this.tr("not_found")}</p>`
        }
      </div>
    </dialog>`;
  }
  private renderDetail(): TemplateResult {
    const selected = this.selected;
    if (selected?.kind === "window")
      return this.renderWindowDetail(selected.id);
    const record = selected
      ? this.tables[selected.kind === "plant" ? "plants" : "cultivations"].find(
          (r) => r.id === selected.id,
        )
      : undefined;
    return html`<dialog
      id="detail-dialog"
      aria-labelledby="detail-title"
      @close=${() => {
        this.selected = null;
      }}
    >
      ${
        selected && record
          ? html`<div class="dialog-head">
                <div>
                  <small
                    >${this.tr(selected.kind === "plant" ? "plantDetail" : "cultivationDetail")}</small
                  >
                  <h2 id="detail-title">
                    ${selected.kind === "plant" ? text(record, "name") : this.plantName(record)}
                  </h2>
                </div>
                <button
                  class="icon"
                  aria-label=${this.tr("close")}
                  @click=${() => {
                    this.selected = null;
                  }}
                >
                  ${icon("close")}
                </button>
              </div>
              <div class="dialog-body">
                ${this.error ? html`<p class="notice error" role="alert">${this.error}</p>` : nothing}
                ${
                  this.editable
                    ? html`<div
                        class=${selected.kind === "plant" ? "actions plant-detail-actions" : "actions"}
                      >
                        <button
                          @click=${() => this.startEditor(selected.kind === "plant" ? "plants" : "cultivations", record)}
                        >
                          ${this.tr("edit")}</button
                        >${selected.kind === "plant" ? html`<button @click=${() => this.duplicate(record)} ?disabled=${this.busy}>${this.tr("duplicate")}</button><button @click=${() => this.archive(record, "plants")} ?disabled=${this.busy}>${this.tr(record.data.archived ? "unarchive" : "archive")}</button>` : html`<button class="primary" @click=${() => this.startEditor("cultivation_events", undefined, { cultivation_id: record.id })}>${icon("plus")}${this.tr("newEvent")}</button>`}<button
                          class="danger"
                          @click=${() => {
                            this.deleting = {
                              table:
                                selected.kind === "plant"
                                  ? "plants"
                                  : "cultivations",
                              record,
                            };
                          }}
                        >
                          ${this.tr("delete")}
                        </button>
                      </div>`
                    : nothing
                }
                ${selected.kind === "plant" ? this.renderPlantDetail(record) : this.renderCultureDetail(record)}
              </div>`
          : selected
            ? html`<div class="dialog-body">
                <p role="alert">${this.tr("not_found")}</p>
                <button
                  @click=${() => {
                    this.selected = null;
                  }}
                >
                  ${this.tr("close")}
                </button>
              </div>`
            : nothing
      }
    </dialog>`;
  }
  private renderPlantSummary(plant: Entity): TemplateResult {
    const data = plant.data;
    const number = (key: string) =>
      typeof data[key] === "number"
        ? (data[key] as number).toLocaleString(this.language, {
            maximumFractionDigits: 20,
          })
        : "—";
    const range = (low: string, high: string, unit: string) =>
      typeof data[low] === "number" || typeof data[high] === "number"
        ? `${number(low)} – ${number(high)} ${unit}`
        : "";
    const days = this.tr("days");
    const optimal = range(
      "germination_optimal_min_c",
      "germination_optimal_max_c",
      "°C",
    );
    const facts: [string, string][] = [
      [
        optimal ? "optimalGermination" : "germinationLimits",
        optimal || range("germination_min_c", "germination_max_c", "°C"),
      ],
      [
        "germinationDuration",
        range("germination_days_min", "germination_days_max", days),
      ],
      [
        "depth_cm",
        typeof data.depth_cm === "number" ? `${number("depth_cm")} cm` : "",
      ],
      [
        "plantRowSpacing",
        typeof data.spacing_cm === "number" ||
        typeof data.row_spacing_cm === "number"
          ? `${number("spacing_cm")} / ${number("row_spacing_cm")} cm`
          : "",
      ],
      [
        "cultivationDuration",
        range("duration_days_min", "duration_days_max", days),
      ],
      ["site", text(plant, "site")],
    ];
    return html`<div class="plant-summary-heading">
        ${text(plant, "botanical_name") ? html`<p><i>${text(plant, "botanical_name")}</i></p>` : nothing}
        ${text(plant, "category") ? html`<span class="badge">${this.categoryLabel(text(plant, "category"))}</span>` : nothing}
      </div>
      <dl class="plant-quick-facts">
        ${facts
          .filter(([, value]) => value)
          .map(
            ([key, value]) =>
              html`<div>
                <dt>${this.tr(key)}</dt>
                <dd>${value}</dd>
              </div>`,
          )}
      </dl>`;
  }
  private renderPlantProfile(plant: Entity): TemplateResult {
    const days = this.tr("days");
    const facts = [
      [
        "optimalGermination",
        this.plantRange(
          plant,
          "germination_optimal_min_c",
          "germination_optimal_max_c",
          "°C",
        ),
        `${this.tr("germinationLimits")}: ${this.plantRange(plant, "germination_min_c", "germination_max_c", "°C")}`,
        "temperature",
      ],
      [
        "germinationDuration",
        this.plantRange(
          plant,
          "germination_days_min",
          "germination_days_max",
          days,
        ),
        this.tr("germinationHint"),
        "clock",
      ],
      [
        "spacing_cm",
        typeof plant.data.spacing_cm === "number"
          ? `${plant.data.spacing_cm.toLocaleString(this.language)} cm`
          : "—",
        `${this.tr("row_spacing_cm")}: ${plant.data.row_spacing_cm ?? "—"} cm`,
        "ruler",
      ],
      [
        "cultivationDuration",
        this.plantRange(plant, "duration_days_min", "duration_days_max", days),
        `${this.tr("depth_cm")}: ${plant.data.depth_cm ?? "—"} cm`,
        "calendar",
      ],
    ];
    const low = plant.data.germination_min_c,
      a = plant.data.germination_optimal_min_c,
      b = plant.data.germination_optimal_max_c,
      high = plant.data.germination_max_c;
    const hasScale =
      [low, a, b, high].every((v) => typeof v === "number") &&
      Number(high) > Number(low);
    const start = hasScale
      ? ((Number(a) - Number(low)) / (Number(high) - Number(low))) * 100
      : 0;
    const width = hasScale
      ? ((Number(b) - Number(a)) / (Number(high) - Number(low))) * 100
      : 0;
    const conditions = ["site", "light", "water", "frost"]
      .map((key) => [key, text(plant, key)] as const)
      .filter(([, value]) => value.trim());
    return html`<section class="plant-profile">
      <div class="profile-heading">
        ${this.plantImage(plant, "profile-photo")}
        <div>
          <span class="badge"
            >${this.categoryLabel(text(plant, "category"))}</span
          >
          <h3>${text(plant, "name")}</h3>
          <i>${text(plant, "botanical_name")}</i>
        </div>
      </div>
      ${
        conditions.length
          ? html`<dl class="profile-conditions">
              ${conditions.map(
                ([key, value]) =>
                  html`<dt>${this.tr(key)}</dt>
                    <dd>${value}</dd>`,
              )}
            </dl>`
          : nothing
      }
      ${text(plant, "description") ? html`<p class="profile-description">${text(plant, "description")}</p>` : nothing}
      <h3>${this.tr("growingAtGlance")}</h3>
      <dl class="profile-facts">
        ${facts.map(
          ([key, value, note, symbol]) =>
            html`<div>
              <dt>${icon(symbol!)}${this.tr(key!)}</dt>
              <dd><strong>${value}</strong><small>${note}</small></dd>
            </div>`,
        )}
      </dl>
      ${
        hasScale
          ? html`<section class="temperature-profile">
              <h3>${this.tr("germinationTemperature")}</h3>
              <div
                class="temperature-scale"
                role="img"
                aria-label=${`${low}–${high} °C; ${this.tr("optimalGermination")}: ${a}–${b} °C`}
              >
                <span style=${`left:${start}%;width:${width}%`}></span>
              </div>
              <div class="temperature-labels">
                <span>${low} °C</span
                ><strong>${a}–${b} °C ${this.tr("optimalShort")}</strong
                ><span>${high} °C</span>
              </div>
              <p class="muted">${this.tr("substrateHint")}</p>
            </section>`
          : nothing
      }
      ${this.renderPlantYear(plant)}
      <section class="profile-neighbors">
        <h3>${this.tr("plantNeighbors")}</h3>
        ${(["good", "bad"] as const).map(
          (kind) =>
            html`<h4 class=${"neighbor-" + kind}>
                ${this.tr(kind === "good" ? "goodNeighbors" : "badNeighbors")}
              </h4>
              <div class="neighbor-chips">
                ${[...this.neighborIds(plant, kind).map((id) => this.nameFor(id, "plants")), ...this.neighborNames(plant, kind)].map((name) => html`<span class=${"badge neighbor-" + kind}>${name}</span>`)}${!this.neighborIds(plant, kind).length && !this.neighborNames(plant, kind).length ? html`<small class="muted">${this.tr("noNeighbors")}</small>` : nothing}
              </div>`,
        )}
      </section>
      ${
        text(plant, "care")
          ? html`<section>
              <h3>${this.tr("care")}</h3>
              <p class="profile-text">${text(plant, "care")}</p>
            </section>`
          : nothing
      }
      ${text(plant, "source") || text(plant, "source_url") ? html`<p class="muted profile-text">${this.tr("source")}: ${text(plant, "source")} ${text(plant, "source_url")}</p>` : nothing}
    </section>`;
  }
  private renderPlantYear(plant: Entity): TemplateResult {
    const windows = this.plantWindows(plant.id),
      year = Number(this.today.slice(0, 4));
    if (!windows.length) return html``;
    const months = Array.from({ length: 12 }, (_, i) => i + 1);
    return html`<section class="profile-year">
      <h3>${this.tr("plantYear")} · ${year}</h3>
      <div
        class="profile-year-scroll"
        tabindex="0"
        role="region"
        aria-label=${this.tr("plantYear")}
      >
        <div class="profile-year-grid">
          <div></div>
          ${months.map((month) => html`<div class="mini-month">${monthLabel(year, month, this.language, true)}</div>`)}
          ${windows.map(
            (w) =>
              html`<button
                  class="mini-title"
                  title=${this.windowTooltip(w)}
                  @click=${() => {
                    this.selected = { kind: "window", id: w.id };
                  }}
                >
                  ${this.lab(text(w, "activity"))}</button
                >${months.map((month) => html`<div class=${`mini-cell ${text(w, "activity")}`} title=${`${this.lab(text(w, "activity"))}: ${this.windowTooltip(w)}`}><span>${monthSegments(w, year, month).map((segment) => html`<span class="bar" style=${`left:${segment.offset}%;width:${segment.width}%`}></span>`)}</span></div>`)}`,
          )}
        </div>
      </div>
    </section>`;
  }
  private renderPlantDetail(plant: Entity): TemplateResult {
    const varieties = this.tables.varieties.filter(
      (v) => text(v, "plant_id") === plant.id,
    );
    return html`${this.renderPlantProfile(plant)}
      <div
        class="detail-jumps"
        role="group"
        aria-label=${this.tr("plantSections")}
      >
        ${["varieties", "windows", "observations"].map(
          (section) =>
            html`<button
              type="button"
              @click=${() => {
                const dialog =
                  this.renderRoot.querySelector<HTMLDialogElement>(
                    "#detail-dialog",
                  );
                const target = dialog?.querySelector<HTMLElement>(
                  `#plant-${section}`,
                );
                if (dialog && target) {
                  const header =
                    dialog
                      .querySelector(".dialog-head")
                      ?.getBoundingClientRect().height ?? 0;
                  dialog.scrollTop +=
                    target.getBoundingClientRect().top -
                    dialog.getBoundingClientRect().top -
                    header -
                    12;
                  target.focus({ preventScroll: true });
                }
              }}
            >
              ${this.tr(section === "windows" ? "jumpWindows" : section === "observations" ? "jumpObservations" : section)}
            </button>`,
        )}
      </div>
      <details class="plant-full-information">
        <summary>${this.tr("allPlantInformation")}</summary>
        <p class="notice">${this.tr("temperatureHint")}</p>
        ${this.renderData(plant.data, ["name", "botanical_name"])}
      </details>
      <div class="section-head">
        <h3 id="plant-varieties" tabindex="-1">${this.tr("varieties")}</h3>
        ${this.editable ? html`<button @click=${() => this.startEditor("varieties", undefined, { plant_id: plant.id })}>${icon("plus")}${this.tr("newVariety")}</button>` : nothing}
      </div>
      ${
        varieties.length
          ? varieties.map(
              (v) =>
                html`<article class="item">
                  ${v.image_present || text(v, "image_data") ? this.plantImage(v, "variety-photo", "varieties") : nothing}
                  <div class="item-content">
                    <h3>
                      ${text(v, "name")}${text(v, "botanical_name") ? html` <span style="font-weight: normal">(${text(v, "botanical_name")})</span>` : nothing}
                    </h3>
                  </div>
                  ${
                    this.editable
                      ? html`<button
                            @click=${() => this.startEditor("varieties", v)}
                          >
                            ${this.tr("edit")}</button
                          ><button
                            class="danger"
                            @click=${() => {
                              this.deleting = { table: "varieties", record: v };
                            }}
                          >
                            ${this.tr("delete")}
                          </button>`
                      : nothing
                  }
                </article>`,
            )
          : html`<p class="muted">${this.tr("noVarieties")}</p>`
      }
      <div class="section-head">
        <h3 id="plant-windows" tabindex="-1">${this.tr("windows")}</h3>
        ${this.editable ? html`<button @click=${() => this.startEditor("growing_windows", undefined, { plant_id: plant.id })}>${icon("plus")}${this.tr("newWindow")}</button>` : nothing}
      </div>
      ${
        this.plantWindows(plant.id).length
          ? this.plantWindows(plant.id).map(
              (w) =>
                html`<article class="item">
                  <div class="item-content">
                    <h3>
                      ${this.lab(text(w, "activity"))}${text(w, "variety_id") ? ` (${this.nameFor(text(w, "variety_id"), "varieties")})` : ""}
                      · ${windowLabel(w, this.language)}
                    </h3>
                    ${text(w, "notes") ? html`<p style="white-space: pre-wrap">${text(w, "notes")}</p>` : nothing}
                    ${this.pruningGallery(w)}
                  </div>
                  ${
                    this.editable
                      ? html`<button
                            @click=${() => this.startEditor("growing_windows", w)}
                          >
                            ${this.tr("edit")}</button
                          ><button
                            class="danger"
                            @click=${() => {
                              this.deleting = {
                                table: "growing_windows",
                                record: w,
                              };
                            }}
                          >
                            ${this.tr("delete")}
                          </button>`
                      : nothing
                  }
                </article>`,
            )
          : html`<p class="muted">${this.tr("noAllWindows")}</p>`
      }
      <div class="section-head">
        <h3 id="plant-observations" tabindex="-1">
          ${this.tr("observations")}
        </h3>
        ${this.editable && !plant.data.archived ? html`<button class="primary" @click=${() => this.startEditor("cultivations", undefined, { plant_id: plant.id })}>${icon("plus")}${this.tr("newSowing")}</button>` : nothing}
      </div>
      ${this.renderHistory(
        this.tables.cultivations.filter(
          (c) => text(c, "plant_id") === plant.id,
        ),
        true,
      )}`;
  }
  private renderCultureDetail(culture: Entity): TemplateResult {
    const snapshot = culture.data.snapshot;
    const snapshotData =
      snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)
        ? snapshot
        : undefined;
    return html`<div class="culture-profile-heading">
        ${this.plantImage(culture, "profile-photo", "cultivations")}
        <div>
          <h3>${this.plantName(culture)}</h3>
          <p>${this.lab(text(culture, "method"))}</p>
        </div>
      </div>
      <p>
        <span class="badge">${this.lab(this.status(culture))}</span>
      </p>
      <dl>
        <dt>${this.tr("sowingDate")}</dt>
        <dd>
          ${formatDate(sowingDate(culture, this.tables.cultivation_events), this.language)}
        </dd>
        <dt>${this.tr("location_id")}</dt>
        <dd>${this.nameFor(text(culture, "location_id"), "locations")}</dd>
        <dt>${this.tr("variety")}</dt>
        <dd>${this.nameFor(text(culture, "variety_id"), "varieties")}</dd>
      </dl>
      ${this.renderData(culture.data, ["snapshot", "date"])}
      ${
        this.tables.locations.find((l) => l.id === text(culture, "location_id"))
          ? this.renderTemperature(
              this.tables.locations.find(
                (l) => l.id === text(culture, "location_id"),
              )!,
              culture,
            )
          : nothing
      }
      ${this.renderHarvestSummary(culture)}${this.renderJournal(culture)}
      <h3>${this.tr("timeline")}</h3>
      <div class="timeline">
        ${cultureEvents(culture, this.tables.cultivation_events).map(
          (event) =>
            html`<article>
              <div class="row">
                <div>
                  <strong>${this.lab(text(event, "status"))}</strong
                  ><br /><small
                    >${formatDate(text(event, "date"), this.language)}</small
                  >
                </div>
                ${
                  this.editable
                    ? html`<div class="actions">
                        <button
                          @click=${() => this.startEditor("cultivation_events", event)}
                        >
                          ${this.tr("edit")}</button
                        >${
                          event.data.origin !== "initial"
                            ? html`<button
                                class="danger"
                                @click=${() => {
                                  this.deleting = {
                                    table: "cultivation_events",
                                    record: event,
                                  };
                                }}
                              >
                                ${this.tr("delete")}
                              </button>`
                            : nothing
                        }
                      </div>`
                    : nothing
                }
              </div>
              <p>${text(event, "notes") || this.tr("noNotes")}</p>
              ${event.image_present || text(event, "image_data") ? html`<garden-journal-photo class="journal-photo" .table=${"cultivation_events"} .api=${this.api} .record=${event} .language=${this.language}></garden-journal-photo>` : nothing}
            </article>`,
        )}
      </div>
      <details>
        <summary>${this.tr("snapshot")}</summary>
        <p class="notice">${this.tr("snapshotHint")}</p>
        ${(["plant", "variety", "location"] as const).map((key) => {
          const data = snapshotData?.[key];
          return data && typeof data === "object" && !Array.isArray(data)
            ? html`<h3>
                  ${this.tr(key === "plant" ? "plant_id" : key === "variety" ? "variety" : "location_id")}
                </h3>
                ${this.renderData(data)}`
            : nothing;
        })}${
          Array.isArray(snapshotData?.windows)
            ? html`<h3>${this.tr("windows")}</h3>
                ${snapshotData.windows.map((data) => (data && typeof data === "object" && !Array.isArray(data) ? this.renderData(data) : nothing))}`
            : nothing
        }
      </details>`;
  }
  private async loadBackups(): Promise<void> {
    const api = this.api;
    const generation = this.connectionGeneration;
    if (!api) return;
    try {
      const backups = await api.command<BackupDetails[]>("backups", {
        details: true,
      });
      if (generation === this.connectionGeneration) this.backups = backups;
    } catch (error) {
      if (generation === this.connectionGeneration)
        this.error = errorText(this.language, error);
    }
  }
  private backupDate(backup: BackupDetails): string {
    const date = new Date(backup.created_at || "");
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat(dateLocale(this.language), {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: this.timeZone,
    }).format(date);
  }
  private backupSize(backup: BackupDetails): string {
    const bytes = backup.size_bytes;
    if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0)
      return "";
    const units = ["B", "KiB", "MiB", "GiB", "TiB"];
    const exponent = Math.min(
      units.length - 1,
      bytes > 0 ? Math.floor(Math.log(bytes) / Math.log(1024)) : 0,
    );
    return `${new Intl.NumberFormat(this.language, { maximumFractionDigits: exponent === 0 ? 0 : 1 }).format(bytes / 1024 ** exponent)} ${units[exponent]}`;
  }
  private backupKind(name: string): string {
    if (name.startsWith("before-replace-"))
      return phrase(
        this.language,
        "Vor Import oder Wiederherstellung",
        "Before import or restore",
      );
    if (name.startsWith("before-migration-"))
      return phrase(
        this.language,
        "Vor Datenbankmigration",
        "Before database migration",
      );
    return phrase(this.language, "Manuelle Sicherung", "Manual backup");
  }
  private async exportFile(format: "json" | "csv" | "archive"): Promise<void> {
    if (!this.api || this.busy) return;
    this.busy = true;
    this.error = "";
    const api = this.api;
    const generation = this.connectionGeneration;
    try {
      if (format === "archive") {
        const blob = await api.exportArchive();
        if (generation !== this.connectionGeneration) return;
        download(
          blob,
          `garden-planner-${this.today}.gp.zip`,
          "application/zip",
        );
      } else if (format === "json") {
        const data = await api.command<Json>("export", {
          format,
          include_images: this.exportImages,
        });
        if (generation !== this.connectionGeneration) return;
        download(
          JSON.stringify(data, null, 2),
          `garden-planner-${this.today}.json`,
          "application/json",
        );
      } else {
        const data = await api.command<Record<string, string>>("export", {
          format,
          include_images: this.exportImages,
        });
        if (generation !== this.connectionGeneration) return;
        const zipped = csvZip(data);
        download(
          zipped.slice().buffer,
          `garden-planner-csv-${this.today}.zip`,
          "application/zip",
        );
      }
    } catch (error) {
      if (generation === this.connectionGeneration)
        this.error = errorText(this.language, error);
    } finally {
      if (generation === this.connectionGeneration) this.busy = false;
    }
  }
  private async selectImport(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !this.api || this.busy) return;
    input.value = "";
    this.importError = "";
    this.pendingImport = null;
    this.uploadRequest = this.uploadId = undefined;
    const header = new Uint8Array(await file.slice(0, 128).arrayBuffer());
    const archive =
      file.name.toLowerCase().endsWith(".gp.zip") ||
      (header[0] === 0x50 &&
        header[1] === 0x4b &&
        new TextDecoder()
          .decode(header.slice(30, 49))
          .startsWith("garden-planner.json"));
    this.pendingArchive = archive;
    if (archive || file.size > MAX_BYTES) {
      if (
        archive
          ? file.size > 4 * 1024 ** 3
          : !file.name.toLowerCase().endsWith(".json") ||
            file.size > maxJsonImportBytes
      ) {
        this.importError = phrase(
          this.language,
          "Bildarchive (.gp.zip) bis 4 GiB, JSON bis 256 MiB, CSV-ZIP bis 20 MiB.",
          "Image archives (.gp.zip) up to 4 GiB, JSON up to 256 MiB, CSV ZIP up to 20 MiB.",
        );
        return;
      }
      this.pendingImport = file;
      return;
    }
    this.busy = true;
    this.error = "";
    const api = this.api;
    const generation = this.connectionGeneration;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (generation !== this.connectionGeneration) return;
      const format = bytes[0] === 0x50 && bytes[1] === 0x4b ? "csv" : "json";
      const payload: unknown =
        format === "csv"
          ? readCsvZip(bytes)
          : JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      const plan = await api.command<ImportPlan>("preview_import", {
        payload,
        format,
        mode: this.importMode,
      });
      if (generation !== this.connectionGeneration) return;
      this.replaceConfirmed = false;
      this.reviewed = { plan, payload, format };
    } catch (error) {
      if (generation !== this.connectionGeneration) return;
      this.importError =
        error instanceof SyntaxError ||
        error instanceof TypeError ||
        (error instanceof Error && error.message === "invalid_file")
          ? this.tr("invalidFile")
          : errorText(this.language, error);
    } finally {
      if (generation === this.connectionGeneration) this.busy = false;
    }
  }
  private async uploadLargeImport(): Promise<void> {
    const file = this.pendingImport;
    const api = this.api;
    if (!file || !api || this.busy) return;
    const controller = new AbortController();
    const generation = this.connectionGeneration;
    const active = () =>
      generation === this.connectionGeneration && !controller.signal.aborted;
    this.importController = controller;
    this.pendingImport = null;
    this.importError = this.error = "";
    this.busy = true;
    this.importProgress = { sent: 0, size: file.size };
    this.uploadRequest ??= newImportRequest();
    let id = this.uploadId;
    let reviewed = false;
    let resumable = false;
    const command = <T>(
      operation: string,
      parameters: Record<string, unknown>,
    ) =>
      retryImport<T>(api, operation, parameters, controller.signal, (retry) => {
        if (active() && this.importProgress)
          this.importProgress = { ...this.importProgress, retry };
      });
    try {
      id = await command<string>("import_upload_begin", {
        size: file.size,
        mode: this.importMode,
        request_id: this.uploadRequest,
        ...(this.pendingArchive ? { format: "archive" } : {}),
      });
      this.uploadId = id;
      const received = await command<number>("import_upload_position", { id });
      if (
        received < 0 ||
        received > file.size ||
        (received !== file.size && received % importChunkBytes !== 0)
      )
        throw new Error("Unexpected import upload position");
      let sent = 0;
      let checksum = 0;
      while (active() && sent < file.size) {
        const bytes = new Uint8Array(
          await file.slice(sent, sent + importChunkBytes).arrayBuffer(),
        );
        if (!active()) return;
        checksum = importChecksum(bytes, checksum);
        if (sent >= received) {
          let binary = "";
          for (let offset = 0; offset < bytes.length; offset += 8192) {
            binary += String.fromCharCode(
              ...bytes.subarray(offset, offset + 8192),
            );
          }
          const next = await command<number>("import_upload_chunk", {
            id,
            offset: sent,
            chunk: btoa(binary),
          });
          if (next !== sent + bytes.length)
            throw new Error("Unexpected import upload position");
        }
        sent += bytes.length;
        if (active())
          this.importProgress = {
            sent: Math.max(sent, received),
            size: file.size,
          };
      }
      if (!active()) return;
      this.importProgress = { sent, size: file.size, validation: null };
      await command("import_upload_prepare", { id, checksum });
      while (active()) {
        const result = await command<{
          done: boolean;
          progress?: [string, number, number] | null;
          plan?: ImportPlan;
        }>("import_upload_result", { id });
        if (!active()) return;
        if (result.done && result.plan) {
          this.replaceConfirmed = false;
          this.reviewed = { plan: result.plan, upload: id };
          reviewed = true;
          break;
        }
        this.importProgress = {
          sent,
          size: file.size,
          validation: result.progress ?? null,
        };
        await importPause(500, controller.signal);
      }
    } catch (error) {
      if (active()) {
        resumable = retryableImportError(error);
        this.importError = resumable
          ? phrase(
              this.language,
              "Verbindung unterbrochen. Setze den Upload fort, sobald die Verbindung wieder verfügbar ist.",
              "Connection interrupted. Resume the upload when the connection is available.",
            )
          : errorText(this.language, error);
        if (resumable) this.pendingImport = file;
      }
    } finally {
      if (
        id &&
        !reviewed &&
        !resumable &&
        generation === this.connectionGeneration
      ) {
        void api.command("import_upload_cancel", { id }).catch(() => undefined);
      }
      if (this.importController === controller) {
        if (!resumable) this.uploadRequest = this.uploadId = undefined;
        this.importProgress = null;
        this.importController = undefined;
        this.busy = false;
      }
    }
  }

  private renderImportProgress(): TemplateResult {
    const format = (bytes: number) =>
      new Intl.NumberFormat(this.language, {
        maximumFractionDigits: 1,
      }).format(bytes / (1024 * 1024));
    const progress = this.importProgress;
    const validation = progress?.validation;
    const pending = this.pendingImport;
    return html`
      ${
        pending
          ? html`<div class="notice">
              <p>
                ${
                  this.pendingArchive
                    ? `${pending.name} (${format(pending.size)} MiB)`
                    : phrase(
                        this.language,
                        "Große JSON-Sicherung ({0} MiB). Das Hochladen und Prüfen kann einige Minuten dauern. Halte diese Seite geöffnet.",
                        "Large JSON backup ({0} MiB). Upload and validation may take a few minutes. Keep this page open.",
                        [format(pending.size)],
                      )
                }
              </p>
              <button
                class="primary"
                ?disabled=${this.busy}
                @click=${this.uploadLargeImport}
              >
                ${this.uploadRequest ? phrase(this.language, "Upload fortsetzen", "Resume upload") : phrase(this.language, "Upload starten", "Start upload")}
              </button>
              <button
                @click=${() => {
                  this.pendingImport = null;
                  if (this.uploadId)
                    void this.api
                      ?.command("import_upload_cancel", { id: this.uploadId })
                      .catch(() => undefined);
                  this.uploadRequest = this.uploadId = undefined;
                }}
              >
                ${this.tr("cancel")}
              </button>
            </div>`
          : nothing
      }
      ${
        progress
          ? html`<div class="notice">
              ${progress.retry ? html`<p role="status">${phrase(this.language, "Verbindung unterbrochen. Automatischer Wiederholungsversuch {0} von 5 …", "Connection interrupted. Automatic retry {0} of 5 …", [progress.retry])}</p>` : nothing}
              <p role="status">
                ${
                  progress.validation === undefined
                    ? phrase(
                        this.language,
                        "{0} von {1} MiB hochgeladen",
                        "{0} of {1} MiB uploaded",
                        [format(progress.sent), format(progress.size)],
                      )
                    : validation?.[0] === "plants" && validation[2] > 0
                      ? phrase(
                          this.language,
                          "Prüfe Pflanze {0} von {1}",
                          "Checking plant {0} of {1}",
                          [validation[1], validation[2]],
                        )
                      : validation?.[2]
                        ? phrase(
                            this.language,
                            "Prüfe Datensatz {0} von {1}",
                            "Checking record {0} of {1}",
                            [validation[1], validation[2]],
                          )
                        : phrase(
                            this.language,
                            "Sicherung wird geprüft …",
                            "Validating backup …",
                          )
                }
              </p>
              ${
                progress.validation === undefined
                  ? html`<progress
                      aria-label=${phrase(this.language, "Upload", "Upload")}
                      .max=${progress.size}
                      .value=${progress.sent}
                    ></progress>`
                  : html`<progress
                      aria-label=${phrase(this.language, "Prüfung", "Validation")}
                    ></progress>`
              }
              <button
                ?disabled=${this.importController?.signal.aborted}
                @click=${() => this.importController?.abort()}
              >
                ${this.tr("cancel")}
              </button>
            </div>`
          : nothing
      }
      ${this.importError ? html`<p class="notice error break" role="alert">${this.importError}</p>` : nothing}
    `;
  }
  private dismissImportReview(): void {
    const id = this.reviewed?.upload;
    this.reviewed = null;
    if (id)
      void this.api
        ?.command("import_upload_cancel", { id })
        .catch(() => undefined);
  }
  private async previewRestore(name: string): Promise<void> {
    if (!this.api || this.busy) return;
    this.busy = true;
    this.error = "";
    const api = this.api;
    const generation = this.connectionGeneration;
    try {
      const plan = await api.command<ImportPlan>("preview_restore", {
        name,
      });
      if (generation !== this.connectionGeneration) return;
      this.replaceConfirmed = false;
      this.reviewed = { plan, backup: name };
    } catch (error) {
      if (generation === this.connectionGeneration)
        this.error = errorText(this.language, error);
    } finally {
      if (generation === this.connectionGeneration) this.busy = false;
    }
  }
  private selectImportConflict(key: string, value: string): void {
    const review = this.reviewed;
    if (!review || this.busy) return;
    const originalPlan = review.originalPlan || review.plan;
    const resolutions = { ...review.resolutions };
    if (value === "keep" || value === "incoming") resolutions[key] = value;
    else delete resolutions[key];
    this.error = "";
    this.reviewed = {
      ...review,
      plan: originalPlan,
      originalPlan,
      resolutions,
    };
  }
  private selectAllImportConflicts(choice: ImportDecision): void {
    const review = this.reviewed;
    if (!review || this.busy) return;
    const originalPlan = review.originalPlan || review.plan;
    this.error = "";
    this.reviewed = {
      ...review,
      plan: originalPlan,
      originalPlan,
      resolutions: Object.fromEntries(
        originalPlan.conflicts.map((conflict) => [
          `${conflict.table}/${conflict.id}`,
          choice,
        ]),
      ),
    };
  }
  private async checkImportDecisions(): Promise<void> {
    const review = this.reviewed;
    const api = this.api;
    if (
      !review ||
      !api ||
      this.busy ||
      !review.originalPlan ||
      Object.keys(review.resolutions || {}).length !==
        review.originalPlan.conflicts.length
    )
      return;
    const generation = this.connectionGeneration;
    this.busy = true;
    this.error = "";
    try {
      const decisions = {
        resolutions: review.resolutions,
        previous_token: review.originalPlan.token,
      };
      const plan = await api.command<ImportPlan>(
        review.upload ? "import_upload_preview" : "preview_import",
        review.upload
          ? { id: review.upload, ...decisions }
          : {
              payload: review.payload,
              format: review.format,
              mode: review.plan.mode,
              ...decisions,
            },
      );
      if (generation === this.connectionGeneration && this.reviewed === review)
        this.reviewed = { ...review, plan };
    } catch (error) {
      if (generation === this.connectionGeneration)
        this.error = errorText(this.language, error);
    } finally {
      if (generation === this.connectionGeneration) this.busy = false;
    }
  }
  private async applyReviewed(): Promise<void> {
    const review = this.reviewed;
    const api = this.api;
    if (
      !review ||
      !api ||
      this.busy ||
      review.plan.conflicts.length > 0 ||
      (review.plan.mode === "replace" && !this.replaceConfirmed)
    )
      return;
    const generation = this.connectionGeneration;
    this.applyingImport = ["apply_check", 0, 0];
    let timer: ReturnType<typeof setInterval> | undefined;
    let polling = false;
    const active = () =>
      generation === this.connectionGeneration &&
      this.reviewed === review &&
      this.applyingImport !== null;
    if (review.upload) {
      timer = setInterval(async () => {
        if (polling || !active()) return;
        polling = true;
        try {
          const status = await api.command<[string, number, number] | null>(
            "import_upload_status",
            { id: review.upload },
          );
          if (active() && status?.[0].startsWith("apply_"))
            this.applyingImport = status;
        } catch {
          clearInterval(timer);
        } finally {
          polling = false;
        }
      }, 500);
    }
    try {
      const result = await this.action<ImportPlan>(
        review.backup
          ? "restore"
          : review.upload
            ? "import_upload_apply"
            : "import",
        review.backup
          ? { name: review.backup, token: review.plan.token, confirm: true }
          : review.upload
            ? {
                id: review.upload,
                token: review.plan.token,
                confirm: review.plan.mode === "replace",
              }
            : {
                payload: review.payload,
                token: review.plan.token,
                format: review.format,
                mode: review.plan.mode,
                confirm: review.plan.mode === "replace",
                ...(review.resolutions
                  ? { resolutions: review.resolutions }
                  : {}),
              },
        review.backup ? "restored" : "importDone",
      );
      if (result && active()) {
        this.reviewed = null;
        await this.loadBackups();
      }
    } finally {
      clearInterval(timer);
      if (generation === this.connectionGeneration) this.applyingImport = null;
    }
  }
  private renderApplyProgress(): TemplateResult {
    const status = this.applyingImport;
    if (!status) return html``;
    const [stage, done, total] = status;
    const message =
      stage === "apply_records" && total
        ? phrase(
            this.language,
            "{0} von {1} Datensätzen verarbeitet",
            "{0} of {1} records processed",
            [done, total],
          )
        : stage === "apply_backup"
          ? phrase(
              this.language,
              "Sicherung des bisherigen Datenbestands wird erstellt …",
              "Backing up the existing data …",
            )
          : stage === "apply_commit"
            ? phrase(
                this.language,
                "Daten werden gespeichert und die Ansicht aktualisiert …",
                "Saving data and refreshing the view …",
              )
            : phrase(
                this.language,
                "Datenübernahme läuft. Prüfung und Vorbereitung …",
                "Import in progress. Checking and preparing data …",
              );
    return html`<div class="notice import-apply-progress" role="status">
      <strong>${message}</strong>
      ${
        stage === "apply_records" && total
          ? html`<progress
              aria-label=${phrase(this.language, "Datenübernahme", "Import progress")}
              .value=${done}
              .max=${total}
            ></progress>`
          : html`<progress
              aria-label=${phrase(this.language, "Datenübernahme", "Import progress")}
            ></progress>`
      }
      <p>
        ${phrase(this.language, "Bitte halte diese Seite geöffnet, bis der Import abgeschlossen ist.", "Keep this page open until the import is complete.")}
      </p>
    </div>`;
  }
  private renderImportConflicts(review: Reviewed): TemplateResult {
    const plan = review.originalPlan || review.plan;
    const resolved = review.plan.conflicts.length === 0;
    const decisions = review.resolutions || {};
    const selectionCount = Object.keys(decisions).length;
    const pageSize = 25;
    const page = review.conflictPage || 0;
    const pageCount = Math.ceil(plan.conflicts.length / pageSize);
    const tableLabels: Record<string, string> = {
      plant_categories: phrase(
        this.language,
        "Pflanzenkategorie",
        "Plant category",
      ),
      plants: phrase(this.language, "Pflanze", "Plant"),
      varieties: phrase(this.language, "Sorte", "Variety"),
      growing_windows: phrase(
        this.language,
        "Tätigkeitszeitraum",
        "Activity period",
      ),
      locations: phrase(this.language, "Beet / Standort", "Bed / location"),
      cultivations: phrase(this.language, "Kultur", "Culture"),
      cultivation_events: phrase(
        this.language,
        "Kulturereignis",
        "Culture event",
      ),
      cultivation_journal: phrase(
        this.language,
        "Gartentagebuch",
        "Garden journal",
      ),
      tasks: phrase(this.language, "Aufgabe", "Task"),
      seed_lots: phrase(this.language, "Saatgutbestand", "Seed stock"),
      bed_layouts: phrase(this.language, "Beetform", "Bed layout"),
      bed_plantings: phrase(this.language, "Beetbelegung", "Bed planting"),
    };
    const metaLabels: Record<string, string> = {
      revision: phrase(this.language, "Datensatzversion", "Record revision"),
      created_at: phrase(this.language, "Erstellt am", "Created at"),
      updated_at: phrase(this.language, "Zuletzt geändert", "Last modified"),
      category_value: phrase(
        this.language,
        "Interner Kategorienwert",
        "Internal category value",
      ),
    };
    const value = (text: string | null, image: boolean) =>
      text === null
        ? phrase(this.language, "Nicht angegeben", "Not specified")
        : image
          ? phrase(this.language, "{0} Bild(er)", "{0} image(s)", [text])
          : text;
    return html`<section class="import-conflicts">
      <p class="notice ${resolved ? "" : "error"}" role="status">
        ${
          resolved
            ? phrase(
                this.language,
                "Alle Entscheidungen sind geprüft. Du kannst den Import jetzt übernehmen.",
                "All decisions have been checked. You can apply the import now.",
              )
            : phrase(
                this.language,
                "Wähle für jeden Konflikt, welchen Datensatz du behalten möchtest. Anschließend wird die Auswahl erneut geprüft.",
                "Choose which record to keep for each conflict, then check the decisions again.",
              )
        }
      </p>
      <div class="actions" style="justify-content:flex-start">
        <button
          ?disabled=${this.busy}
          @click=${() => this.selectAllImportConflicts("keep")}
        >
          ${phrase(this.language, "Alle aktuellen Einträge behalten", "Keep all current records")}
        </button>
        <button
          ?disabled=${this.busy}
          @click=${() => this.selectAllImportConflicts("incoming")}
        >
          ${phrase(this.language, "Alle Einträge aus Importdatei übernehmen", "Use all records from import file")}
        </button>
      </div>
      <p role="status">
        ${phrase(this.language, "{0} von {1} Konflikten entschieden", "{0} of {1} conflicts decided", [selectionCount, plan.conflicts.length])}
      </p>
      <button
        class="primary"
        ?disabled=${this.busy || resolved || selectionCount !== plan.conflicts.length}
        @click=${this.checkImportDecisions}
      >
        ${this.busy && !this.applyingImport ? phrase(this.language, "Auswahl wird geprüft …", "Checking decisions …") : phrase(this.language, "Konfliktentscheidungen prüfen", "Check conflict decisions")}
      </button>
      ${
        pageCount > 1
          ? html`<div class="actions">
              <button
                ?disabled=${this.busy || page === 0}
                @click=${() => {
                  this.reviewed = { ...review, conflictPage: page - 1 };
                }}
              >
                ‹
              </button>
              <span>${page + 1} / ${pageCount}</span>
              <button
                ?disabled=${this.busy || page + 1 >= pageCount}
                @click=${() => {
                  this.reviewed = { ...review, conflictPage: page + 1 };
                }}
              >
                ›
              </button>
            </div>`
          : nothing
      }
      ${plan.conflicts.slice(page * pageSize, (page + 1) * pageSize).map(
        (conflict) =>
          html` <details class="import-conflict" ?open=${!resolved}>
            <summary>
              <strong
                >${tableLabels[conflict.table] || conflict.table} ·
                ${conflict.table === "plant_categories" && ["vegetables", "herbs", "flowers", "fruit", "other"].includes(conflict.name || "") ? this.categoryLabel(conflict.name!) : conflict.name || conflict.id}</strong
              >
            </summary>
            <small class="muted break">ID: ${conflict.id}</small>
            <label
              >${phrase(this.language, "Entscheidung", "Decision")}
              <select
                aria-label=${phrase(this.language, "Entscheidung", "Decision")}
                ?disabled=${this.busy}
                .value=${decisions[`${conflict.table}/${conflict.id}`] || ""}
                @change=${(event: Event) =>
                  this.selectImportConflict(
                    `${conflict.table}/${conflict.id}`,
                    (event.target as HTMLSelectElement).value,
                  )}
              >
                <option
                  value=""
                  .selected=${!decisions[`${conflict.table}/${conflict.id}`]}
                >
                  ${phrase(this.language, "Bitte auswählen", "Please select")}
                </option>
                <option
                  value="keep"
                  .selected=${decisions[`${conflict.table}/${conflict.id}`] === "keep"}
                >
                  ${phrase(this.language, "Aktuellen Bestand behalten", "Keep current record")}
                </option>
                <option
                  value="incoming"
                  .selected=${decisions[`${conflict.table}/${conflict.id}`] === "incoming"}
                >
                  ${phrase(this.language, "Importdatei übernehmen", "Use import file")}
                </option>
              </select>
            </label>
            ${
              conflict.differences?.length
                ? html` ${
                      conflict.differences.every(
                        (field) => field.scope === "metadata",
                      )
                        ? html`<p class="muted">
                            ${phrase(this.language, "Inhalt identisch. Nur Datensatzversion oder Zeitstempel unterscheiden sich.", "Content is identical. Only record revision or timestamps differ.")}
                          </p>`
                        : nothing
                    }
                    <table class="import-differences">
                      <thead>
                        <tr>
                          <th>${phrase(this.language, "Feld", "Field")}</th>
                          <th>
                            ${phrase(this.language, "Aktueller Bestand", "Current data")}
                          </th>
                          <th>
                            ${phrase(this.language, "Importdatei", "Import file")}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        ${conflict.differences.map(
                          (diff) =>
                            html` <tr>
                              <th scope="row">
                                ${metaLabels[diff.field] || this.lab(diff.field)}
                              </th>
                              ${
                                diff.structured
                                  ? html`<td colspan="2">
                                      ${phrase(this.language, "Strukturierte Daten unterscheiden sich", "Structured data differs")}
                                    </td>`
                                  : html`<td>
                                        ${value(diff.current, diff.image)}
                                      </td>
                                      <td>
                                        ${value(diff.incoming, diff.image)}
                                      </td>`
                              }
                            </tr>`,
                        )}
                      </tbody>
                    </table>`
                : nothing
            }
          </details>`,
      )}
      ${
        plan.conflicts.length > 100
          ? html`<p class="muted">
              ${phrase(
                this.language,
                "Für die ersten 100 Konflikte werden Feldunterschiede angezeigt. Weitere Konflikte können über ihre IDs zugeordnet werden.",
                "Field differences are shown for the first 100 conflicts. Further conflicts can be resolved using their IDs.",
              )}
            </p>`
          : nothing
      }
    </section>`;
  }
  private renderReview(): TemplateResult {
    const review = this.reviewed;
    return html`<dialog
      id="review-dialog"
      aria-labelledby="review-title"
      @cancel=${(e: Event) => {
        if (this.busy) e.preventDefault();
      }}
      @close=${() => {
        this.dismissImportReview();
      }}
    >
      ${
        review
          ? html`<div class="dialog-head">
                <h2 id="review-title">${this.tr("importPreview")}</h2>
                <button
                  class="icon"
                  ?disabled=${this.busy}
                  aria-label=${this.tr("close")}
                  @click=${() => {
                    this.dismissImportReview();
                  }}
                >
                  ${icon("close")}
                </button>
              </div>
              <div class="dialog-body">
                ${this.error ? html`<p class="notice error" role="alert">${this.error}</p>` : nothing}
                ${this.renderApplyProgress()}
                ${review.plan.images_included === false ? html`<p class="notice">${review.plan.mode === "replace" ? phrase(this.language, "Diese Datei enthält keine Bilder. Beim Ersetzen werden vorhandene Bilder und nicht enthaltene Fotoeinträge entfernt.", "This file contains no images. Replacing the garden removes existing images and omitted photo entries.") : phrase(this.language, "Diese Datei enthält keine Bilder. Beim Zusammenführen bleiben vorhandene Bilder erhalten.", "This file contains no images. Merging preserves existing images.")}</p>` : nothing}
                ${review.backup ? html`<p class="notice"><strong>${this.backupDate(this.backups.find((backup) => backup.name === review.backup) || { name: review.backup })}</strong><br />${this.backupKind(review.backup)}<br /><small class="break">${review.backup}</small></p>` : nothing}
                <dl>
                  ${(
                    ["inserted", "updated", "skipped", "deleted"] as const
                  ).map(
                    (key) =>
                      html`<dt>
                          ${this.tr(key === "deleted" ? "removed" : key)}
                        </dt>
                        <dd>${review.plan[key]}</dd>`,
                  )}
                  <dt>${this.tr("conflicts")}</dt>
                  <dd>${review.plan.conflicts.length}</dd>
                </dl>
                ${
                  review.plan.metadata_skipped
                    ? html`<p class="notice" role="status">
                        ${
                          review.plan.metadata_skipped === 1
                            ? phrase(
                                this.language,
                                "1 Datensatz automatisch als unverändert erkannt. Der aktuelle Bestand bleibt erhalten.",
                                "1 record automatically recognised as unchanged. Existing data is preserved.",
                              )
                            : phrase(
                                this.language,
                                "{0} Datensätze automatisch als unverändert erkannt. Die Inhalte stimmen überein; Unterschiede betreffen nur interne Versionen oder Zeitstempel. Der aktuelle Bestand bleibt erhalten.",
                                "{0} records automatically recognised as unchanged. The content is identical; only internal revisions or timestamps differ. Existing records are preserved.",
                                [review.plan.metadata_skipped],
                              )
                        }
                      </p>`
                    : nothing
                }
                ${(review.originalPlan || review.plan).conflicts.length ? this.renderImportConflicts(review) : nothing}
                ${
                  review.plan.mode === "replace"
                    ? html`<p class="notice error">
                          ${this.tr("replaceWarning")}
                        </p>
                        <label class="check"
                          ><input
                            type="checkbox"
                            .checked=${this.replaceConfirmed}
                            ?disabled=${this.busy}
                            @change=${(e: Event) => {
                              this.replaceConfirmed = (
                                e.target as HTMLInputElement
                              ).checked;
                            }}
                          />${this.tr("confirmReplace")}</label
                        >`
                    : nothing
                }
              </div>
              <div class="dialog-foot">
                <button
                  ?disabled=${this.busy}
                  @click=${() => {
                    this.dismissImportReview();
                  }}
                >
                  ${this.tr("cancel")}</button
                ><button
                  class="primary"
                  ?disabled=${this.busy || review.plan.conflicts.length > 0 || (review.plan.mode === "replace" && !this.replaceConfirmed)}
                  @click=${this.applyReviewed}
                >
                  ${this.applyingImport ? phrase(this.language, "Daten werden übernommen …", "Applying import …") : this.tr(review.backup ? "restore" : "applyImport")}
                </button>
              </div>`
          : nothing
      }
    </dialog>`;
  }
  private async loadHostSettings(): Promise<void> {
    const api = this.api;
    const generation = this.connectionGeneration;
    const draftRevision = this.hostDraftRevision;
    if (!api || !this.admin || !this.capabilities?.reminders) return;
    try {
      const [settings, log] = await Promise.all([
        api.command<SettingsResponse>("get_settings"),
        api.command<{ state: string; description: string; at: string }[]>(
          "reminder_log",
        ),
      ]);
      if (generation !== this.connectionGeneration) return;
      const saved = this.formDrafts().settings;
      this.hostSettings = settings;
      if (draftRevision === this.hostDraftRevision) {
        this.pendingHostDraft = undefined;
        this.hostDraft = structuredClone(
          saved &&
            JSON.stringify(saved.base) === JSON.stringify(settings.settings)
            ? saved.data
            : settings.settings,
        );
      }
      this.deliveries = log;
    } catch (error) {
      if (generation === this.connectionGeneration)
        this.error = errorText(this.language, error);
    }
  }
  private renderTemperature(
    location: Entity,
    culture?: Entity,
  ): TemplateResult | typeof nothing {
    if (!text(location, "sensor_entity_id")) return nothing;
    const reading = temperatureReading(
      this.hass,
      location,
      culture ? recommendedRange(culture) : undefined,
    );
    return html`<div
      class="notice ${reading.state === "outside" ? "error" : ""}"
    >
      <strong
        >${this.tr("liveTemperature")} ·
        ${this.lab(text(location, "measurement_kind"))}</strong
      >
      <p>
        ${reading.value === undefined ? this.tr(reading.state === "unit" ? "badTemperatureUnit" : "noSensor") : `${reading.value.toLocaleString(this.language, { maximumFractionDigits: 1 })} °C`}
      </p>
      ${reading.state === "outside" ? html`<p>${this.tr("outsideRange")}</p>` : reading.state === "information" && text(location, "measurement_kind") !== "substrate" ? html`<small>${this.tr("notComparable")}</small>` : nothing}
    </div>`;
  }
  private setUserPermission(
    id: string,
    key: "readers" | "writers",
    enabled: boolean,
  ): void {
    this.hostDraftRevision++;
    const draft = this.hostDraft!;
    const readers = new Set(
      draft.readers ?? this.hostSettings!.users.map((u) => u.id),
    );
    const writers = new Set(draft.writers);
    const values = key === "readers" ? readers : writers;
    if (enabled) values.add(id);
    else values.delete(id);
    if (key === "writers" && enabled) readers.add(id);
    if (key === "readers" && !enabled) writers.delete(id);
    this.hostDraft = {
      ...draft,
      readers: [...readers],
      writers: [...writers],
      notification_routes: draft.notification_routes.map((r) =>
        r.user_id === id && key === "readers" && !enabled
          ? { ...r, enabled: false }
          : r,
      ),
    };
    this.reconcileReminderActivation();
  }
  private updateRoute(
    id: string,
    kind: "push" | "email",
    patch: Partial<NotificationRoute>,
  ): void {
    this.hostDraftRevision++;
    const draft = this.hostDraft!;
    const route = draft.notification_routes.find(
      (r) => r.user_id === id && r.kind === kind,
    ) ?? {
      user_id: id,
      kind,
      enabled: false,
      service: "",
      entity: "",
      target: "",
    };
    this.hostDraft = {
      ...draft,
      shared_channel_enabled:
        patch.enabled === true ? false : draft.shared_channel_enabled,
      notification_routes: [
        ...draft.notification_routes.filter(
          (r) => !(r.user_id === id && r.kind === kind),
        ),
        { ...route, ...patch },
      ],
    };
    this.reconcileReminderActivation();
  }
  private reconcileReminderActivation(): void {
    const draft = this.hostDraft!;
    if (
      !draft.notification_routes.some((r) => r.enabled) &&
      !(draft.shared_channel_enabled && draft.notify_service)
    ) {
      this.hostDraft = { ...draft, reminders_enabled: false };
    }
  }
  private renderRoute(
    user: SettingsResponse["users"][number],
    kind: "push" | "email",
    canView: boolean,
  ): TemplateResult {
    const response = this.hostSettings!;
    const route = this.hostDraft!.notification_routes.find(
      (r) => r.user_id === user.id && r.kind === kind,
    );
    const title = `${user.name}: ${this.tr(kind)}`;
    const destination =
      route?.service === "notify.send_message"
        ? `entity:${route.entity}`
        : route?.service || "";
    return html`<td>
      <label class="check"
        ><input
          type="checkbox"
          aria-label=${title}
          .checked=${route?.enabled ?? false}
          ?disabled=${!canView}
          @change=${(e: Event) => this.updateRoute(user.id, kind, { enabled: (e.target as HTMLInputElement).checked })}
        />${this.tr(kind)}</label
      >
      ${
        route?.enabled
          ? html`<label
                >${this.tr("routeDestination")}<select
                  aria-label=${`${title}: ${this.tr("routeDestination")}`}
                  required
                  @change=${(e: Event) => {
                    const v = (e.target as HTMLSelectElement).value;
                    this.updateRoute(
                      user.id,
                      kind,
                      v.startsWith("entity:")
                        ? {
                            service: "notify.send_message",
                            entity: v.slice(7),
                            target: "",
                          }
                        : { service: v, entity: "", target: "" },
                    );
                  }}
                >
                  ${alphabeticalOptions(
                    html`
                      <option value="" .selected=${!destination}>
                        ${this.tr("noChannel")}
                      </option>
                      ${response.channels.filter((c) => c !== "notify.send_message").map((c) => html`<option value=${c} .selected=${destination === c}>${c}</option>`)}
                      ${(response.notify_entities ?? []).map((n) => html`<option value=${`entity:${n.id}`} .selected=${destination === `entity:${n.id}`}>${n.name} (${n.id})</option>`)}
                      ${destination && !response.channels.includes(destination) && !(response.notify_entities ?? []).some((n) => destination === `entity:${n.id}`) ? html`<option value=${destination} selected>${destination} · ${this.tr("missingDestination")}</option>` : nothing}
                    `,
                    this.language,
                  )}
                </select></label
              >
              ${
                kind === "email" &&
                route.service &&
                route.service !== "notify.send_message"
                  ? html`<label
                      >${this.tr("emailRecipient")}<input
                        type="email"
                        required
                        autocomplete="off"
                        aria-label=${`${user.name}: ${this.tr("emailRecipient")}`}
                        .value=${route.target}
                        @input=${(e: Event) => this.updateRoute(user.id, kind, { target: (e.target as HTMLInputElement).value })}
                    /></label>`
                  : nothing
              }`
          : nothing
      }
    </td>`;
  }
  private renderUserRoles(
    response: SettingsResponse,
    draft: HostSettings,
  ): TemplateResult {
    return html`<h3>${this.tr("userRoles")}</h3>
      <p class="muted">${this.tr("rolesHint")} ${this.tr("sidebarHint")}</p>
      <div class="roles-scroll" tabindex="0" aria-label=${this.tr("userRoles")}>
        <table class="roles-table">
          <thead>
            <tr>
              <th scope="col">${this.tr("haUser")}</th>
              <th scope="col">${this.tr("canView")}</th>
              <th scope="col">${this.tr("canEdit")}</th>
              <th scope="col">${this.tr("push")}</th>
              <th scope="col">${this.tr("email")}</th>
            </tr>
          </thead>
          <tbody>
            ${response.users.map((user) => {
              const view =
                !!user.is_admin ||
                draft.readers === null ||
                draft.readers.includes(user.id);
              return html`<tr>
                <th scope="row">
                  ${user.name}${user.is_admin ? html`<small>${this.tr("administrator")}</small>` : nothing}
                </th>
                <td>
                  <input
                    type="checkbox"
                    aria-label=${`${user.name}: ${this.tr("canView")}`}
                    .checked=${view}
                    ?disabled=${user.is_admin ?? false}
                    @change=${(e: Event) => this.setUserPermission(user.id, "readers", (e.target as HTMLInputElement).checked)}
                  />
                </td>
                <td>
                  <input
                    type="checkbox"
                    aria-label=${`${user.name}: ${this.tr("canEdit")}`}
                    .checked=${!!user.is_admin || draft.writers.includes(user.id)}
                    ?disabled=${user.is_admin ?? false}
                    @change=${(e: Event) => this.setUserPermission(user.id, "writers", (e.target as HTMLInputElement).checked)}
                  />
                </td>
                ${this.renderRoute(user, "push", view)}${this.renderRoute(user, "email", view)}
              </tr>`;
            })}
          </tbody>
        </table>
      </div>
      <p class="muted">${this.tr("routeHint")}</p>`;
  }
  private renderHostSettings(): TemplateResult | typeof nothing {
    if (!this.capabilities?.reminders || !this.admin) return nothing;
    const response = this.hostSettings;
    const draft = this.hostDraft;
    if (!response || !draft)
      return html`<section class="panel">
        <button @click=${this.loadHostSettings}>
          ${this.tr("integrationSettings")}
        </button>
      </section>`;
    const set = (
      key: keyof HostSettings,
      value: HostSettings[keyof HostSettings],
    ) => {
      this.hostDraftRevision++;
      this.hostDraft = { ...this.hostDraft!, [key]: value };
    };
    return html`<section class="panel">
      <h2>${this.tr("integrationSettings")}</h2>
      <garden-ai-settings
        .hass=${this.hass}
        .draft=${draft}
        .language=${this.language}
        @ai-settings-change=${(event: CustomEvent) => {
          for (const [key, value] of Object.entries(event.detail))
            set(key as keyof HostSettings, value as string);
        }}
      ></garden-ai-settings>
      <section class="weather-settings">
        <h3>${this.tr("weatherHints")}</h3>
        <p class="muted">${this.tr("weatherSettingsHint")}</p>
        <div class="form-grid">
          <label
            >${this.tr("weatherEntity")}<select
              aria-label=${this.tr("weatherEntity")}
              .value=${draft.weather_entity ?? ""}
              @change=${(e: Event) => set("weather_entity", (e.target as HTMLSelectElement).value)}
            >
              ${alphabeticalOptions(
                html`
                  <option value="">${this.tr("weatherDisabled")}</option>
                  ${Object.entries(this.hass?.states ?? {})
                    .filter(([id]) => id.startsWith("weather."))
                    .map(
                      ([id, state]) =>
                        html`<option
                          value=${id}
                          .selected=${id === draft.weather_entity}
                        >
                          ${String(state.attributes.friendly_name || id)}
                        </option>`,
                    )}
                `,
                this.language,
              )}
            </select></label
          ><label
            >${this.tr("weatherHours")}<input
              type="number"
              min="1"
              max="72"
              step="1"
              .value=${String(draft.weather_hours ?? 24)}
              @input=${(e: Event) => set("weather_hours", Number((e.target as HTMLInputElement).value))} /></label
          ><label
            >${this.tr("weatherThreshold")}<input
              type="number"
              min="-20"
              max="20"
              step="any"
              .value=${String(draft.frost_warning_c ?? 0)}
              @input=${(e: Event) => set("frost_warning_c", Number((e.target as HTMLInputElement).value))}
          /></label>
        </div>
      </section>
      <form
        @submit=${async (event: SubmitEvent) => {
          event.preventDefault();
          const revision = this.hostDraftRevision;
          const value = await this.action<HostSettings>(
            "set_settings",
            { settings: this.hostDraft, confirm: true },
            "",
          );
          if (value) {
            this.hostSettings = { ...this.hostSettings!, settings: value };
            if (revision === this.hostDraftRevision)
              this.hostDraft = structuredClone(value);
            this.announce("settingsSaved");
          }
        }}
      >
        <div class="form-grid" style="margin-top:18px">
          <div class="wide">${this.renderUserRoles(response, draft)}</div>
          <label class="check wide"
            ><input
              type="checkbox"
              .checked=${draft.reminders_enabled}
              @change=${(e: Event) => set("reminders_enabled", (e.target as HTMLInputElement).checked)}
            />${this.tr("reminders_enabled")}</label
          >
          <label
            >${this.tr("lead_days")}<input
              type="number"
              min="0"
              max="30"
              required
              .value=${String(draft.lead_days)}
              @input=${(e: Event) => set("lead_days", Number((e.target as HTMLInputElement).value))}
          /></label>
          <label
            >${this.tr("reminder_hour")}<input
              type="time"
              required
              step="60"
              .value=${[draft.reminder_hour, draft.reminder_minute ?? 0].map((part) => String(part).padStart(2, "0")).join(":")}
              @change=${(e: Event) => {
                const value = (e.target as HTMLInputElement).value;
                if (!/^\d{2}:\d{2}$/.test(value)) return;
                const [hour, minute] = value.split(":").map(Number);
                if (hour !== undefined && minute !== undefined) {
                  set("reminder_hour", hour);
                  set("reminder_minute", minute);
                }
              }}
          /></label>
          <label class="check wide"
            ><input
              type="checkbox"
              .checked=${draft.shared_channel_enabled}
              @change=${(e: Event) => set("shared_channel_enabled", (e.target as HTMLInputElement).checked)}
            />${this.tr("sharedChannelEnabled")}</label
          >
          <label
            >${this.tr("notify_service")}<select
              aria-label=${this.tr("notify_service")}
              ?disabled=${!draft.shared_channel_enabled}
              @change=${(e: Event) => {
                set("notify_service", (e.target as HTMLSelectElement).value);
                this.hostDraft = { ...this.hostDraft!, notify_entity: "" };
              }}
            >
              ${alphabeticalOptions(
                html`
                  <option value="" .selected=${!draft.notify_service}>
                    ${this.tr("noChannel")}
                  </option>
                  ${[...new Set([...response.channels, ...(draft.notify_service ? [draft.notify_service] : [])])].map((c) => html`<option value=${c} .selected=${draft.notify_service === c}>${c}</option>`)}
                `,
                this.language,
              )}
            </select></label
          >
          <label
            >${this.tr("notify_entity")}<input
              aria-describedby="notify-entity-help"
              placeholder="notify.…"
              ?disabled=${!draft.shared_channel_enabled || draft.notify_service !== "notify.send_message"}
              .value=${draft.notify_entity}
              ?required=${draft.shared_channel_enabled && draft.notify_service === "notify.send_message"}
              @input=${(e: Event) => set("notify_entity", (e.target as HTMLInputElement).value)}
          /></label>
          <label
            >${this.tr("reminderLanguage")}<select
              aria-label=${this.tr("reminderLanguage")}
              @change=${(e: Event) => set("language", (e.target as HTMLSelectElement).value)}
            >
              ${alphabeticalOptions(
                html`
                  ${languages.map((code) => html`<option value=${code} .selected=${draft.language === code}>${languageNames[code]}</option>`)}
                `,
                this.language,
              )}
            </select></label
          >
        </div>
        <p class="notice">
          ${this.tr("reminderInfo")} ${this.tr("reminderCatchup")}
        </p>
        <p class="muted" id="notify-entity-help">
          ${this.tr("notifyEntityHint")}
        </p>
        <button class="primary" type="submit" ?disabled=${this.busy}>
          ${this.tr("save")}
        </button>
      </form>
      <details>
        <summary>${this.tr("deliveryLog")}</summary>
        ${this.deliveries.length ? this.deliveries.map((d) => html`<p><span class="badge">${this.tr(d.state)}</span> ${d.description}</p>`) : html`<p>${this.tr("noDeliveries")}</p>`}
      </details>
    </section>`;
  }
  private renderSettings(): TemplateResult {
    return html` <div
        class="settings-menu"
        role="group"
        aria-label=${this.tr("settings")}
      >
        ${settingsSections.map(
          (section) =>
            html`<button
              type="button"
              aria-pressed=${String(this.settingsSection === section)}
              @click=${() => {
                this.settingsSection = section;
              }}
            >
              ${section === "tours" ? phrase(this.language, "Einführungstouren", "Guided tours") : this.tr(section)}
            </button>`,
        )}
      </div>
      <div class="settings-grid">
        <section
          class="panel settings-pane"
          ?hidden=${this.settingsSection !== "plantCategories"}
          aria-labelledby="categories-title"
        >
          <div class="section-head">
            <h2 id="categories-title">${this.tr("plantCategories")}</h2>
            ${this.editable ? html`<button @click=${() => this.startEditor("plant_categories")}>${icon("plus")}${this.tr("newCategory")}</button>` : nothing}
          </div>
          <p class="muted">${this.tr("categoryManagementHint")}</p>
          ${categoryOptions(this.tables.plant_categories, this.language).map(
            (option) => {
              const record = this.tables.plant_categories.find(
                (r) => text(r, "category_value") === option.value,
              )!;
              const count = this.tables.plants.filter(
                (p) => text(p, "category") === option.value,
              ).length;
              return html`<div class="item row category-row">
                <div>
                  <strong>${option.label}</strong>
                  <p class="muted">${this.tr("plants")}: ${count}</p>
                </div>
                ${
                  this.editable
                    ? html`<div class="actions">
                        <button
                          aria-label=${`${this.tr("edit")}: ${option.label}`}
                          @click=${() => this.startEditor("plant_categories", record)}
                        >
                          ${this.tr("edit")}</button
                        ><button
                          class="danger"
                          aria-label=${`${this.tr("delete")}: ${option.label}`}
                          @click=${() => {
                            this.error = "";
                            this.deleting = {
                              table: "plant_categories",
                              record,
                            };
                          }}
                        >
                          ${this.tr("delete")}
                        </button>
                      </div>`
                    : nothing
                }
              </div>`;
            },
          )}
        </section>
        <section
          class="panel settings-pane"
          ?hidden=${this.settingsSection !== "appearance"}
        >
          <h2>${this.tr("appearance")}</h2>
          <p class="muted">${this.tr("languageHint")}</p>
          <label
            >${this.tr("language")}<select
              aria-label=${this.tr("language")}
              @change=${(e: Event) => {
                this.languagePreference = (e.target as HTMLSelectElement).value;
                try {
                  localStorage.setItem(
                    "garden-planner-language",
                    this.languagePreference,
                  );
                } catch {
                  /* browser may disable storage */
                }
              }}
            >
              ${alphabeticalOptions(
                html`
                  <option value="" .selected=${this.languagePreference === ""}>
                    ${this.tr("automatic")}
                  </option>
                  ${languages.map((code) => html`<option value=${code} .selected=${this.languagePreference === code}>${languageNames[code]}</option>`)}
                `,
                this.language,
              )}
            </select></label
          >
          <label class="font-size-setting">
            <span
              >${this.tr("fontSize")}
              <strong aria-hidden="true"
                >${this.fontSizePreview} %</strong
              ></span
            >
            <input
              type="range"
              min=${fontSizeMin}
              max=${fontSizeMax}
              step=${fontSizeStep}
              aria-label=${this.tr("fontSize")}
              aria-valuetext=${`${this.fontSizePreview} %`}
              .value=${String(this.fontSizePreview)}
              @input=${(event: Event) => {
                this.fontSizePreview = (
                  event.target as HTMLInputElement
                ).valueAsNumber;
              }}
              @change=${(event: Event) => {
                const size = (event.target as HTMLInputElement).valueAsNumber;
                if (!validFontSize(size)) return;
                this.fontSize = this.fontSizePreview = size;
                try {
                  localStorage.setItem(fontSizeKey, String(size));
                } catch {
                  // The current panel still uses the selected size.
                }
              }}
            />
          </label>
          <dl>
            <dt>${this.tr("timezone")}</dt>
            <dd>${this.timeZone}</dd>
          </dl>
        </section>
        <section
          class="panel settings-pane"
          ?hidden=${this.settingsSection !== "dataManagement"}
        >
          <h2>${this.tr("dataManagement")}</h2>
          <p class="muted">${this.tr("dataSafetyBody")}</p>
          ${
            this.admin
              ? html`<label class="check" style="margin-bottom: 12px"
                    ><input
                      type="checkbox"
                      .checked=${this.exportImages}
                      ?disabled=${this.busy}
                      @change=${(event: Event) => {
                        this.exportImages = (
                          event.target as HTMLInputElement
                        ).checked;
                      }}
                    />${phrase(this.language, "Bilddaten in JSON- und CSV-Export einschließen", "Include image data in JSON and CSV exports")}</label
                  >
                  <div class="backup-options">
                    <div class="backup-option">
                      <div>
                        <button
                          class="primary"
                          ?disabled=${this.busy}
                          @click=${() => this.exportFile("archive")}
                        >
                          ${phrase(this.language, "Komplettsicherung (ZIP)", "Complete backup (ZIP)")}
                        </button>
                      </div>
                      <p class="muted">
                        ${phrase(this.language, "Empfohlen für Datensicherung und Umzug. Enthält alle Gartendaten und Originalbilder in einer einzigen Datei (.gp.zip).", "Recommended for backup and migration. Includes all garden data and original images in a single file (.gp.zip).")}
                      </p>
                    </div>
                    <div class="backup-option">
                      <div>
                        <button
                          ?disabled=${this.busy}
                          @click=${() => this.exportFile("json")}
                        >
                          ${this.tr("exportJson")}
                        </button>
                      </div>
                      <p class="muted">
                        ${phrase(this.language, "Für Datenaustausch und manuelle Bearbeitung. Bilddaten sind optional; reine Fotoeinträge ohne Text entfallen beim Export ohne Bilder.", "For data exchange and manual editing. Images are optional; photo-only entries without text are omitted when exporting without images.")}
                      </p>
                    </div>
                    <div class="backup-option">
                      <div>
                        <button
                          ?disabled=${this.busy}
                          @click=${() => this.exportFile("csv")}
                        >
                          ${this.tr("exportCsv")}
                        </button>
                      </div>
                      <p class="muted">
                        ${phrase(this.language, "Für Tabellenprogramme wie Excel und eigene Auswertungen. Bilddaten sind optional; reine Fotoeinträge ohne Text entfallen beim Export ohne Bilder.", "For spreadsheets such as Excel and custom analysis. Images are optional; photo-only entries without text are omitted when exporting without images.")}
                      </p>
                    </div>
                    <div class="backup-option">
                      <div>
                        <button
                          ?disabled=${this.busy}
                          @click=${async () => {
                            const name = await this.action<string>(
                              "backup",
                              {},
                              "backupSaved",
                            );
                            if (name) await this.loadBackups();
                          }}
                        >
                          ${this.tr("backup")}
                        </button>
                      </div>
                      <p class="muted">
                        ${phrase(this.language, "Erstellt eine lokale SQLite-Sicherung auf dem Home-Assistant-System, inklusive aller Originalbilder. Wiederherstellung über die Liste unten. Für die gesamte Home-Assistant-Konfiguration verwende eine HA-Sicherung.", "Creates a local SQLite backup on the Home Assistant system, including all original images. Restore it from the list below. Use a Home Assistant backup for the entire HA configuration.")}
                      </p>
                    </div>
                  </div>
                  <div class="filters" style="margin-top:20px">
                    <label
                      >${this.tr("importMode")}<select
                        ?disabled=${this.busy || !!this.uploadRequest}
                        @change=${(e: Event) => {
                          this.importMode = (e.target as HTMLSelectElement)
                            .value as "merge" | "replace";
                        }}
                      >
                        ${alphabeticalOptions(
                          html`
                            <option
                              value="merge"
                              .selected=${this.importMode === "merge"}
                            >
                              ${this.tr("merge")}
                            </option>
                            <option
                              value="replace"
                              .selected=${this.importMode === "replace"}
                            >
                              ${this.tr("replace")}
                            </option>
                          `,
                          this.language,
                        )}
                      </select></label
                    ><label
                      >${this.tr("importData")}<input
                        class="file-input"
                        type="file"
                        accept=".json,.zip"
                        ?disabled=${this.busy}
                        @change=${this.selectImport}
                    /></label>
                  </div>
                  ${this.renderImportProgress()}
                  <p class="muted">
                    ${phrase(this.language, "Bildarchive (.gp.zip) bis 4 GiB, JSON bis 256 MiB, CSV-ZIP bis 20 MiB.", "Image archives (.gp.zip) up to 4 GiB, JSON up to 256 MiB, CSV ZIP up to 20 MiB.")}
                  </p>
                  <h3>${this.tr("backups")}</h3>
                  ${this.backups.map(
                    (backup) =>
                      html`<div class="item">
                        <div class="item-content break">
                          <strong>${this.backupDate(backup)}</strong>
                          <div>
                            ${this.backupKind(backup.name)}${this.backupSize(backup) ? html` · ${this.backupSize(backup)}` : nothing}
                          </div>
                          <small class="muted">${backup.name}</small>
                        </div>
                        <button
                          ?disabled=${this.busy}
                          @click=${() => this.previewRestore(backup.name)}
                        >
                          ${this.tr("restorePreview")}
                        </button>
                      </div>`,
                  )}`
              : html`<p class="notice">${this.tr("adminOnly")}</p>`
          }
        </section>
        <div
          class="settings-pane"
          ?hidden=${this.settingsSection !== "integrationSettings"}
        >
          ${this.renderHostSettings()}
          ${
            !this.capabilities?.reminders
              ? html`<section class="panel">
                  <h2>${this.tr("notifications")}</h2>
                  <p class="muted">${this.tr("notificationsHint")}</p>
                </section>`
              : !this.admin
                ? html`<section class="panel">
                    <h2>${this.tr("integrationSettings")}</h2>
                    <p class="notice">${this.tr("readOnly")}</p>
                  </section>`
                : nothing
          }
        </div>
        <div class="settings-pane" ?hidden=${this.settingsSection !== "tours"}>
          <garden-tour management .language=${this.language}></garden-tour>
        </div>
      </div>`;
  }
  protected render(): TemplateResult {
    const newAction: [string, Table] =
      this.page === "plants"
        ? ["newPlant", "plants"]
        : this.page === "locations"
          ? ["newLocation", "locations"]
          : ["newSowing", "cultivations"];
    return html`${
        this.embedded
          ? nothing
          : html`<header class="ha-navigation">
              <button
                type="button"
                class="icon"
                aria-label=${this.tr("haMenu")}
                title=${this.tr("haMenu")}
                @click=${() => this.dispatchEvent(new CustomEvent("hass-toggle-menu", { bubbles: true, composed: true }))}
              >
                ${icon("menu")}
              </button>
              <span>Home Assistant</span>
            </header>`
      }
      <div class="app">
        <aside>
          <div class="brand">
            <span class="brand-icon">${icon("plants")}</span>
            <div>
              <strong>Garden Planner</strong
              ><small>${this.tr("growRemember")}</small>
            </div>
          </div>
          <nav aria-label="Garden Planner">
            ${pages.map((page) => html`<button aria-current=${this.page === page ? "page" : nothing} @click=${() => this.navigate(page)}>${icon(page)}<span class="nav-label">${this.tr(page)}</span></button>`)}
          </nav>
          <div class="aside-footer">${this.tr("tagline")}</div>
        </aside>
        <main
          class=${this.page === "overview" ? "overview-page" : this.page === "cultures" && this.cultureView === "garden" ? "garden-page" : ""}
        >
          ${this.page !== "overview" ? html`<div class="back-overview-bar"><button class="back-overview" aria-label=${this.tr("backOverview")} @click=${() => this.backToOverview()}>← ${this.tr("backOverview")}</button></div>` : nothing}
          <header class="topbar">
            <div>
              <div class="eyebrow">Garden Planner</div>
              <h1>${this.tr(this.page)}</h1>
              <p class="muted">
                ${this.tr(this.page === "reminders" ? "personalSubtitle" : "overviewIntro")}
              </p>
            </div>
            <div class="actions">
              <button
                class="icon"
                aria-label=${this.tr("refresh")}
                ?disabled=${this.busy}
                @click=${() => this.refresh()}
              >
                ${icon("refresh")}</button
              >${this.editable && !["settings", "reminders", "neighbors", "seeds", "bedplan"].includes(this.page) ? html`<button class="primary" aria-label=${this.tr(newAction[0])} ?disabled=${this.busy || !this.loaded || (newAction[1] === "cultivations" && !this.plantList.length)} @click=${() => this.startEditor(newAction[1])}>${icon("plus")}<span class="topbar-action-label">${this.tr(newAction[0])}</span></button>` : nothing}
            </div>
          </header>
          ${this.error ? html`<p class="notice error" role="alert">${this.error}<button class="link" @click=${() => this.refresh()}>${this.tr("retry")}</button></p>` : nothing}
          ${this.loaded ? html`<garden-tour .topic=${this.page} .language=${this.language}></garden-tour>` : nothing}
          ${this.loaded && !this.editable && this.page !== "reminders" ? html`<p class="notice">${this.tr("readOnly")}</p>` : nothing}
          ${
            !this.loaded
              ? html`<p role="status">${this.tr("loading")}</p>`
              : this.page === "overview"
                ? this.renderOverview()
                : this.page === "calendar"
                  ? this.renderCalendar()
                  : this.page === "bedplan"
                    ? html`<garden-bed-planner
                        .api=${this.api}
                        .tables=${this.tables}
                        .draftKey=${this.viewStorageKey ? this.viewStorageKey + ":bed" : ""}
                        .editable=${this.editable}
                        .language=${this.language}
                        .today=${todayInZone(this.timeZone)}
                        @planner-changed=${() => this.refresh()}
                      ></garden-bed-planner>`
                    : this.page === "plants"
                      ? html`${this.editable && this.capabilities?.ai_plants ? html`<garden-ai-plants .draftKey=${this.viewStorageKey ? this.viewStorageKey + ":ai" : ""} .api=${this.api} .hass=${this.hass} .categoryRecords=${this.tables.plant_categories} .language=${this.language} @planner-changed=${() => this.refresh()}></garden-ai-plants>` : nothing}${this.renderFilters()}${
                          !this.tables.plants.length
                            ? this.empty(
                                "emptyPlants",
                                "emptyPlantsBody",
                                "newPlant",
                                () => this.startEditor("plants"),
                              )
                            : this.filteredPlants().length
                              ? html`<div class="grid">
                                  ${repeat(
                                    this.filteredPlants(),
                                    (p) => p.id,
                                    (p) => this.renderPlantCard(p),
                                  )}
                                </div>`
                              : this.empty("noResults")
                        }`
                      : this.page === "cultures"
                        ? this.renderCultures()
                        : this.page === "history"
                          ? html`<section class="panel">
                              ${this.renderHistory()}
                            </section>`
                          : this.page === "locations"
                            ? this.renderLocations()
                            : this.page === "reminders"
                              ? this.renderPersonalReminders()
                              : this.page === "neighbors"
                                ? this.renderNeighbors()
                                : this.page === "seeds"
                                  ? this.renderSeeds()
                                  : this.renderSettings()
          }
        </main>
      </div>
      ${this.renderPostpone()}${this.renderDetail()}${this.renderEditor()}${this.renderReview()}${this.renderTaskConfirmation()}${this.renderNeighborEditor()}
      <dialog
        id="delete-dialog"
        aria-labelledby="delete-title"
        @cancel=${(e: Event) => {
          if (this.busy) e.preventDefault();
        }}
        @close=${() => {
          this.deleting = null;
        }}
      >
        <div class="dialog-head">
          <h2 id="delete-title">${this.tr("deleteTitle")}</h2>
        </div>
        <div class="dialog-body">
          <p>
            ${this.deleting?.table === "plant_categories" ? this.categoryLabel(text(this.deleting.record, "category_value")) : this.tr("deleteBody")}
          </p>
          ${
            this.categoryPlants.length
              ? html`<div class="notice" role="alert">
                  <p>${this.tr("categoryUsedHint")}</p>
                  <ul>
                    ${this.categoryPlants.map((plant) => html`<li>${text(plant, "name")}</li>`)}
                  </ul>
                </div>`
              : nothing
          }
          ${this.deleting?.table === "plants" ? html`<p class="notice">${phrase(this.language, "Eigene Tätigkeitszeiträume, Sorten und Nachbarschaftsverknüpfungen werden mit entfernt. Bei verknüpften Kulturen, Aufgaben, Beetbelegungen oder Saatgutbeständen bleibt das Löschen gesperrt; archiviere die Pflanze, um diese Daten zu erhalten.", "Owned activity periods, varieties and neighbor links are removed too. Linked cultures, tasks, bed placements or seed stock block deletion; archive the plant to preserve those records.")}</p>` : nothing}
          ${this.error ? html`<p class="notice error" role="alert">${this.error}</p>` : nothing}
        </div>
        <div class="dialog-foot">
          <button
            ?disabled=${this.busy}
            @click=${() => {
              this.deleting = null;
            }}
          >
            ${this.tr("cancel")}</button
          ><button
            class="danger"
            ?disabled=${this.busy || this.categoryPlants.length > 0}
            @click=${this.removeRecord}
          >
            ${this.tr("confirmDelete")}
          </button>
        </div>
      </dialog>
      <garden-image-viewer .language=${this.language}></garden-image-viewer>
      <div role="status" aria-live="polite">
        ${this.toast ? html`<div class="toast">${this.toast}</div>` : nothing}
      </div>`;
  }
}
if (!customElements.get("garden-planner-panel"))
  customElements.define("garden-planner-panel", GardenPlannerPanel);
