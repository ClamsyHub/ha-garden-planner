import { errorText } from "./i18n";
import type { Language } from "./types";

// Machine codes are presentation labels, not model prose to translate by guessing.
const germanLabels: Record<string, string> = {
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
  if (language !== "de") return text;
  return text
    .replace(
      /^(outdoors|greenhouse|cold_frame|indoors):/gm,
      (_, key: string) => `${germanLabels[key]}:`,
    )
    .replace(
      /— (good|bad|neutral) \/ (established|practical|traditional|uncertain):/g,
      (_, relation: string, basis: string) =>
        `— ${germanLabels[relation]} / ${germanLabels[basis]}:`,
    );
}
export function aiFailure(error: unknown, language: Language): string {
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "auth_required"
  )
    return errorText(language, error);
  const message =
    error && typeof error === "object" && "message" in error
      ? String(error.message)
      : "";
  const de = language === "de";
  if (/Plant details are incomplete/i.test(message))
    return de
      ? "Für ein eindeutiges Pflanzenbild fehlen noch Angaben. Bitte ergänze Pflanzenname und einen eindeutigen botanischen Namen (Gattung und Art) und versuche es danach erneut."
      : "More details are needed for an unambiguous plant image. Add a plant name and precise botanical name (genus and species), then try again.";
  if (/Pruning guidance is incomplete/i.test(message))
    return de
      ? "Für die Schnittskizze fehlen konkrete Schnittanweisungen. Bitte beschreibe in den Notizen, welche Triebe wo gekürzt oder entfernt werden sollen, und versuche es danach erneut."
      : "Specific pruning instructions are missing. Describe in the notes which shoots to cut or remove and where, then try again.";
  if (/already running|bereits.*(Anfrage|läuft)/i.test(message))
    return de
      ? "Eine KI-Anfrage läuft bereits. Bitte warte, bis sie abgeschlossen ist, und versuche es danach erneut."
      : "An AI request is already running. Wait for it to finish, then try again.";
  if (/expired|settings changed/i.test(message))
    return de
      ? "Diese Vorschau ist abgelaufen oder die Einstellungen wurden geändert. Bitte bereite die Pflanze erneut vor."
      : "This preview expired or settings changed. Prepare the plant again.";
  if (
    /available AI task|AI task first|image-capable|Einrichtung/i.test(message)
  )
    return de
      ? "Bitte prüfe die eingerichtete KI-Aufgabe in den Garden-Planner-Einstellungen und ihre Verfügbarkeit in Home Assistant."
      : "Check the configured AI task in Garden Planner settings and its availability in Home Assistant.";
  if (/image|Bild/i.test(message))
    return de
      ? "Das Bild konnte nicht fertiggestellt werden. Die Vorschau bleibt erhalten. Bitte versuche die Bilderzeugung erneut oder verwirf den Bildwunsch ausdrücklich."
      : "The image could not be completed. The preview remains available. Retry image generation or explicitly discard the image request.";
  if (/germination|temperature|numeric|range/i.test(message))
    return de
      ? "Der KI-Vorschlag enthält unplausible Temperatur- oder Zahlenbereiche. Bitte prüfe die Angaben oder bereite die Pflanze erneut vor."
      : "The AI suggestion contains implausible temperature or numeric ranges. Review the values or prepare the plant again.";
  // Provider/internal messages may be English or expose implementation details.
  // Never append them verbatim to localized user-facing feedback.
  return de
    ? "Die KI-Anfrage konnte nicht abgeschlossen werden. Es wurde keine Pflanze angelegt. Prüfe Einrichtung und Angaben und versuche es erneut."
    : "The AI request could not be completed. No plant was created. Check setup and inputs, then try again.";
}
