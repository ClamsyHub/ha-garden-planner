# KI-gestützte Pflanzenanlage / AI-assisted plant creation

Verfügbar ab v0.1.18; optional. Available since v0.1.18; optional.

## Deutsch

1. In Home Assistant unter Einstellungen → Geräte & Dienste einen Anbieter mit AI Task einrichten, etwa OpenAI, Google Gemini oder Anthropic. Bei OpenAI brauchst du einen API-Schlüssel und ein API-Projekt mit verfügbarem Guthaben oder aktiver Abrechnung. ChatGPT Free allein gewährt keinen API-Zugang. Berechtigte Pro-Konten können API-Guthaben separat mit einer API-Organisation verknüpfen.
2. In dieser Integration eine AI Task für strukturierte Daten einrichten. Ein Conversation Agent allein genügt nicht. Optional eine bildfähige AI Task hinzufügen. Andere Anbieter mit kompatiblen HA-AI-Tasks können ebenfalls verwendet werden; der tatsächlich verfügbare Funktionsumfang hängt von Modell und HA-Version ab.
3. Garden Planner → Einstellungen → KI-Pflanzenanlage & Gartenregion: Text- und optional Bildaufgabe auswählen. Land, Ort und optional Postleitzahl/Region eintragen und die Home-Assistant-Einstellungen speichern. Die Anbaubedingungen werden pro Pflanze im KI-Dialog als Mehrfachauswahl gewählt (Freiland, Gewächshaus, Frühbeet, Vorziehen). Das Hilfesymbol erklärt diese Schritte auch direkt in der Oberfläche.
4. Meine Pflanzen → Pflanze mit KI vorbereiten: Namen eingeben. Immer die gewünschte Art anklicken, auch bei nur einem Treffer; unbekannte Namen erzeugen einen Hinweis statt einer Anlage. Erst nach der Auswahl beginnt die Vorbereitung.
5. Pflanzenprofil, Tätigkeitszeiträume und gute/schlechte Nachbarn prüfen. Pflanzenfotos und Rückschnittbilder sind optional und werden nur durch die getrennten Bild-Buttons angefordert. Über „Vorschlag vor dem Speichern korrigieren“ können Werte und Nachbarn direkt berichtigt werden. Erst „Geprüften Vorschlag als Pflanze anlegen“ speichert. Ungeprüfte KI-Quellenlinks werden verworfen und die Herkunft als KI-Vorschlag markiert.

Land und Ort sind erforderlich. Länder werden lokal angeboten; Postleitzahl und Regionsbezeichnung passen sich an ausgewählte Länder an. Es gibt keine automatische Adresssuche oder Prüfung, ob eine PLZ zum Ort gehört. Straßenadressen werden nicht benötigt. Regionale Termine sind Vorschläge, keine Wettervorhersage.

Nur Benutzer mit Bearbeitungsrecht dürfen KI-Aufrufe auslösen. Die gemeinsame Konfiguration verwaltet ein Administrator. An den ausgewählten Anbieter werden Pflanzenname/Art, Gartenregion, Anbaubedingungen und bis zu 500 bestehende Pflanzenbezeichnungen übertragen; keine Benutzer-, Sensor- oder Zugangsdaten. API-Anfragen und Bilder können Kosten verursachen. Die manuelle Anlage bleibt ohne Cloud nutzbar.

Vorschläge liegen für 30 Minuten benutzergebunden im Arbeitsspeicher. Ein Neustart verwirft sie. Das Speichern erfolgt gemeinsam mit Tätigkeitszeiträumen und gegenseitigen Nachbarverknüpfungen in einer Datenbanktransaktion. Bereits vorhandene botanische Arten werden nicht nochmals angelegt. Nicht eindeutig passende Nachbarn bleiben als freie Namen erhalten. Die KI ist kein Fachgutachten: Quellen, Verträglichkeit und insbesondere Schnittpositionen prüfen. Unbekannte oder nicht passende Werte sollen leer bleiben.

Generierte Bilder werden nach der Vorschau als begrenzte PNGs lokal in Garden Planner gespeichert. Home Assistant legt außerdem die ursprüngliche Generierung im Medienverzeichnis ab; diese Dateien unterliegen der eigenen HA-Aufbewahrung. Die Bildquelle wird als KI-generiert vermerkt. Nach einem Bildfehler bleibt das Textprofil nutzbar.

## English

Configure an AI Task for structured data in Home Assistant (for example through OpenAI, Google Gemini, or Anthropic), plus an optional image-capable AI Task. Select them and save the garden country, locality, optional postal code/region in Garden Planner settings. Select one or more growing environments per plant in the AI dialog. The inline help explains setup and API costs.

Use My plants → Prepare plant with AI. Every result requires selecting a species, even a unique match; unknown names are not created. Review the plant, periods and neighbors, optionally request a plant image or pruning images using separate buttons with a configured image task, then explicitly confirm creation. Profiles are private, in-memory drafts that expire after 30 minutes. Creation and reciprocal catalog-neighbor links are transactional; matching botanical species are not duplicated. Additional neighbors are retained as names.

Only garden editors may invoke AI tasks. Plant names, regional settings and up to 500 existing plant names are sent to the configured provider, without credentials, users or sensor values. OpenAI requires an API key and a project with available credits or active billing. ChatGPT Free alone does not provide API access. Eligible Pro accounts can link API credits separately. Manual workflows continue working without AI. Country-dependent fields do not provide address lookup or postal-code validation. Review horticultural claims, citations and pruning diagrams. Saved images are local bounded PNGs; original generated media also remain in Home Assistant until managed there.

Official references:
- https://www.home-assistant.io/integrations/openai_conversation/
- https://www.home-assistant.io/integrations/google_generative_ai_conversation/
- https://www.home-assistant.io/integrations/anthropic/
- https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform
- https://www.home-assistant.io/integrations/ai_task/
- https://www.home-assistant.io/actions/ai_task.generate_data/
- https://www.home-assistant.io/actions/ai_task.generate_image/

Während der Bilderzeugung, des Downloads und der Vorschau-Aufbereitung ist Speichern gesperrt. Nach einem Bildfehler muss das Bild erneut erzeugt oder der Bildwunsch ausdrücklich verworfen werden. HA-Bilder unter `/ai_task/` werden unterstützt.


## Detaillierte Planung / Detailed planning

Die Vorbereitung nutzt getrennte KI-Abfragen für das Pflanzenprofil, jede ausgewählte
Anbauumgebung und die Nachbarbewertung. Bei vier Umgebungen sind das sechs Abfragen
nach der Pflanzenbestimmung. Dadurch erhält jeder Bereich ein eigenes Ausgabebudget;
API-Kosten und Wartezeit steigen gegenüber einer einzigen knappen Abfrage.

Jede Kalenderabfrage bewertet alle neun Tätigkeitsarten. Eigenständige saisonale Fenster
bleiben getrennt; künstliche Monatskopien werden vermieden. Pflegehinweise unterscheiden
Anzucht, erstes Standjahr und etablierte mehrjährige Pflanzen. Die Reihenfolge folgt der
Tätigkeitsfolge und anschließend dem Beginn des Zeitfensters.

Nachbarn erhalten eine Begründung und eine Einordnung der Grundlage. Nur klar begründete
praktische oder als etabliert eingeordnete Beziehungen gelangen automatisch in die
Nachbarlisten. Traditionelle oder unsichere Aussagen bleiben als Hinweise in der Vorschau
und nach Bestätigung in den Pflanzennotizen erhalten. Diese Einordnung stammt ebenfalls
von der KI und ersetzt keine unabhängige Quellenprüfung. Es findet keine automatische
Webrecherche statt, und die Anzahl der Nachbarn ist kein Qualitätskriterium.

Separate AI requests prepare the plant profile, a calendar for each selected environment,
and reasoned neighbor assessments. Four environments use six calls after identification.
This increases response detail, waiting time and API usage. Each calendar reviews all nine
activities and preserves meaningful distinct seasonal windows. Unsupported or traditional
neighbor claims are retained as notes instead of automatic categorical relationships.
Provider knowledge and evidence labels still require human review; no automatic web
research or independent citation verification is performed.

Widersprüchliche numerische Stammdaten werden einmal gezielt zur Korrektur an die KI gegeben. Ein weiterhin ungültiges Ergebnis wird verworfen. Diese zusätzliche Abfrage kann weitere API-Kosten verursachen; Bei einer ausdrücklichen Ablehnung wegen eines zu komplexen Profilschemas wird das Profil in zwei kleineren Abfragen vorbereitet. Kontingent-, Zugangs- und Verbindungsfehler lösen keine Wiederholung aus.

If the provider explicitly rejects the profile schema as too complex, Garden Planner requests the descriptive and numeric fields separately. Quota, authentication, and connection failures do not trigger this fallback.

### Kalender und Bilder

KI-Aussaatfenster derselben Tätigkeit und Anbauumgebung werden bei mehr als
einem gemeinsamen Tag zusammengeführt; Hinweise bleiben erhalten. Getrennte
Saisons, ein gemeinsamer Grenztag und unterschiedliche Umgebungen bleiben getrennt.
Dies betrifft nur neue KI-Vorschläge, nicht bestehende manuelle Zeiträume.
Pflanzenbilder werden als fotorealistische KI-Bilder mit natürlichem Holzuntergrund
angefordert; Schnittskizzen bleiben schematische Anleitungen.

### Auswahl, Rückschnitt und Korrekturen

Auch ein einzelner Treffer muss angeklickt werden. Erst danach starten die
Profil- und Kalenderanfragen. Bei eingerichteter Bild-AI-Task können anschließend über „Rückschnittbild/-er
erzeugen (API-Kosten)“ die noch fehlenden Skizzen zu den Rückschnitt-Tätigkeiten
erstellt und zugeordnet werden. Ohne diesen Klick findet keine Bilderzeugung statt.
Dies verursacht zusätzliche Bild-API-Kosten. Bei einem Fehler bleibt Speichern
gesperrt, bis das Bild erneut erzeugt oder ausdrücklich verworfen wurde.
Die Skizzen verwenden cremefarbenen Hintergrund, braune/grüne Triebe und rote
Schnittmarkierungen; Schnittpositionen müssen fachlich geprüft werden.
Die Vorschau ordnet Felder thematisch, übersetzt Kategorien und bietet Stifte
zur direkten Bearbeitung jedes veränderbaren Eintrags.

Identische Suchanfragen bleiben 30 Minuten im Speicher stabil (maximal 64
Einträge); Auswahl-Tokens bleiben benutzergebunden. Für den Oberbegriff Sellerie
werden Knollen-, Stangen- und Schnitt-/Blattsellerie fest angeboten. Ein
zusätzlicher unbestimmter Oberbegriff würde dieselben Kulturformen verdoppeln.
Referenzen: [RHS Knollensellerie](https://www.rhs.org.uk/plants/106053/apium-graveolens-var-rapaceum/details),
[RHS Blattsellerie](https://www.rhs.org.uk/plants/153661/apium-graveolens-secalinum-group/details),
[RHS Stangensellerie](https://www.rhs.org.uk/vegetables/celery/grow-your-own).

### Verständliche Rückmeldungen

Bei deutscher Oberflächensprache werden bekannte KI-Fehler übersetzt; unbekannte
Providertexte werden nicht ungeprüft an die Meldung angehängt. Während
angeforderter Rückschnittbilder steht ein Wartehinweis direkt beim gesperrten
Pflanzenbild-Button. Prüfhinweise und Nachbar-Begründungen sind als erklärter,
standardmäßig zugeklappter Abschnitt zugänglich. Interne Umgebungs- und
Bewertungscodes werden für die deutsche Anzeige und neue Notizen übersetzt.

Pflanzenfotos werden bis 2048 Pixel / 2 MiB gespeichert, Rückschnittskizzen
bis 2048 Pixel / 768 KiB. Bereits verkleinerte Bilder werden nicht
hochgerechnet; für mehr Details ist ein erneuter Upload des Originals oder
eine neue Bildgenerierung nötig. Originaldateien werden nicht aufbewahrt.

### Bilder in normalen Bearbeitungsformularen

Auch außerhalb der KI-Pflanzenanlage bietet das Pflanzenformular „Pflanzenbild
mit KI erzeugen“. Pflanzenname und botanischer Name (Gattung und Art) müssen
vorliegen. Beschreibung und Kategorie werden als Kontext verwendet; vorhandene
Bilder werden nicht an die KI übertragen.

Bei manuell angelegten oder bearbeiteten Rückschnitt-Zeiträumen ergänzt
„Rückschnittskizze mit KI ergänzen“ eine Skizze zur ausgewählten Pflanze.
Konkrete Schnittanweisungen müssen in den Notizen stehen. Fehlende Angaben
werden vor dem kostenpflichtigen Aufruf gemeldet. Maximal drei Skizzen sind
möglich; zum Ersetzen zuerst die betreffende Vorschau entfernen.

Beide Funktionen benötigen eine konfigurierte bildfähige AI Task und
Bearbeitungsrechte. Erzeugte Bilder erscheinen zunächst nur im Formular.
Erst „Speichern“ übernimmt sie; Abbrechen lässt den Datensatz unverändert.
Während der Generierung sind Speichern und die fachlichen Eingaben gesperrt.
KI-Herkunft wird im Quellenfeld ergänzt; bestehende Quellen bleiben erhalten.

### Bilder vergrößern

Pflanzenfotos und Rückschnittskizzen lassen sich per Klick oder Antippen
bildschirmfüllend anzeigen, auch in Bearbeitungsformularen und KI-Vorschauen.
Ein erneuter Klick auf das Bild, die Schließen-Schaltfläche oder Escape
führt zurück zur vorherigen Ansicht und Scrollposition. Bilder werden dabei
nicht verändert.

Hochauflösende Rückschnittskizzen bleiben verlustfreie PNGs. Größere KI-Bildpakete
werden beim Bestätigen über den authentifizierten, größenbegrenzten HTTP-Weg
gespeichert. Bildprüfung und Bearbeitungsrechte bleiben erforderlich.
Größere Bilder vergrößern Datenbank und Sicherungen; die Gesamtgrenze für
JSON-/CSV-Importe bleibt 20 MiB. Vorhandene kleine Bilder werden nicht künstlich
hochgerechnet. Kultur-/Tagebuchfotos behalten ihre bisherigen Vorschaugrenzen.

Bei Anmeldefehlern werden weitere Garden-Planner-Anfragen gestoppt. Vor erneutem Anmelden bzw. Neuladen ungespeicherte Eingaben sichern. [Analyse und Schutz des HTTP-Transports](authentication-transport.md).
