# Lokale Optimierung: größere Pflanzenkataloge und KI-Vorschläge

## Diagnose

Eine ausschließlich lesend kopierte, auf Konsistenz geprüfte Momentaufnahme der
Live-Datenbank enthielt 69 Pflanzen und 735 Tätigkeitszeiträume. Die Pflanzenzeilen
umfassten rund 155 MB, die Zeiträume rund 35 MB. Pflanzenlisten übertrugen bisher
auch die vollständigen Pflanzenfotos. Nachbarn und Erinnerungen brauchen diese
Fotos nicht. Interne Erinnerungs- und KI-Katalogabfragen lasen sie ebenfalls mit.

Der neue Datenbank-Metadatensnapshot dieser Kopie war **869.457 Bytes** groß.
Persönliche Aufgaben kommen beim Service benutzerabhängig hinzu.
Die lokale Datenbankmessung benötigte beim ersten Lesen rund **373 ms**, beim
wiederholten Lesen rund **9 ms**. Dies sind Messungen auf dem Mac an der Datenkopie,
keine zugesicherten Live-/Netzwerkladezeiten. Sichtbare Fotos werden zusätzlich
und bedarfsgesteuert abgerufen.

## Datenzugriff und Bilder

- `snapshot` lädt alle elf Metadatentabellen in einem authentifizierten Aufruf.
  Private Aufgaben ergänzt der Service anschließend ausschließlich für den
  authentifizierten Benutzer. Die vorhandenen Rollenprüfungen gelten weiterhin.
- `list` liefert standardmäßig keine eingebetteten Bilddaten mehr. `get` bzw.
  `list` mit `include_images: true` liefern sie ausdrücklich. Export und Sicherung
  behalten die vollständigen Originalbilder und die bestehenden Importgrenzen.
- Pflanzen- und Sortenfotos werden wie die bisherigen Tagebuchbilder erst bei
  Sichtbarkeit geladen. Vor dem Bearbeiten wird der vollständige Datensatz
  geholt; unveränderte Fotos gehen beim Speichern nicht verloren. Die gespeicherte
  Bildqualität wird nicht reduziert. Die Vergrößerung nutzt weiterhin das Original.
- Ein begrenzter Frontend-Cache teilt gleichzeitige Abrufe desselben Datensatzes
  und derselben Revision, etwa mehrere Rückschnittskizzen eines Zeitraums.
  Höchstens 16 Einträge bzw. 24 MiB an Bildzeichen werden gehalten; Sitzungswechsel
  und Berechtigungsentzug leeren ihn.
- Ein Metadaten-Cache im SQLite-Worker ist auf 8 MiB begrenzt. Eigene Schreibvorgänge,
  externe SQLite-Commits und erneutes Öffnen invalidieren ihn. Kopien schützen
  die gespeicherten Cachewerte vor Änderungen durch Aufrufer.
- Erinnerungen, persönliche Aufgaben, Kennzahlen und KI-Kataloge nutzen ebenfalls
  bildfreie Metadaten. Die Nachbarschaftsmatrix berechnet ihre Nachbar-Mengen einmal
  pro Zeile, statt sie in jeder Zelle erneut aufzubereiten.

Der Authentifizierungsschutz aus v0.1.20 bleibt erhalten: gemeinsame HTTP-Queue,
HA-Token-Erneuerung und Stoppsperre nach 401/403. Keine parallelen HTTP-Fallbacks,
keine Abschaltung von HA-Sperren und keine eigenen Bearer-Tokens.

## KI und Waldmeister

Die bisherige Fortschrittsanzeige leitete aus einem vorhandenen Vorschlag ab,
dass Bilder erzeugt würden. Nun unterscheidet sie tatsächliche Bilderzeugung,
Vorbereitung, allgemeines Laden und Speichern. Ein Speichern ohne Bilder kündigt
keine Bilderzeugung mehr an.

In der Live-Ansicht und Datenkopie war bereits ein Datensatz namens **Galium
odoratum** vorhanden. Die früheren fehlgeschlagenen Versuche sind in den verfügbaren
HA-Protokollen nicht detailliert aufgezeichnet; ihre konkrete Ursache lässt sich
rückwirkend nicht sicher feststellen. Es wurde kein zusätzlicher Live-Datensatz
angelegt. Folgende reproduzierbare Fehlerfallen wurden abgesichert:

- Botanische Autorenangaben wie `Galium odoratum` gegenüber `Galium odoratum (L.)
  Scop.` wurden zuvor als Artenwechsel abgewiesen. Der neue Vergleich toleriert
  diese Zusätze, erhält aber Art, Hybridmerkmal, benannte Unterarten/Varietäten
  und zitierte Sortennamen. Echte Änderungen wie Knollen- zu Stangensellerie
  werden weiterhin abgewiesen. Dies ist kein allgemeiner taxonomischer
  Synonymauflöser. Anzeigename und botanischer Name der gewählten Art bleiben
  erhalten.
- Einzeln gültige Prüfhinweise und Nachbarbegründungen konnten zusammen das
  Gesamtlimit überschreiten. Die Zusammenfassung wird nun begrenzt und eine
  erforderliche Kürzung ausdrücklich markiert. Zu lange vom Benutzer bearbeitete
  Pflanzennotizen werden nicht still abgeschnitten, sondern verständlich gemeldet.
- Ungültige Tätigkeitsplanung erhält höchstens eine gezielte Korrektur pro
  Umgebung. Ein gültiger Pflanzensteckbrief wird dabei nicht erneut erzeugt.
  Providerfehler und Zeitüberschreitungen lösen keine solchen Wiederholungen aus.
  Die Korrektur kann wie die sonstige Datenvorbereitung API-Kosten verursachen;
  Bilder entstehen weiterhin ausschließlich auf eigenen Knopfdruck.
- Fehlertexte unterscheiden jetzt unter anderem Provider-/Guthaben-/Limitprobleme,
  Timeout, ungültige Planung, unpassende Art, widersprüchliche Nachbarn, abgelaufene
  Vorschau, volle Vorschaukapazität und zu lange Notizen. Interne Providertexte
  werden nicht ungefiltert angezeigt. Diagnoseprotokolle nennen Fehlerklasse bzw.
  Planungsstufe, keine Tokens, API-Schlüssel oder vollständigen Modellantworten.

## Prüfung und Auslieferung

Synthetische Regressionen prüfen 70 bildreiche Pflanzen, vollständige Originale im
Export, Cache-Invalidierung, Wiederverwendung je Revision, botanische Autoren und
Artenabgrenzung, lange Prüfberichte, begrenzte Kalenderkorrekturen sowie konkrete
Provider-/Timeoutmeldungen. Browserprüfungen decken Speichern ohne Bilder und
bedarfsgesteuerte Pflanzen-/Sortenbilder einschließlich Bearbeiten und Löschen ab.

Die Erweiterung ist nach Sicherung im lokalen Docker installiert; Erreichbarkeit und ausgelieferter Frontend-Code wurden geprüft. Datenbankschema 5
bleibt unverändert; es gibt keine neue Laufzeitabhängigkeit. Live-Daten wurden
nicht bearbeitet. Die zuvor freigegebene Version v0.1.20 wurde separat veröffentlicht;
Diese zusätzlichen Änderungen werden mit v0.1.21 ausgeliefert.

Lokale Validierung: 60 Frontend-Unit-Tests, 130 Backend-Tests und 40 HA-Tests erfolgreich. Der vollständige 344-Fälle-Browserlauf bestand 340 Fälle; vier Foto-Tests erwarteten noch direkt eingebettete Bilder. Nach Umstellung dieser Selektoren und explizitem Scrollen zu den nun bedarfsgesteuerten Bildern bestanden die 52 gezielten KI-/Foto-/Auth-/Formularfälle in allen vier Browser-/Gerätevarianten. Ruff, Mypy, Typprüfung, Metadatenprüfung und reproduzierbarer Frontend-Build bestanden.


## Echte Fortschrittsanzeige und doppelte Pflanzen

Nach der bewussten Pflanzenauswahl meldet das Backend den tatsächlichen Beginn
jeder Verarbeitungsstufe: vorhandenen Katalog prüfen, Steckbrief vorbereiten,
Tätigkeitszeiträume je ausgewählter Umgebung vorbereiten, Nachbarn prüfen und den
Vorschlag abschließend prüfen. Die Anzeige nennt Schritt und Gesamtzahl (5 bis 8
bei einer bis vier Umgebungen). Eine erforderliche Korrektur bleibt bei derselben
Schrittnummer und wird ausdrücklich benannt. Das ist keine Zeitprognose.

Die Meldungen laufen über eine authentifizierte WebSocket-Subscription, gebunden
an den Benutzer und dessen Vorschau. Fremde Benutzer und Vorschauen erhalten keine
Meldungen. Nach Abschluss oder Schließen des Dialogs wird die Subscription beendet;
es gibt weder Polling noch zusätzliche KI-Aufrufe für diese Anzeige.

Bereits vorhandene Pflanzen werden mit ihrem gespeicherten Namen gemeldet, zum
Beispiel: „Es gibt bereits eine Pflanze mit dem Namen ‚Waldmeister‘.“ Die Prüfung
findet vor kostenpflichtiger KI-Vorbereitung sowie erneut atomar beim Speichern
statt. Botanische Autorenzusätze gelten nicht als neue Art; unterschiedliche
benannte Varietäten bleiben unterscheidbar. Manuelle Namensduplikate liefern
denselben verständlichen Hinweis und die Formulareingaben bleiben erhalten.

Zusätzliche Validierung: 134 Backend-Tests, 42 Home-Assistant-Tests und 61
Frontend-Unit-Tests bestanden. Die 12 neuen Browserfälle prüfen echte Stufen,
Korrekturanzeige, Abmeldung und benannte Duplikate auf Desktop/Mobil einschließlich
WebKit; alle bestanden. Ebenso bestanden die 48 gezielten bestehenden
KI-/Authentifizierungs-/Formularfälle, Ruff, Mypy, Typprüfung und ein bytegleich
reproduzierbarer Frontend-Build.
