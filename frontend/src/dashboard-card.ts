import { css, html, LitElement } from "lit";
import type { Hass, Page } from "./types";

const startPages = ["overview", "cultures", "plants", "history"] as const;
type StartPage = (typeof startPages)[number];

class GardenPlannerCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    startPage: { state: true },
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

  static getStubConfig(): { type: string } {
    return { type: "custom:garden-planner-card" };
  }

  setConfig(config: { type?: string; start_page?: Page }): void {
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
    this.startPage = page;
  }

  protected render() {
    return html`<garden-planner-panel
      embedded
      .hass=${this.hass}
      .initialPage=${this.startPage}
    ></garden-planner-panel>`;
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
