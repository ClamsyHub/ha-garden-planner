import { phrase } from "./i18n";
import { alphabeticalOptions } from "./select-options";
import { LitElement, css, html, nothing } from "lit";
import { styles } from "./styles";
import type { Hass, HostSettings, Language } from "./types";
import countries from "./countries.json";

export function addressFields(country: string, language: Language) {
  return {
    postal: !["AE", "HK", "MO", "QA"].includes(country),
    postalLabel:
      country === "IE"
        ? phrase(language, "Eircode (optional)", "Eircode (optional)")
        : country === "US"
          ? phrase(language, "ZIP-Code", "ZIP code")
          : phrase(language, "Postleitzahl", "Postal code"),
    regionLabel: ["US", "AU", "BR", "IN", "MX"].includes(country)
      ? phrase(language, "Bundesstaat / Region", "State / region")
      : ["CA", "IT", "ES", "ZA"].includes(country)
        ? phrase(language, "Provinz / Region", "Province / region")
        : phrase(language, "Region (optional)", "Region (optional)"),
  };
}

class AISettings extends LitElement {
  static properties = {
    hass: { attribute: false },
    draft: { attribute: false },
    language: {},
  };
  static styles = [
    styles,
    css`
      :host {
        min-height: 0;
      }
    `,
  ];
  hass?: Hass;
  draft?: HostSettings;
  language: Language = "de";
  private change(key: string, value: string) {
    this.dispatchEvent(
      new CustomEvent("ai-settings-change", {
        detail: { [key]: value },
        bubbles: true,
        composed: true,
      }),
    );
  }
  protected render() {
    const tr = (a: string, b: string) => phrase(this.language, a, b);
    const draft = this.draft;
    if (!draft) return nothing;
    const display = new Intl.DisplayNames([this.language], { type: "region" });
    const fields = addressFields(draft.region_country ?? "", this.language);
    const entities = Object.entries(this.hass?.states ?? {}).filter(([id]) =>
      id.startsWith("ai_task."),
    );
    const input = (key: keyof HostSettings, title: string) =>
      html`<label
        >${title}<input
          aria-label=${title}
          maxlength="120"
          .value=${String(draft[key] ?? "")}
          @input=${(e: Event) => this.change(key, (e.target as HTMLInputElement).value)}
      /></label>`;
    const selectAI = (key: "ai_entity" | "ai_image_entity", title: string) =>
      html`<label
        >${title}<select
          .value=${draft[key] ?? ""}
          @change=${(e: Event) => this.change(key, (e.target as HTMLSelectElement).value)}
        >
          ${alphabeticalOptions(
            html`
              <option value="">
                ${tr("Nicht eingerichtet", "Not configured")}
              </option>
              ${entities.filter(([, state]) => (Number(state.attributes.supported_features) & (key === "ai_entity" ? 1 : 4)) !== 0).map(([id, state]) => html`<option value=${id} .selected=${draft[key] === id}>${String(state.attributes.friendly_name ?? id)} (${id})</option>`)}
            `,
            this.language,
          )}
        </select></label
      >`;
    return html`<section style="margin-bottom:24px">
      <h3>
        ${tr("KI-Pflanzenanlage & Gartenregion", "AI plant creation & garden region")}
      </h3>
      <details class="notice">
        <summary style="cursor:pointer">
          <span aria-hidden="true">ⓘ</span>
          ${tr("Wie richte ich die KI ein?", "How do I set up AI?")}
        </summary>
        <ol>
          <li>
            ${tr("In Home Assistant unter Einstellungen → Geräte & Dienste eine KI-Integration wie OpenAI, Google Gemini oder Anthropic hinzufügen.", "In Home Assistant, go to Settings → Devices & services and add an AI integration such as OpenAI, Google Gemini, or Anthropic.")}
          </li>
          <li>
            ${tr("In der gewählten Integration eine KI-Aufgabe (AI Task) hinzufügen und ein Modell für Text / strukturierte Daten auswählen. Ein Conversation Agent allein reicht nicht aus.", "Add an AI Task in the selected integration and choose a model for text / structured data. A conversation agent alone is insufficient.")}
          </li>
          <li>
            ${tr("Für Bilder optional eine bildfähige AI Task konfigurieren. Die verfügbaren Funktionen hängen von Home-Assistant-Version, Anbieter und Modell ab.", "For images, optionally configure an image-capable AI Task. Available features depend on Home Assistant version, provider and model.")}
          </li>
          <li>
            ${tr("Die Aufgaben unten auswählen, Gartenregion ausfüllen und die Home-Assistant-Einstellungen speichern. Anschließend unter Meine Pflanzen → Pflanze mit KI vorbereiten starten.", "Choose the tasks below, enter your garden region and save the Home Assistant settings. Then open My plants → Prepare plant with AI.")}
          </li>
        </ol>
        <p>
          <strong>OpenAI Free</strong>
          ${tr("Ein kostenloses ChatGPT-Konto allein stellt keinen API-Zugang für Home Assistant bereit. Dafür brauchst du einen API-Schlüssel und ein API-Projekt mit verfügbarem Guthaben oder aktiver Abrechnung.", "A free ChatGPT account alone does not provide API access for Home Assistant. You need an API key and an API project with available credits or active billing.")}
        </p>
        <p>
          ${tr("API-Aufrufe und Bilder können Kosten verursachen. Es werden Pflanzenname, Gartenregion und Namen vorhandener Pflanzen an den gewählten Anbieter übertragen, keine Adresse, Benutzer oder Sensorwerte. Vorschläge und Schnittskizzen fachlich prüfen. Ohne KI bleibt die manuelle Anlage verfügbar.", "API calls and images may incur costs. The plant name, garden region and existing plant names are sent to the selected provider, without street addresses, users or sensor values. Review suggestions and pruning diagrams. Manual creation remains available without AI.")}
        </p>
        <a
          href="https://www.home-assistant.io/integrations/openai_conversation/"
          target="_blank"
          rel="noopener noreferrer"
          >${tr("Offizielle Einrichtungsanleitung", "Official setup guide")}</a
        >
      </details>
      <div class="form-grid">
        ${selectAI("ai_entity", tr("KI-Aufgabe für Pflanzendaten", "AI task for plant data"))}
        ${selectAI("ai_image_entity", tr("KI-Aufgabe für Bilder (optional)", "AI task for images (optional)"))}
        <label
          >${tr("Land", "Country")}<select
            aria-label=${tr("Land", "Country")}
            .value=${draft.region_country ?? ""}
            @change=${(e: Event) => {
              this.dispatchEvent(
                new CustomEvent("ai-settings-change", {
                  detail: {
                    region_country: (e.target as HTMLSelectElement).value,
                    region_postal_code: "",
                    region_locality: "",
                    region_subdivision: "",
                  },
                  bubbles: true,
                  composed: true,
                }),
              );
            }}
          >
            ${alphabeticalOptions(
              html`
                <option value="">
                  ${tr("Land auswählen", "Choose country")}
                </option>
                ${[...countries].sort((a, b) => (display.of(a) ?? a).localeCompare(display.of(b) ?? b, this.language)).map((code) => html`<option value=${code} .selected=${draft.region_country === code}>${display.of(code)}</option>`)}
              `,
              this.language,
            )}
          </select></label
        >
        ${draft.region_country ? html`${fields.postal ? input("region_postal_code", fields.postalLabel) : nothing}${input("region_locality", tr("Ort / Stadt", "Town / city"))}${input("region_subdivision", fields.regionLabel)}` : nothing}
      </div>
      <p class="muted">
        ${tr("Land und Ort sind für die KI erforderlich. Postleitzahl und Region ergänzen die örtlichen Bedingungen; es erfolgt keine automatische Adresssuche. Speichern über die Schaltfläche für die Home-Assistant-Einstellungen unten.", "Country and locality are required for AI. Postal code and region refine local conditions; no automatic address lookup takes place. Save using the Home Assistant settings button below.")}
      </p>
    </section>`;
  }
}
if (!customElements.get("garden-ai-settings"))
  customElements.define("garden-ai-settings", AISettings);
