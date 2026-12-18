import { phrase } from "./i18n";
import { resolveLanguage } from "./languages";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";

const tours = {
  overview: [
    "Übersicht",
    "Overview",
    [
      "Die Kennzahlen führen direkt zu deinen Pflanzen, Kulturen und offenen Aufgaben.",
      "Use the summary buttons to open plants, cultivations and pending tasks.",
    ],
    [
      "Der Monatsblick zeigt passende Tätigkeiten. Öffne die Notizen oder hake fällige Arbeiten unter „Nächste Gartenarbeiten“ ab.",
      "The monthly overview shows relevant activities. Expand notes or complete work in Upcoming garden tasks.",
    ],
    [
      "Steht im Monatsblick ein Rückschnitt an, öffne die Pflanze oder den Gartenkalender, um das Zeitfenster und die Details für diese Arbeit nachzulesen.",
      "Plan from the monthly overview. If pruning is listed, open the plant or calendar to check the window and work details.",
    ],
    [
      "Klappe bei einer Gartenarbeit die Notizen auf. Falls du die Arbeit heute nicht schaffst, verschiebe den Termin. Hake sie nach der Ausführung ab.",
      "Expand a task’s notes. If you cannot do it today, reschedule it. Mark it done after finishing.",
    ],
    [
      "Nutze die Anzeige über dem Monatsblick, um ausgeblendete Tätigkeitszeiträume wiederzufinden. Das Ausblenden dient deiner eigenen Übersicht.",
      "Use the display filter above the monthly overview to find hidden periods. Hiding keeps your personal overview tidy.",
    ],
    [
      "Für eine einmalige Arbeit wie Vlies bereitlegen nutze „Aufgabe anlegen“. Für saisonale Arbeiten pflegst du den Zeitraum bei der Pflanze und wählst ihn unter Erinnerungen aus.",
      "Use Add task for one-off work such as preparing fleece. For seasonal work, record a plant activity window and select it under Reminders.",
    ],
  ],
  calendar: [
    "Gartenkalender",
    "Garden calendar",
    [
      "Wechsle zwischen Jahr, Monat und Woche. Filtere nach Kategorie oder Tätigkeit.",
      "Switch between year, month and week. Filter by category or activity.",
    ],
    [
      "Öffne einen Balken oder Eintrag für Zeitraum, Notizen und Pflanzensteckbrief.",
      "Open a bar or entry for dates, notes and the plant profile.",
    ],
    [
      "Nutze die Jahresansicht beim Planen der Saison: Du erkennst, welche Aussaaten gleichzeitig starten und wann Erntefenster aufeinanderfolgen.",
      "Use the annual view to plan the season and spot simultaneous sowings or successive harvest windows.",
    ],
    [
      "Die Monatsansicht hilft bei der Vorbereitung der nächsten Arbeiten. In der Wochenansicht siehst du zusätzlich datierte Aufgaben und erfasste Ereignisse.",
      "Use the month view to prepare upcoming work. The week view also shows dated tasks and recorded events.",
    ],
    [
      "Klicke zum Beispiel auf „Rückschnitt“ in der Farblegende, um nur diese Tätigkeit zu sehen. Ein weiterer Klick hebt den Schnellfilter wieder auf.",
      "Click Pruning in the color legend to show just that activity. Click again to clear the quick filter.",
    ],
    [
      "Ein Zeitraum beschreibt, wann eine Tätigkeit möglich ist. Wenn du tatsächlich ausgesät hast, erfasse eine Kultur, damit das Datum in deiner Historie steht.",
      "A window shows when an activity is possible. Once you sow, record a cultivation so its actual date appears in your history.",
    ],
  ],
  bedplan: [
    "Beetplan",
    "Bed planner",
    [
      "Wähle Standort und Saison. Unter „Beetform & Maße“ legst du den maßstäblichen Umriss fest.",
      "Choose a location and season. Set the scaled outline under Bed shape and dimensions.",
    ],
    [
      "Füge eine Belegung hinzu und platziere sie. Aktiviere den Einzelmodus, um einzelne Pflanzen zu verschieben. Die Legende erklärt Farben und Nachbarschaftslinien.",
      "Add and position a planting. Use individual mode to move single plants. The legend explains colors and neighbor lines.",
    ],
    [
      "Gib die Maße in Zentimetern ein. Beginne mit einer Grundform oder zeichne den Umriss selbst. Aussparungen halten Wege oder Hindernisse frei. Übernimm zuerst die Zeichnung und speichere dann die Beetform.",
      "Enter dimensions in centimeters. Start with a preset or draw a custom outline. Cutouts reserve paths or obstacles. Apply the drawing, then save the bed shape.",
    ],
    [
      "Wähle Pflanze, optional Sorte und Stückzahl. Pflanzen- und Reihenabstände aus dem Steckbrief sind ein Ausgangspunkt. Passe sie an das Beet an.",
      "Choose the plant, optional variety and count. Start from the spacing in the plant profile and adjust it for the bed.",
    ],
    [
      "Vergleiche den Belegungszeitraum mit der Jahresübersicht. Falls passende Tätigkeitsfenster hinterlegt sind, hilft ein Vorschlag von Aussaat oder Auspflanzen bis zum Ernteende.",
      "Compare occupancy dates with the annual chart. When suitable activity windows exist, a suggestion can cover sowing or transplanting through the end of harvest.",
    ],
    [
      "Ziehe die Gruppe an ihren Platz und speichere. Unter der Zeichnung findest du dieselben Nummern mit Pflanze, Sorte und Datum. Über diese Liste lassen sich auch dicht stehende Belegungen gezielt öffnen.",
      "Drag the group into position and save. Use the numbered list below the drawing to open plantings even when they are close together.",
    ],
    [
      "Prüfe, welche Pflanzen gleichzeitig im Beet stehen. Die Nachbarschaftslinien folgen deinen Zuordnungen und dem eingestellten Prüfradius. Die Saisonansicht hilft, beispielsweise nach Spinat noch Buschbohnen einzuplanen.",
      "Check which plants share the bed at the same time. Lines follow your saved relationships and check radius. Use the seasonal view to plan beans after spinach, for example.",
    ],
    [
      "Für die Fruchtfolge pflegst du Pflanzenfamilien im Katalog und hältst tatsächliche frühere Belegungen fest. Die Saisonübersicht zeigt außerdem den geplanten Pflanzenbedarf und vorhandenes Saatgut.",
      "For rotation, record plant families and actual past occupancies. The seasonal overview also shows planned plant demand and available seed.",
    ],
  ],
  plants: [
    "Meine Pflanzen",
    "My plants",
    [
      "Hier pflegst du deinen Pflanzenkatalog. Suche nach Namen oder filtere nach Kategorie.",
      "Manage your plant catalog here. Search by name or filter by category.",
    ],
    [
      "Öffne die Details für Sorten, Tätigkeitszeiträume und Jahresübersicht. Über die Schaltflächen oben legst du Pflanzen an.",
      "Open a profile for varieties, activity periods and the annual overview. Use the buttons above to add plants.",
    ],
    [
      "Nutze einen gemeinsamen Steckbrief für die Pflanzenart, beispielsweise Chili. Benannte Varianten wie Thai Chili legst du als Sorten darunter an.",
      "Keep a shared profile for the species, such as chili. Add named variants such as Thai chili as varieties within it.",
    ],
    [
      "Pflege Standort, Licht, Wasser und Frostverträglichkeit für spätere Entscheidungen. Mit einer Pflanzenfamilie kann der Beetplan frühere Belegungen für die Fruchtfolge einordnen.",
      "Record site, light, water and frost information for later decisions. A plant family enables rotation checks against earlier bed occupancies.",
    ],
    [
      "Erfasse für jede Arbeit ein eigenes Zeitfenster. Notiere beim Auspflanzen, woran du den richtigen Zeitpunkt erkennst. Mehrere Fenster können frühe und späte Sätze abbilden.",
      "Use a separate window for each activity. For transplanting, add notes on when seedlings are ready. Multiple windows can represent early and late crops.",
    ],
    [
      "Ein Foto hilft beim Wiedererkennen. Ein Sortenfoto kann später auf der Kulturkarte erscheinen. Bei Rückschnittzeiträumen kannst du eine Schnittskizze direkt an der Anleitung hinterlegen.",
      "A photo makes plants easier to recognize. Variety photos can appear on cultivation cards. Attach pruning diagrams directly to pruning windows.",
    ],
    [
      "Nutze Duplizieren als Ausgangspunkt für ähnliche Pflanzen. Prüfe danach, welche Angaben zur neuen Pflanze passen. Archiviere Pflanzen, die du derzeit nicht anbauen möchtest.",
      "Duplicate a similar plant as a starting point, then review what applies. Archive plants you are not currently growing.",
    ],
  ],
  cultures: [
    "Aktuelle Kulturen",
    "Current cultivations",
    [
      "Erfasse eine Aussaat mit Pflanze, optionaler Sorte und Datum. Bei Bedarf ordnest du einen Standort zu.",
      "Record a sowing with its plant, optional variety and date. Assign a location if needed.",
    ],
    [
      "Dokumentiere Wachstum und Ernten im Gartentagebuch. Im Gartenmodus sind Foto, Beobachtung und Ernte schnell erreichbar.",
      "Document growth and harvests in the journal. Garden mode offers quick access to photos, observations and harvests.",
    ],
    [
      "Nutze „Geplant“ für Aussaaten, die noch ausstehen, und erfasse ein Ereignis, wenn du tatsächlich säst oder auspflanzt. So kannst du Planung und Fortschritt getrennt verfolgen.",
      "Use Planned for sowings still ahead and record an event when you actually sow or transplant. This keeps plans and progress distinct.",
    ],
    [
      "Trage die Pflanzenanzahl ein, wenn du später den Ertrag pro Pflanze vergleichen möchtest. Ernte in mehreren Runden? Erfasse jede Menge einzeln.",
      "Enter the plant count to compare yield per plant later. If you harvest in several rounds, record each amount separately.",
    ],
    [
      "Die Karte zeigt bevorzugt das neueste Foto aus dem Gartentagebuch. Ohne Tagebuchfoto folgen eigenes Kulturbild, Sortenfoto und Pflanzenbild. Tippe auf das Foto für die Großansicht.",
      "The card prefers the latest journal photo, followed by cultivation, variety and plant photos. Tap the photo for the large view.",
    ],
    [
      "Unter „Ernte & Auswertung“ vergleichst du Mengen nach Pflanze, Sorte, Beet oder Jahr. Stückzahlen und Gewicht bleiben getrennt.",
      "In Harvest & analysis, compare amounts by plant, variety, bed or year. Counts and weights remain separate.",
    ],
  ],
  history: [
    "Aussaat-Historie",
    "Sowing history",
    [
      "Filtere nach Pflanze und Jahr, um frühere Aussaaten und ihre Ergebnisse zu vergleichen.",
      "Filter by plant and year to compare earlier sowings and their outcomes.",
    ],
    [
      "Vergleiche die tatsächlichen Aussaatdaten mit den Ergebnissen. Frühere erfolgreiche Aussaaten geben dir einen Anhaltspunkt für die nächste Saison.",
      "Compare actual sowing dates and outcomes. Earlier successful sowings can guide next season’s planning.",
    ],
    [
      "Öffne eine ältere Kultur, um nachzulesen, welche Sorte und welcher Standort beteiligt waren. Nutze das Tagebuch, um Beobachtungen und Ernten im Zusammenhang zu sehen.",
      "Open an earlier cultivation to see its variety and location. Use the journal to review observations and harvests in context.",
    ],
  ],
  locations: [
    "Beete & Standorte",
    "Beds & locations",
    [
      "Lege Beete, Kübel oder Gewächshäuser an. Ein optionaler Temperatursensor zeigt Messwerte am Standort.",
      "Add beds, containers or greenhouses. An optional temperature sensor displays readings for the location.",
    ],
    [
      "Lege getrennte Standorte für Flächen an, die du unterschiedlich nutzt, etwa Hochbeet und Gewächshaus. So kannst du Kulturen und Erträge später nach Standort vergleichen.",
      "Create separate locations for spaces used differently, such as a raised bed and greenhouse. This lets you compare cultivations and yields by location.",
    ],
    [
      "Wähle bei einem Sensor die passende Messart. Luft-, Boden- und Substrattemperatur beschreiben unterschiedliche Bedingungen. Die Beetform legst du anschließend im Beetplan fest.",
      "Choose the appropriate measurement type. Air, soil and substrate temperatures describe different conditions. Set the shape later in Bed planner.",
    ],
  ],
  reminders: [
    "Erinnerungen",
    "Reminders",
    [
      "Wähle pro Pflanze die Arbeiten aus, die in deiner persönlichen Aufgabenliste erscheinen sollen. Versandziele und Vorlauf werden in den Einstellungen gepflegt.",
      "Choose which activities appear in your personal task list. Configure recipients and lead time in Settings.",
    ],
    [
      "Eine ausgegraute Checkbox bedeutet, dass es dafür bei der Pflanze noch keinen Tätigkeitszeitraum gibt. Ergänze bei Bedarf erst den Zeitraum im Pflanzensteckbrief.",
      "A disabled checkbox means the plant has no corresponding activity window. Add one in the plant profile if needed.",
    ],
    [
      "Aktive Kombinationen werden zu persönlichen Gartenarbeiten. Du kannst sie in der Übersicht verschieben oder als erledigt markieren.",
      "Enabled combinations become personal garden tasks. Reschedule them or mark them done in the overview.",
    ],
    [
      "Für Push oder E-Mail muss ein Versandziel in den Einstellungen aktiviert sein. Bei drei Tagen Vorlauf kann der Termin ab drei Tagen vorher versendet werden, einmal pro Versandziel.",
      "For push or email, enable a destination in Settings. A three-day lead makes the task eligible three days ahead, with one attempt per destination.",
    ],
  ],
  neighbors: [
    "Nachbarn",
    "Neighbors",
    [
      "Pflege gute und ungünstige Beziehungen zwischen deinen Pflanzen. Zuordnungen gelten gegenseitig und werden im Beetplan angezeigt.",
      "Record good and poor companions. Relationships are reciprocal and appear in the bed plan.",
    ],
    [
      "Wähle zwei Pflanzen aus deinem Katalog und trage die Beziehung als gut oder ungünstig ein. Die Matrix zeigt dieselbe Beziehung aus beiden Blickrichtungen.",
      "Select two catalog plants and mark them good or poor companions. The matrix shows the same relationship from both directions.",
    ],
    [
      "Pflanzen außerhalb deines Katalogs kannst du als freie Namen merken. Für räumliche Hinweise braucht der Beetplan eine zugeordnete Katalogpflanze mit Position.",
      "Record plants outside the catalog as free names. For spatial hints, the bed plan needs a catalog plant with a position.",
    ],
  ],
  seeds: [
    "Saatgut & Einkauf",
    "Seeds & shopping",
    [
      "Markiere vorhandenes oder fehlendes Saatgut. Unter Bestände kannst du einzelne Lose mit Menge, Kaufjahr und Lagerort pflegen.",
      "Mark seeds as available or needed. In stock details, track batches with quantity, purchase year and storage location.",
    ],
    [
      "Verwende „Kaufen“ als Einkaufsliste, beispielsweise wenn für die geplanten Kulturen kein Saatgut mehr da ist. „Nicht benötigt“ passt etwa für einen bereits gepflanzten Obstbaum.",
      "Use Buy as a shopping list when a planned crop needs seed. Not needed is useful for an already planted fruit tree.",
    ],
    [
      "Öffne „Bestände“ an der betreffenden Pflanze. Erfasse getrennte Lose, wenn du Saatgut aus verschiedenen Jahren oder an unterschiedlichen Lagerorten hast.",
      "Open stock for the plant. Use separate batches for seeds from different years or storage locations.",
    ],
    [
      "Prüfe ältere oder angebrochene Lose vor einem Neukauf. Der Beetplan kann ausdrücklich als Samen gezählte Bestände mit dem geplanten Bedarf vergleichen.",
      "Check old or opened batches before buying. The bed plan can compare explicitly counted seeds against planned demand.",
    ],
  ],
  settings: [
    "Einstellungen",
    "Settings",
    [
      "Hier stellst du Sprache, Touren und je nach Berechtigung Kategorien, Zugriffe, Versand und Sicherungen ein.",
      "Manage language and tours, plus categories, access, notifications and backups when permitted.",
    ],
    [
      "Als Administrator kannst du festlegen, wer den Garten sehen und wer ihn bearbeiten darf. Persönliche Erinnerungswünsche pflegt jeder berechtigte Nutzer selbst.",
      "Administrators choose who can view and edit. Each authorized user manages their own reminder choices.",
    ],
    [
      "Wähle Push- und E-Mail-Ziele je Benutzer. Aktiviere Erinnerungen ausdrücklich und stelle Vorlauf sowie Uhrzeit ein.",
      "Choose push and email destinations per user. Explicitly enable reminders and set lead time and time of day.",
    ],
    [
      "Ergänze bei Bedarf eine Wetterentität oder KI-Einstellungen. Regionale Angaben helfen der KI, passende Zeiträume vorzuschlagen.",
      "Optionally set up a weather entity or AI. Regional details help the AI suggest relevant windows.",
    ],
    [
      "Exportiere Daten zum Weiterverarbeiten oder erstelle eine Sicherung. Prüfe vor einem Import in der Vorschau, welche Daten übernommen werden.",
      "Export data for further use or create a backup. Review what will be imported in the preview.",
    ],
  ],
  sowing: [
    "Aussaat erfassen",
    "Record sowing",
    [
      "Wähle Pflanze, Datum und Aussaatmethode. Ergänze bei Bedarf Sorte, Standort und Anzahl der Pflanzen.",
      "Choose the plant, date and sowing method. Add variety, location and plant count when relevant.",
    ],
    [
      "Wähle „Geplant“, wenn du den Termin vormerkst. Bei einer tatsächlich durchgeführten Aussaat verwendest du das echte Datum.",
      "Choose Planned to schedule a sowing. For work already done, enter the actual date.",
    ],
    [
      "Mit einem Standort kannst du später Erträge nach Beet vergleichen. Die Pflanzenanzahl ermöglicht die Berechnung des Ertrags pro Pflanze.",
      "Assign a location to compare yields by bed. Plant count enables yield per plant calculations.",
    ],
  ],
  plantCreate: [
    "Pflanze anlegen",
    "Add a plant",
    [
      "Beginne mit dem Namen und einer passenden Kategorie. Ergänze bekannte Eigenschaften und bei Bedarf ein Bild.",
      "Start with a name and a suitable category. Add known growing details and an optional image.",
    ],
    [
      "Nach dem Speichern kannst du in den Pflanzendetails Sorten und Zeiträume für Aussaat, Pflege oder Ernte hinzufügen.",
      "After saving, open the plant profile to add varieties and periods for sowing, care or harvest.",
    ],
    [
      "Pflanz- und Reihenabstand sind Ausgangswerte für die Beetplanung. Trage sie getrennt ein, wenn der Abstand in der Reihe vom Abstand zwischen Reihen abweicht.",
      "Plant and row spacing are defaults for bed planning. Enter them separately when spacing within and between rows differs.",
    ],
    [
      "Trage Keimtemperaturen nur ein, wenn du Werte für das Keimsubstrat hast. Quellen helfen dir später, Angaben und regionale Empfehlungen wiederzufinden.",
      "Enter germination temperatures when you have substrate values. Sources help you revisit details and regional recommendations.",
    ],
    [
      "Die Pflanzenfamilie hilft bei der Fruchtfolge. Markiere Frostempfindlichkeit, wenn du ausgepflanzte Kulturen später mit optionalen Wetterhinweisen abgleichen willst.",
      "Plant family helps with crop rotation. Mark frost sensitivity if you want to check outdoor cultivations against optional weather hints.",
    ],
  ],
  aiPlant: [
    "Pflanze mit KI vorbereiten",
    "Prepare a plant with AI",
    [
      "Gib den Pflanzennamen ein und bestätige den passenden Treffer. Wähle die Anbauumgebungen, für die du Zeiträume brauchst.",
      "Enter the plant name and confirm the right match. Choose the growing environments you want to plan for.",
    ],
    [
      "Prüfe den Vorschlag vor dem Speichern. Bilder kannst du bei Bedarf separat erzeugen. KI-Aufrufe können Kosten verursachen.",
      "Review the suggestion before saving. Generate images separately if needed. AI calls may incur costs.",
    ],
    [
      "Bei mehrdeutigen Namen prüfe auch den botanischen Namen, bevor du einen Treffer auswählst. Damit landen etwa Knollen- und Stangensellerie im richtigen Steckbrief.",
      "For ambiguous names, also check the botanical name before choosing. This helps distinguish celeriac from stalk celery.",
    ],
    [
      "Wähle mehrere Umgebungen, wenn du beispielsweise im Gewächshaus und im Freiland anbaust. Die Vorbereitung läuft in einzelnen Schritten für Steckbrief, Zeiträume und Nachbarn.",
      "Choose several environments if you grow in both a greenhouse and outdoors. Preparation has separate steps for profile, windows and neighbors.",
    ],
    [
      "Vergleiche Zeitfenster mit deinen lokalen Bedingungen und lies die Begründungen für Nachbarn. Überarbeite Vorschläge, die für deinen Garten nicht passen.",
      "Compare windows against local conditions and read the reasons for companion suggestions. Edit suggestions that do not fit your garden.",
    ],
    [
      "Pflanzenbilder und Rückschnittskizzen haben getrennte Schaltflächen. Prüfe die Vorschau und speichere erst danach den gewählten Entwurf.",
      "Plant images and pruning diagrams have separate controls. Review the preview before saving your chosen draft.",
    ],
  ],
  growing_windows: [
    "Tätigkeitszeitraum",
    "Activity period",
    [
      "Wähle Tätigkeit und Umgebung und gib Anfang und Ende an. Notizen erklären die Arbeit im Kalender und in der Erinnerung.",
      "Choose the activity and environment, then enter the start and end dates. Notes explain the work in the calendar and reminder.",
    ],
    [
      "Für ein Winterfenster darf das Ende im folgenden Kalenderjahr liegen. Hinterlege getrennte Zeiträume, wenn sich frühe und späte Kulturen in ihrer Pflege unterscheiden.",
      "A winter window can end in the following calendar year. Use separate windows if early and late crops need different care.",
    ],
    [
      "Beschreibe in den Notizen, was zu tun ist und worauf du achtest. Bei Rückschnitt kannst du zusätzlich Bilder als Schnittanleitung hinterlegen.",
      "In notes, explain what to do and what to look for. For pruning, add images as cutting guides.",
    ],
  ],
  varieties: [
    "Sorte",
    "Variety",
    [
      "Ergänze zur Pflanze einen Sortennamen und bei Bedarf ein eigenes Bild.",
      "Add a variety name and optional image to the plant.",
    ],
    [
      "Verwende Sorten, wenn du mehrere Varianten derselben Pflanze auseinanderhalten möchtest. Wähle die Sorte später bei Aussaat, Saatgut oder Beetbelegung aus.",
      "Use varieties to distinguish variants of the same plant. Select the variety later in sowings, stock or bed plantings.",
    ],
  ],
  cultivation_journal: [
    "Gartentagebuch",
    "Garden journal",
    [
      "Wähle Datum und Eintragsart. Halte Beobachtungen mit Notizen und Foto fest oder erfasse eine einzelne Erntemenge.",
      "Choose a date and entry type. Record an observation with notes and a photo, or enter an individual harvest amount.",
    ],
    [
      "Datierte Fotos machen Fortschritte vergleichbar. Die Kulturkarte zeigt bevorzugt das jüngste Tagebuchfoto.",
      "Dated photos make progress easy to compare. The cultivation card prefers the latest journal photo.",
    ],
    [
      "Wenn du wiederholt erntest, erfasse jede Ernte einzeln. Die Auswertung fasst die Mengen zusammen und hält Stückzahlen und Gewichte getrennt.",
      "If you harvest repeatedly, record each harvest separately. Analysis totals the amounts and keeps counts and weights separate.",
    ],
  ],
  cultivation_events: [
    "Kulturereignis",
    "Cultivation event",
    [
      "Halte fest, wann die Kultur gekeimt, ausgepflanzt oder abgeschlossen wurde. Ein Foto ist optional.",
      "Record when the cultivation germinated, was transplanted or finished. A photo is optional.",
    ],
    [
      "Nutze Ereignisse für einen konkreten Entwicklungsschritt deiner Kultur. Für laufende Beobachtungen wie Blattveränderungen eignet sich das Gartentagebuch.",
      "Use events for a concrete cultivation milestone. Use the garden journal for ongoing observations such as leaf changes.",
    ],
  ],
  tasks: [
    "Gartenaufgabe",
    "Garden task",
    [
      "Lege einen Fälligkeitstag fest. Ergänze Notizen und bei Bedarf eine Wiederholung.",
      "Set a due date. Add notes and an optional repeat interval.",
    ],
    [
      "Eine Aufgabe eignet sich auch für Arbeiten ohne Pflanzbezug, etwa Werkzeug reinigen. Hinterlege im Text, was zu tun ist.",
      "Tasks also work for jobs unrelated to a plant, such as cleaning tools. Describe what needs doing.",
    ],
    [
      "Für regelmäßig wiederkehrende Arbeiten kannst du ein Intervall angeben. Einzelne offene Aufgaben lassen sich später in der Übersicht verschieben.",
      "For recurring work, set an interval. Reschedule individual open tasks later in the overview.",
    ],
  ],
  seed_lots: [
    "Saatgutlos",
    "Seed batch",
    [
      "Pflege Menge und Einheit des Loses. Kaufjahr, Keimfähigkeit und Lagerort helfen bei der Bestandsplanung.",
      "Record amount and unit. Purchase year, germination rate and storage location help manage stock.",
    ],
    [
      "Nutze getrennte Lose für verschiedene Kaufjahre. So kannst du gezielt ältere Bestände verwenden und nach einem Keimtest die Keimfähigkeit festhalten.",
      "Use separate batches for different purchase years. This helps use older stock first and record germination after a test.",
    ],
    [
      "Wenn du den Bestand mit dem Beetplan vergleichen möchtest, erfasse die Menge in Samen. Gramm und Packungen eignen sich zum Dokumentieren, liefern aber keine direkte Stückzahl.",
      "If comparing stock with the bed plan, record amounts in seeds. Grams and packets document stock but do not give a direct seed count.",
    ],
  ],
} as const;

const storageKey = "garden-planner.tours.v1";
const changed = "garden-planner-tours-changed";
type Status = "done" | "hidden";
let volatile: Record<string, Status> = {};
function read(): Record<string, Status> {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    return Object.fromEntries(
      Object.entries(value ?? {}).filter(
        ([key, status]) =>
          Object.hasOwn(tours, key) &&
          (status === "done" || status === "hidden"),
      ),
    ) as Record<string, Status>;
  } catch {
    return volatile;
  }
}
function write(value: Record<string, Status>) {
  volatile = value;
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
  } catch {
    /* Session fallback. */
  }
  window.dispatchEvent(new Event(changed));
}

class GardenTour extends LitElement {
  static properties = {
    topic: { type: String },
    language: { type: String },
    management: { type: Boolean },
    step: { state: true },
    paused: { state: true },
    confirming: { state: true },
  };
  declare topic: string;
  declare language: string;
  declare management: boolean;
  private step = 0;
  private paused = false;
  private confirming = false;
  private refresh = () => {
    this.step = 0;
    this.paused = false;
    this.confirming = false;
    this.requestUpdate();
  };
  protected willUpdate(changed: PropertyValues) {
    if (changed.has("topic")) {
      this.step = 0;
      this.paused = false;
      this.confirming = false;
    }
  }
  connectedCallback() {
    super.connectedCallback();
    window.addEventListener(changed, this.refresh);
  }
  disconnectedCallback() {
    window.removeEventListener(changed, this.refresh);
    super.disconnectedCallback();
  }
  private tr(de: string, en: string) {
    return phrase(resolveLanguage(this.language), de, en);
  }
  private finish(status: Status) {
    write({ ...read(), [this.topic]: status });
  }
  protected render() {
    const status = read();
    if (this.management)
      return html`<section class="guide">
        <strong>${this.tr("Einführungstouren", "Guided tours")}</strong>
        <p>
          ${this.tr("Die Auswahl gilt in diesem Browser.", "Preferences apply in this browser.")}
        </p>
        <button
          type="button"
          @click=${() => write({})}
          ?disabled=${!Object.keys(status).length}
        >
          ${this.tr("Alle Touren erneut aktivieren", "Re-enable all tours")}
        </button>
        <details>
          <summary>
            ${this.tr("Einzelne Touren verwalten", "Manage individual tours")}
          </summary>
          <ul>
            ${Object.entries(tours).map(
              ([key, tour]) =>
                html`<li>
                  <span>${this.tr(tour[0], tour[1])}</span>
                  <button
                    type="button"
                    ?disabled=${!status[key]}
                    @click=${() => {
                      const next = read();
                      delete next[key];
                      write(next);
                    }}
                  >
                    ${status[key] ? this.tr("Erneut aktivieren", "Re-enable") : this.tr("Aktiv", "Enabled")}
                  </button>
                </li>`,
            )}
          </ul>
        </details>
      </section>`;
    if (!Object.hasOwn(tours, this.topic) || status[this.topic] || this.paused)
      return nothing;
    const [de, en, ...steps] = tours[this.topic as keyof typeof tours];
    const current = steps[this.step] ?? steps[0];
    return html`<section
      class="guide"
      aria-label=${this.tr("Einführungstour", "Guided tour")}
    >
      <strong
        >${this.tr("Einführung", "Introduction")} · ${this.tr(de, en)}</strong
      >
      ${
        this.confirming
          ? html` <p role="status">
                ${this.tr("Diese Tour bei künftigen Besuchen ausblenden?", "Hide this tour on future visits?")}
              </p>
              <div class="actions">
                <button type="button" @click=${() => this.finish("hidden")}>
                  ${this.tr("Tour ausblenden", "Hide tour")}
                </button>
                <button
                  type="button"
                  @click=${() => {
                    this.paused = true;
                    this.confirming = false;
                  }}
                >
                  ${this.tr("Nur jetzt schließen", "Close for now")}
                </button>
                <button
                  type="button"
                  @click=${() => {
                    this.confirming = false;
                  }}
                >
                  ${this.tr("Fortsetzen", "Continue")}
                </button>
              </div>`
          : html` <p aria-live="polite">${this.tr(current[0], current[1])}</p>
              <div class="actions">
                ${steps.length > 1 ? html`<small>${this.step + 1} / ${steps.length}</small>` : nothing}
                ${this.step > 0 ? html`<button type="button" @click=${() => this.step--}>${this.tr("Zurück", "Back")}</button>` : nothing}
                <button
                  type="button"
                  class="primary"
                  @click=${() => {
                    if (this.step + 1 < steps.length) this.step++;
                    else this.finish("done");
                  }}
                >
                  ${this.step + 1 < steps.length ? this.tr("Weiter", "Next") : this.tr("Tour abschließen", "Finish tour")}
                </button>
                <button
                  type="button"
                  @click=${() => {
                    this.confirming = true;
                  }}
                >
                  ${this.tr("Tour abbrechen", "Exit tour")}
                </button>
              </div>`
      }
    </section>`;
  }
  static styles = css`
    :host {
      display: block;
    }
    .guide {
      margin: 0 0 16px;
      padding: 14px 16px;
      border: 1px solid var(--divider-color, #cedbd2);
      border-inline-start: 4px solid var(--gp-accent, #326c49);
      border-radius: 12px;
      background: var(--card-background-color, #fff);
      color: var(--primary-text-color, #203428);
    }
    p {
      margin: 8px 0 12px;
      line-height: 1.55;
    }
    .actions,
    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    li {
      justify-content: space-between;
      margin-block: 6px;
    }
    ul {
      padding: 0;
    }
    details {
      margin-top: 10px;
    }
    summary {
      cursor: pointer;
    }
    button {
      font: inherit;
      color: inherit;
      background: transparent;
      border: 1px solid var(--divider-color, #cedbd2);
      border-radius: 8px;
      padding: 7px 10px;
      min-height: 36px;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.6;
      cursor: default;
    }
    .primary {
      color: white;
      background: #326c49;
    }
  `;
}
if (!customElements.get("garden-tour"))
  customElements.define("garden-tour", GardenTour);
