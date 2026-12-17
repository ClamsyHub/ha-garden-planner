import { css, html, LitElement } from "lit";
import { keyed } from "lit/directives/keyed.js";
import type { Hass, Page } from "./types";

const startPages = ["overview", "cultures", "plants", "history"] as const;
type StartPage = (typeof startPages)[number];

class GardenPlannerCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    startPage: { state: true },
    shortcutPage: { state: true },
    backPath: { state: true },
  };
  static styles = css`
    :host {
      display: block;
      width: 100%;
      min-width: 0;
    }
  `;

  declare hass?: Hass;
  private startPage: StartPage = "overview";
  private shortcutPage?: StartPage;
  private backPath = "";
  private readonly updateShortcut = (): void => {
    const target = new URLSearchParams(location.search).get("garden_page");
    this.shortcutPage = startPages.find((page) => page === target);
  };

  connectedCallback(): void {
    super.connectedCallback();
    this.updateShortcut();
    window.addEventListener("location-changed", this.updateShortcut);
    window.addEventListener("popstate", this.updateShortcut);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("location-changed", this.updateShortcut);
    window.removeEventListener("popstate", this.updateShortcut);
  }

  static getStubConfig(): { type: string } {
    return { type: "custom:garden-planner-card" };
  }

  setConfig(config: {
    type?: string;
    start_page?: Page;
    back_path?: string;
  }): void {
    if (config?.type !== "custom:garden-planner-card") {
      throw new Error("Use type: custom:garden-planner-card");
    }
    const page = startPages.find(
      (candidate) => candidate === (config.start_page ?? "overview"),
    );
    if (!page)
      throw new Error(
        "start_page must be overview, cultures, plants, or history",
      );
    const backPath = config.back_path ?? "";
    if (
      backPath &&
      (!backPath.startsWith("/") ||
        new URL(backPath, location.origin).origin !== location.origin)
    )
      throw new Error("back_path must be a local dashboard path");
    this.startPage = page;
    this.backPath = backPath;
  }

  protected render() {
    return keyed(
      this.shortcutPage,
      html`<garden-planner-panel
        embedded
        .hass=${this.hass}
        .initialPage=${this.shortcutPage ?? this.startPage}
        .dashboardBackPath=${this.shortcutPage ? this.backPath : ""}
      ></garden-planner-panel>`,
    );
  }
}

if (!customElements.get("garden-planner-card")) {
  customElements.define("garden-planner-card", GardenPlannerCard);
  const registry = window as Window & {
    customCards?: { type: string; name: string; description: string }[];
  };
  (registry.customCards ??= []).push({
    type: "garden-planner-card",
    name: "Garden Planner",
    description: "Use Garden Planner in a full-width dashboard view.",
  });
}
