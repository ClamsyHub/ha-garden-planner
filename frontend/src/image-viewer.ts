import { LitElement, html, css } from "lit";
import type { Language } from "./types";
import { t, phrase } from "./i18n";

/** A top-layer modal preserves the originating page, dialog and scroll position. */
export class ImageViewer extends LitElement {
  static properties = {
    loading: { state: true },
    failed: { state: true },
    language: {},
    image: { state: true },
    description: { state: true },
  };
  language: Language = "de";
  private loading = false;
  private failed = false;
  private generation = 0;
  private loader?: () => Promise<string>;
  private image = "";
  private description = "";
  private source?: HTMLImageElement;
  private root?: ShadowRoot;
  private positions: { node: HTMLElement; top: number; left: number }[] = [];
  static styles = css`
    :host {
      display: contents;
    }
    dialog {
      position: fixed;
      inset: 0;
      width: 100vw;
      width: 100dvw;
      height: 100vh;
      height: 100dvh;
      max-width: none;
      max-height: none;
      margin: 0;
      padding: 0;
      border: 0;
      background: #101614;
      color: #fff;
      box-sizing: border-box;
      overflow: hidden;
      overscroll-behavior: contain;
    }
    dialog[open] {
      display: grid;
      grid-template-rows: 1fr auto;
    }
    dialog::backdrop {
      background: #101614;
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      min-height: 0;
      object-fit: contain;
      cursor: zoom-out;
    }
    button {
      position: absolute;
      top: max(12px, env(safe-area-inset-top));
      right: max(12px, env(safe-area-inset-right));
      width: 48px;
      height: 48px;
      border-radius: 50%;
      border: 1px solid #fff9;
      background: #152019dd;
      color: #fff;
      font-size: calc(30px * var(--gp-font-scale, 1));
      cursor: pointer;
    }
    button.retry {
      position: static;
      width: auto;
      height: auto;
      min-height: 44px;
      margin-left: 12px;
      padding: 8px 14px;
      font-size: calc(14px * var(--gp-font-scale, 1));
    }
    button:focus-visible {
      outline: 3px solid #a6dfb4;
      outline-offset: 3px;
    }
    p {
      font: calc(14px * var(--gp-font-scale, 1))/1.5 system-ui;
      margin: 0;
      padding: 8px 16px max(8px, env(safe-area-inset-bottom));
      text-align: center;
    }
  `;
  connectedCallback() {
    super.connectedCallback();
    const root = this.getRootNode();
    if (root instanceof ShadowRoot) {
      this.root = root;
      root.addEventListener("click", this.activate, true);
      root.addEventListener("keydown", this.activate, true);
    }
  }
  disconnectedCallback() {
    this.root?.removeEventListener("click", this.activate, true);
    this.root?.removeEventListener("keydown", this.activate, true);
    this.close();
    super.disconnectedCallback();
  }
  private activate = (event: Event) => {
    const path = event.composedPath();
    if (
      path.some(
        (node) =>
          node instanceof HTMLElement &&
          (node.localName === "garden-image-viewer" ||
            node.matches("garden-journal-photo[passive], img.task-photo")),
      )
    )
      return;
    const image = path.find((node) => node instanceof HTMLImageElement) as
      HTMLImageElement | undefined;
    if (!image || !/^data:image\/(png|jpeg|webp);base64,/.test(image.src))
      return;
    if (event instanceof KeyboardEvent && !["Enter", " "].includes(event.key))
      return;
    event.preventDefault();
    event.stopPropagation();
    const photo = path.find(
      (node) =>
        node instanceof HTMLElement &&
        node.localName === "garden-journal-photo",
    ) as (HTMLElement & { fullImage: () => Promise<string> }) | undefined;
    void this.open(image, photo ? () => photo.fullImage() : undefined);
  };
  private async loadOriginal(): Promise<void> {
    const loader = this.loader,
      generation = ++this.generation;
    if (!loader) return;
    this.loading = true;
    this.failed = false;
    try {
      const image = await loader();
      if (
        generation === this.generation &&
        this.isConnected &&
        this.source?.isConnected
      )
        this.image = image;
    } catch {
      if (generation === this.generation) this.failed = true;
    } finally {
      if (generation === this.generation) this.loading = false;
    }
  }
  private async open(source: HTMLImageElement, loader?: () => Promise<string>) {
    this.generation++;
    this.loader = loader;
    this.loading = !!loader;
    this.failed = false;
    this.source = source;
    this.positions = [];
    let node: Node | null = source;
    while (node) {
      if (node instanceof HTMLElement)
        this.positions.push({
          node,
          top: node.scrollTop,
          left: node.scrollLeft,
        });
      node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
    }
    source.focus({ preventScroll: true });
    this.image = source.src;
    this.description = source.alt;
    await this.updateComplete;
    if (!this.isConnected || !source.isConnected) return;
    this.renderRoot.querySelector("dialog")?.showModal();
    if (loader) void this.loadOriginal();
  }
  close() {
    this.generation++;
    this.loader = undefined;
    this.loading = false;
    this.failed = false;
    this.renderRoot.querySelector("dialog")?.close();
    this.image = "";
    if (this.source?.isConnected) this.source.focus({ preventScroll: true });
    for (const { node, top, left } of this.positions)
      if (node.isConnected) {
        node.scrollTop = top;
        node.scrollLeft = left;
      }
    this.source = undefined;
    this.positions = [];
  }
  protected render() {
    return html`<dialog
      aria-label=${phrase(this.language, "Bild in Bildschirmgröße", "Full-screen image")}
      @cancel=${(event: Event) => {
        event.preventDefault();
        this.close();
      }}
      @click=${() => this.close()}
      @wheel=${(event: Event) => event.preventDefault()}
    >
      ${this.image ? html`<img src=${this.image} alt=${this.description} />` : html``}
      <button
        type="button"
        aria-label=${phrase(this.language, "Bildansicht schließen", "Close image viewer")}
        @click=${() => this.close()}
      >
        ×
      </button>
      <p>
        ${
          this.loading
            ? html`<span role="status"
                >${t(this.language, "photoLoading")}</span
              >`
            : this.failed
              ? html`<span role="alert"
                    >${t(this.language, "photoLoadError")}</span
                  ><button
                    type="button"
                    class="retry"
                    @click=${(event: Event) => {
                      event.stopPropagation();
                      void this.loadOriginal();
                    }}
                  >
                    ${t(this.language, "retry")}
                  </button>`
              : phrase(
                  this.language,
                  "Zum Zurückkehren erneut auf das Bild tippen oder Escape drücken.",
                  "Tap the image again or press Escape to return.",
                )
        }
      </p>
    </dialog>`;
  }
}
if (!customElements.get("garden-image-viewer"))
  customElements.define("garden-image-viewer", ImageViewer);
