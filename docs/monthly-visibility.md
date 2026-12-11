# Persönliche Anzeige der Monatsmöglichkeiten

In **Übersicht → Das ist diesen Monat möglich** lässt sich jeder einzelne
Tätigkeitszeitraum ausblenden und wieder einblenden. Oben bietet **Anzeige** die
Filter **Alle**, **Nicht ausgeblendet** (Standard) und **Ausgeblendet**, jeweils
mit der Anzahl der Einträge im aktuellen Monat. Sind nur ausgeblendete Einträge
vorhanden, bleibt der Filter erreichbar und zeigt eine leere Trefferliste.

Die Auswahl wird automatisch für den angemeldeten Home-Assistant-Benutzer
gespeichert. Auch Benutzer mit reinem Garden-Planner-Leserecht dürfen ihre eigene
Anzeige anpassen. Andere Benutzer sehen ihre eigene Auswahl. Ausgeblendete
Zeiträume bleiben bis zum erneuten Einblenden ausgeblendet, auch bei der nächsten
jährlichen Wiederholung. Neu hinzugefügte Zeiträume sind zunächst sichtbar.

Dies ändert nur die Monatsübersicht. Kalender, Pflanzen, persönliche
Erinnerungsauswahl und Aufgaben werden nicht verändert. Für das Aussetzen von
Benachrichtigungen weiterhin die Erinnerungsmatrix verwenden.

Technisch: private HA-Benutzerspeicherung unter `garden_planner_monthly_hidden`,
keine Migration des gemeinsamen Datenbankschemas. Die vollständige HA-Sicherung
enthält diese Auswahl; der gemeinsame Garden-Planner-JSON-/CSV-Export enthält sie
wie andere private Benutzereinstellungen nicht. Ungültige oder gelöschte IDs
werden ignoriert. Änderungen sind unter einer Sperre serialisiert; unbekannte
IDs, fremde Benutzerparameter und ungültige boolesche Werte werden abgewiesen.
Die Oberfläche reagiert sofort, zeigt den Speicherstatus und nimmt die Änderung
bei einem Speicherfehler zurück. Der Filter startet nach Neuladen wieder bei
„Nicht ausgeblendet“.

Regressionen prüfen Benutzertrennung, Zugriff mit Leserecht, ungültige Änderungen,
gleichzeitiges Ausblenden, unveränderte gemeinsame Daten und Erinnerungen sowie
Filter, Neuladen, Wiederherstellen und fehlgeschlagene Speicherung in Desktop-
und Mobilbrowsern einschließlich WebKit.

Lokale Validierung: 136 Backend-Tests, 44 Home-Assistant-Tests, 61 Frontend-Unit-Tests und 12 gezielte Browserfälle bestanden. Ruff, Mypy, TypeScript und Repository-Metadatenprüfung bestanden.
