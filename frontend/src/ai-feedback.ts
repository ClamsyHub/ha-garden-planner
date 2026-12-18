import { errorText, label, phrase } from "./i18n";
import type { Language } from "./types";

// Machine codes are presentation labels, not model prose to translate by guessing.
const reviewLabels: Record<string, string> = {
  outdoors: "Freiland",
  greenhouse: "Gewächshaus",
  cold_frame: "Frühbeet",
  indoors: "Vorziehen",
  good: "guter Nachbar",
  bad: "ungünstiger Nachbar",
  neutral: "neutral",
  established: "als gesichert eingestuft",
  practical: "praktische Einschätzung",
  traditional: "traditionelle Empfehlung",
  uncertain: "unsicher",
};
export function aiReviewText(text: string, language: Language): string {
  const german =
    "Unplausible oder nicht unterstützte Angaben bleiben zur Prüfung leer";
  const english = "Invalid or unsupported values were left blank for review";
  const warning = phrase(language, german, english);
  const readable = text
    .split("\n")
    .map((line) => {
      const prefix = [german, english, warning].find((candidate) =>
        line.startsWith(candidate + ": "),
      );
      if (!prefix) return line;
      const fields = line
        .slice(prefix.length + 2)
        .replace(/\.$/, "")
        .split(", ");
      if (fields.some((field) => !/^[a-z_]+$/.test(field))) return line;
      return `${warning}: ${fields.map((field) => label(language, field)).join(", ")}.`;
    })
    .join("\n");
  const translated = (key: string) =>
    phrase(language, reviewLabels[key] || key, key);
  return readable
    .replace(
      /^(outdoors|greenhouse|cold_frame|indoors):/gm,
      (_, key: string) => `${translated(key)}:`,
    )
    .replace(
      /— (good|bad|neutral) \/ (established|practical|traditional|uncertain):/g,
      (_, relation: string, basis: string) =>
        `— ${translated(relation)} / ${translated(basis)}:`,
    );
}
export function aiFailure(error: unknown, language: Language): string {
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    (error.code === "auth_required" || error.code === "plant_exists")
  )
    return errorText(language, error);
  const code =
    error && typeof error === "object" && "code" in error
      ? String(error.code)
      : "";
  const messages: Record<string, [string, string]> = {
    ai_busy: [
      "Eine KI-Anfrage läuft bereits. Bitte warte auf ihren Abschluss.",
      "An AI request is already running. Wait for it to finish.",
    ],
    ai_preview_expired: [
      "Diese KI-Vorschau ist abgelaufen oder die Einstellungen wurden geändert. Bitte bereite die Pflanze erneut vor.",
      "This AI preview expired or settings changed. Prepare the plant again.",
    ],
    ai_capacity: [
      "Es sind zu viele offene KI-Vorschauen vorhanden. Es wurde keine Pflanze angelegt. Bitte warte, bis ältere Vorschauen abgelaufen sind, und versuche es später erneut.",
      "Too many AI previews are open. No plant was created. Wait for older previews to expire and try again later.",
    ],
    ai_invalid_neighbors: [
      "Die KI-Nachbarvorschläge waren widersprüchlich oder passten nicht zum Pflanzenkatalog. Es wurde keine Pflanze angelegt. Bitte bereite den Vorschlag erneut vor.",
      "AI neighbor recommendations conflicted or did not match the catalog. No plant was created. Prepare another proposal.",
    ],
    ai_timeout: [
      "Die KI hat nicht rechtzeitig geantwortet. Es wurde keine Pflanze angelegt. Bitte prüfe die KI-Aufgabe in Home Assistant und versuche es später erneut.",
      "The AI did not respond in time. No plant was created. Check the HA AI task and try again later.",
    ],
    ai_provider_error: [
      "Der KI-Anbieter konnte die Anfrage nicht abschließen. Es wurde keine Pflanze angelegt. Bitte prüfe Verfügbarkeit, Guthaben und Limits deiner KI-Aufgabe in Home Assistant.",
      "The AI provider could not complete the request. No plant was created. Check availability, credits and limits of your HA AI task.",
    ],
    ai_species_mismatch: [
      "Der KI-Vorschlag passt nicht zur ausgewählten Pflanzenart. Es wurde keine Pflanze angelegt. Bitte wähle die Art erneut aus und bereite den Vorschlag noch einmal vor.",
      "The AI proposal does not match the selected species. No plant was created. Select the species again and prepare another proposal.",
    ],
    ai_invalid_profile: [
      "Der KI-Steckbrief enthält auch nach der Korrektur unplausible Angaben. Es wurde keine Pflanze angelegt. Bitte bereite den Vorschlag erneut vor oder erfasse die Pflanze manuell.",
      "The AI profile still contains invalid details after correction. No plant was created. Prepare another proposal or enter the plant manually.",
    ],
    ai_invalid_periods: [
      "Die KI hat auch nach der Korrektur ungültige Tätigkeitszeiträume geliefert. Es wurde keine Pflanze angelegt. Bitte versuche eine erneute Vorbereitung mit den tatsächlich benötigten Anbauumgebungen.",
      "The AI returned invalid activity periods even after correction. No plant was created. Prepare again with the growing environments you actually need.",
    ],
    ai_notes_too_long: [
      "Pflanzennotizen und KI-Prüfhinweise sind zusammen zu lang. Bitte kürze die Notizen in der Vorschau und speichere erneut.",
      "Plant notes and AI review notes exceed the storage limit. Shorten the draft notes and save again.",
    ],
  };
  const message =
    error && typeof error === "object" && "message" in error
      ? String(error.message)
      : "";
  if (
    code === "ai_invalid_profile" &&
    message.startsWith("AI profile validation failed: ")
  ) {
    const detail = message.slice("AI profile validation failed: ".length);
    const reason = /botanical.name/i.test(detail)
      ? phrase(
          language,
          "Der botanische Name fehlt oder ist ungültig.",
          "The botanical name is missing or invalid.",
        )
      : /category|categories/i.test(detail)
        ? phrase(
            language,
            "Die Pflanzenkategorie ist ungültig.",
            "The plant category is invalid.",
          )
        : /germination|temperature|days|range|numeric/i.test(detail)
          ? phrase(
              language,
              "Mindestens ein Temperatur-, Keimdauer- oder Kulturdauerwert ist ungültig.",
              "At least one temperature, germination or cultivation duration value is invalid.",
            )
          : /unknown or missing|unsupported plant attributes|incomplete/i.test(
                detail,
              )
            ? phrase(
                language,
                "Ein Pflichtfeld fehlt oder die KI hat ein nicht unterstütztes Feld geliefert.",
                "A required field is missing or the AI returned an unsupported field.",
              )
            : "";
    if (reason) return `${phrase(language, ...messages[code]!)} ${reason}`;
  }
  if (messages[code]) return phrase(language, ...messages[code]);
  if (/Plant details are incomplete/i.test(message))
    return phrase(
      language,
      "Für ein eindeutiges Pflanzenbild fehlen noch Angaben. Bitte ergänze Pflanzenname und einen eindeutigen botanischen Namen (Gattung und Art) und versuche es danach erneut.",
      "More details are needed for an unambiguous plant image. Add a plant name and precise botanical name (genus and species), then try again.",
    );
  if (/Pruning guidance is incomplete/i.test(message))
    return phrase(
      language,
      "Für die Schnittskizze fehlen konkrete Schnittanweisungen. Bitte beschreibe in den Notizen, welche Triebe wo gekürzt oder entfernt werden sollen, und versuche es danach erneut.",
      "Specific pruning instructions are missing. Describe in the notes which shoots to cut or remove and where, then try again.",
    );
  if (/already running|bereits.*(Anfrage|läuft)/i.test(message))
    return phrase(
      language,
      "Eine KI-Anfrage läuft bereits. Bitte warte, bis sie abgeschlossen ist, und versuche es danach erneut.",
      "An AI request is already running. Wait for it to finish, then try again.",
    );
  if (/expired|settings changed/i.test(message))
    return phrase(
      language,
      "Diese Vorschau ist abgelaufen oder die Einstellungen wurden geändert. Bitte bereite die Pflanze erneut vor.",
      "This preview expired or settings changed. Prepare the plant again.",
    );
  if (
    /available AI task|AI task first|image-capable|Einrichtung/i.test(message)
  )
    return phrase(
      language,
      "Bitte prüfe die eingerichtete KI-Aufgabe in den Garden-Planner-Einstellungen und ihre Verfügbarkeit in Home Assistant.",
      "Check the configured AI task in Garden Planner settings and its availability in Home Assistant.",
    );
  if (/image|Bild/i.test(message))
    return phrase(
      language,
      "Das Bild konnte nicht fertiggestellt werden. Die Vorschau bleibt erhalten. Bitte versuche die Bilderzeugung erneut oder verwirf den Bildwunsch ausdrücklich.",
      "The image could not be completed. The preview remains available. Retry image generation or explicitly discard the image request.",
    );
  if (/germination|temperature|numeric|range/i.test(message))
    return phrase(
      language,
      "Der KI-Vorschlag enthält unplausible Temperatur- oder Zahlenbereiche. Bitte prüfe die Angaben oder bereite die Pflanze erneut vor.",
      "The AI suggestion contains implausible temperature or numeric ranges. Review the values or prepare the plant again.",
    );
  // Provider/internal messages may be English or expose implementation details.
  // Never append them verbatim to localized user-facing feedback.
  return phrase(
    language,
    "Die KI-Anfrage konnte nicht abgeschlossen werden. Es wurde keine Pflanze angelegt. Prüfe Einrichtung und Angaben und versuche es erneut.",
    "The AI request could not be completed. No plant was created. Check setup and inputs, then try again.",
  );
}
