# Garden Planner

**Vom ersten Saatkorn bis zur letzten Ernte. Plane deinen Garten direkt in Home Assistant.**

Auf einen Blick siehst du, was du diesen Monat aussäen, pflegen oder ernten kannst und welche Arbeiten als Nächstes anstehen. Ob Kübel auf dem Balkon, Hochbeet oder mehrere Gartenbeete: Garden Planner verbindet deine Pflanzen, Termine und Erfahrungen aus vergangenen Saisons.

[![Garden Planner in HACS öffnen](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=ClamsyHub&repository=ha-garden-planner&category=integration)

![Übersicht mit Monatsblick und anstehenden Gartenarbeiten](docs/screenshots/marketplace-overview.png)

## Was du im Garten planen kannst

**Gartenkalender.** Jahres-, Monats- und Wochenansichten zeigen deine Aussaat-, Pflanz-, Pflege-, Dünge-, Rückschnitt- und Erntefenster. Filtere nach Kategorie oder Tätigkeit. Öffne einen Zeitraum für die Notizen und den zugehörigen Pflanzensteckbrief.

![Jahreskalender mit farbigen Tätigkeitszeiträumen](docs/screenshots/marketplace-calendar.png)

**Beetplan.** Zeichne Beete im Maßstab, auch mit freien Umrissen und Aussparungen. Lege fest, wann Pflanzen das Beet belegen, und verschiebe ganze Gruppen oder einzelne Pflanzen. Der Plan zeigt Abstände und gespeicherte Nachbarschaften. Die Saisonplanung macht Vor- und Nachkulturen sichtbar und hilft bei der Fruchtfolge.

![Beetplan mit Pflanzenpositionen und Nachbarschaftslinien](docs/screenshots/marketplace-bed.png)

**Dein Pflanzenkatalog.** Lege Pflanzen und Sorten mit eigenen Bildern, Kategorien, Keimbedingungen und Pflegehinweisen an. Im Steckbrief siehst du die Tätigkeiten des Jahres. Wenn du bereits einen KI-Dienst in Home Assistant eingerichtet hast, kannst du optional Vorschläge für neue Pflanzen und regionale Zeiträume erstellen und vor dem Speichern prüfen.

![Kompakter Pflanzensteckbrief auf dem Smartphone](docs/screenshots/plant-summary-mobile.png)

## Was du im Garten festhalten kannst

**Aktuelle Kulturen und Gartentagebuch.** Halte Aussaat, Wachstum, Beobachtungen und Fotos pro Kultur fest. Der Gartenmodus bringt Fotoaufnahme, Notizen und Ernteerfassung näher an den Beetalltag. In der Aussaat-Historie findest du frühere Kulturen und ihre Ergebnisse wieder.

![Karten der aktuellen Kulturen](docs/screenshots/marketplace-cultures.png)

![Gartentagebuch mit Fotos und Beobachtungen](docs/screenshots/marketplace-journal.png)

**Ernten vergleichen.** Erfasse auch mehrere Einzel-Ernten in Gramm, Kilogramm oder Stück. Vergleiche die Summen nach Pflanze, Sorte, Beet oder Jahr. Bei gepflegter Pflanzenanzahl kannst du den Ertrag pro Pflanze sehen.

![Ernteauswertung mit Summen und Ertrag pro Pflanze](docs/screenshots/marketplace-harvest.png)

**Saatgut und Nachbarschaften.** Führe eine Einkaufsliste und pflege Saatgutlose mit Menge, Kaufjahr, Keimfähigkeit und Lagerort. In der Nachbarschaftsmatrix hältst du fest, welche Pflanzen gut zusammenpassen. Diese Zuordnungen erscheinen im Beetplan.

![Saatgutbestände und Einkaufsliste](docs/screenshots/marketplace-seeds.png)

![Matrix für gute und ungünstige Pflanznachbarn](docs/screenshots/marketplace-neighbors.png)

**Aufgaben und Erinnerungen.** Wähle pro Pflanze, welche Tätigkeiten auf deiner persönlichen Aufgabenliste erscheinen. Hake Arbeiten ab oder verschiebe sie. Optional erinnert dich Home Assistant per Push oder E-Mail. Vorlauf und Uhrzeit lassen sich einstellen. Du kannst Beeten zusätzlich Temperatursensoren zuordnen und Wetterhinweise für frostempfindliche Kulturen nutzen.

![Persönliche Auswahl der Erinnerungen nach Pflanze und Tätigkeit](docs/screenshots/marketplace-reminders.png)

## Schritt für Schritt einsteigen

Beim ersten Öffnen zeigt dir eine kurze Tour die Übersicht. Weitere Touren erscheinen beim Wechsel in einen Bereich und in wichtigen Formularen wie **Pflanze anlegen** und **Pflanze mit KI vorbereiten**. Du kannst jede Tour jederzeit beenden oder ausblenden. Unter **Einstellungen → Einführungstouren** kannst du einzelne oder alle Touren erneut aktivieren.

## Installation

1. Suche in **Home Assistant Marketplace** oder **HACS** nach **Garden Planner** und installiere die Integration.
2. Starte Home Assistant neu. Öffne **Einstellungen → Geräte & Dienste → Integration hinzufügen** und wähle **Garden Planner**.
3. Öffne **Garden Planner** in der Seitenleiste. Beginne mit einer Pflanze und einem passenden Tätigkeitszeitraum.

Voraussetzung ist **Home Assistant ab 2026.7.0**. Deine Gartendaten bleiben in deiner Home-Assistant-Installation und lassen sich als JSON oder CSV exportieren. Die Oberfläche unterstützt Smartphone, Tablet und Desktop sowie Hell- und Dunkelmodus. Die Screenshots zeigen Beispieldaten.

[Deutsche Anleitung](docs/de/README.md) · [English guide](docs/en/README.md) · [Änderungen](CHANGELOG.md) · [Mitwirken](CONTRIBUTING.md) · [MIT-Lizenz](LICENSE)
