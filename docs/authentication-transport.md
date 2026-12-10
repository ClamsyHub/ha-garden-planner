# Authentifizierung und HTTP-Transport

## Befund (2026-12-10)

Das Live-Protokoll bestätigt drei abgewiesene Exchange-Anfragen innerhalb von
16 Millisekunden. Persönliche IP-Adressen und Tokens werden hier nicht übernommen.

Die belegte Ursache der Anfragehäufung lag im Frontend:

- `PlannerApi.load()` startete über `Promise.all` elf `list`-Aufrufe gleichzeitig.
- Alle Listen sowie `history`, `export`, `preview_import`, `import` und `ai_commit`
  verwendeten `/api/garden_planner/exchange`. Nach Schreibvorgängen konnten sowohl
  das Änderungssignal als auch die explizite Aktualisierung weitere Ladegänge starten.
- HTTP 401/403 wurden erst nach dem Versuch, JSON zu lesen, behandelt. Die
  Standardantwort von HA kann jedoch Text sein. Eine gemeinsame Stoppsperre fehlte;
  bereits parallel gestartete Anfragen liefen unabhängig vom ersten Fehler weiter.
- Es gab keinen expliziten automatischen HTTP-Retry. Die zusätzlichen Aufrufe waren
  parallele Listen-/Aktualisierungsaufrufe, keine gezielte dreifache Bildgenerierung.

Die erste Ablehnung lässt sich aus diesen Logzeilen nicht eindeutig auf einen
abgelaufenen Token, eine widerrufene Sitzung oder einen anderen Anmeldegrund
zurückführen. Ein Ablauf nach längerer Arbeit ist möglich, aber nicht bewiesen.
Es gibt im Garden-Planner-Code keine Begrenzung auf 30 Bilder. API-/Providerlimits
sind von der Home-Assistant-HTTP-Anmeldung getrennt.

## Tokenübergabe und Endpunkt

`hass.fetchWithAuth` wurde bereits verwendet; der Code setzte keinen eigenen oder
fest gespeicherten Bearer-Token. Die HA-Funktion erneuert abgelaufene Tokens über
HA `Auth` und setzt den Authorization-Header. `hass.callApi` verwendet denselben
HA-Transport; ein bloßer Funktionswechsel würde die parallele Fehlerhäufung nicht
beheben. `fetchWithAuth` bleibt für große JSON-Pakete und binäre Bilder geeignet,
weil Response-Status und Bilddaten direkt verfügbar sind.

Serverseitig bleibt `ExchangeView.requires_auth = True`. HA authentifiziert die
Anfrage vor dem Handler. Der Handler verlangt außerdem einen aktiven Benutzer und
wendet unverändert die Rechteprüfung des `PlannerService` an. Ein gültiger HA-Token
verleiht keine zusätzlichen Garden-Planner-Schreibrechte. Größenlimits, die
Operations-Allowlist und `Cache-Control: no-store` bleiben unverändert.

Referenzen: [HA fetchWithAuth](https://github.com/home-assistant/frontend/blob/dev/src/util/fetch-with-auth.ts),
[HA callApi](https://github.com/home-assistant/frontend/blob/dev/src/util/hass-call-api.ts),
[HA Auth](https://github.com/home-assistant/home-assistant-js-websocket/blob/master/lib/auth.ts).

## Korrektur

- Eine gemeinsame Warteschlange pro HA-Verbindung und Benutzer lässt jeweils nur
  eine Garden-Planner-HTTP-Anfrage laufen. Auch mehrere API-/Panelinstanzen teilen
  diese Sperre. Andere Browser-Tabs und fremde Integrationen sind davon unabhängig.
- Listen werden nacheinander geladen; überlappende Tabellenladegänge werden
  zusammengefasst. Das Panel bündelt überlappende Aktualisierungen und führt bei
  Änderungen während des Ladens einen anschließenden aktuellen Ladegang aus.
- Vor HTTP-Anfragen wird bei bekanntem Ablauf innerhalb von 60 Sekunden oder
  abgelaufener Anmeldung über **HA `auth.refreshAccessToken()`** erneuert. Es werden
  keine Tokens selbst erzeugt, kopiert, protokolliert oder in URLs geschrieben.
- Fehlschlagende Token-Erneuerung sowie HTTP **401 oder 403** öffnen eine dauerhafte
  Stoppsperre für diese Verbindung/Benutzerkombination. Der Status wird vor dem
  JSON-Parsen geprüft, auch bei Text-/HTML-Antworten.
- Wartende und spätere Exchange-Aufrufe, Bilddownloads und neue Planner-Kommandos
  werden dann lokal abgewiesen. Es gibt keinen automatischen Refresh/Retry nach
  401/403 und keinen Wechsel auf einen anderen Transport als Fehlerumgehung.
  Auch der manuelle Wiederholen-Button und normale HA-Statusupdates heben die
  Stoppsperre nicht auf. Eine neu authentifizierte Verbindung oder neu geladene
  Sitzung ist erforderlich; ungespeicherte Eingaben vorher sichern.
- Die zwei KI-Bilddownloadstellen verwenden dieselbe geschützte Warteschlange.
  Zulässig bleiben ausschließlich lokale `/api/`, `/media/` und `/ai_task/`-Pfade.
- Fehlender Benutzer und ein als getrennt gemeldeter HA-Host verhindern Aufrufe
  vorab. Aktualisierte HA-Objekte werden nur für dieselbe Verbindung/Identität
  übernommen; wartende Arbeit wird beim Abmelden/Entfernen des Panels bzw.
  Wechsel der Bindung gestoppt und nicht auf einen anderen Benutzer umgebunden.
- Schreibanfragen werden auch bei Netzwerk-/Serverfehlern niemals automatisch
  wiederholt, da ihr Ergebnis bereits gespeichert sein könnte.

HA-IP-Sperren, Login-Schwellen, Auth-Middleware und Rechteprüfungen werden weder
abgeschaltet noch verändert. Eine bereits vorhandene Sperre wird nicht automatisch
entfernt. Auch ein einzelner ungültiger Versuch kann bei einer entsprechend
konfigurierten Schwelle oder früheren Fehlversuchen eine Sperre auslösen; die
Korrektur verhindert die interne Anfragekaskade, nicht die HA-Schutzfunktion.

## Regressionen

- Gleichzeitiges Laden, Speichern und Bildladen bei 401/403: genau ein tatsächlicher
  HTTP-Aufruf, danach kein weiterer Aufruf; einschließlich mehrerer API-Instanzen
  und manueller Wiederholung.
- Token-Erneuerung vor Ablauf, fehlgeschlagene Erneuerung ohne Exchange-Aufruf,
  fehlende Anmeldung, getrennte Verbindung, keine parallelen HTTP-Aufrufe,
  keine automatischen Schreib-Retries und gebundene Benutzeridentität.
- Echter HA-HTTP-Test mit lokal erzeugten Bearer-Tokens: fehlende, ungültige und
  abgelaufene Tokens erhalten 401; gültiger Token erlaubt Lesen; ein angemeldeter
  Benutzer ohne Schreibrecht darf keinen KI-Vorschlag anlegen.
- Browserprüfungen für Chromium und WebKit, Desktop und Smartphone: sichtbare
  Stop-Meldung, manuelle Wiederholung ohne weiteren Request sowie mehrzeilige
  Pflanzenbedingungen und vollbreite Quellenfelder.

## Pflanzenformular

Standortanforderungen, Lichtbedarf, Wasserbedarf und Frostverträglichkeit werden
als mehrzeilige Textfelder jeweils in einer eigenen Zeile angezeigt. Quelle und
Quellen-URL erhalten ebenfalls je eine vollständige Formularzeile. Gespeicherte
Daten und Datenbankschema bleiben unverändert.

## Lokale Validierung

57 Frontend-Unit-Tests und 39 Tests mit echten HA-Klassen erfolgreich; Typprüfung, Ruff, Mypy, Metadatenprüfung und reproduzierbarer Produktionsbuild erfolgreich. Der vollständige Browserlauf prüfte 344 Fälle: 342 bestanden, zwei Browservarianten desselben Beetplan-Tests öffneten den Dialog vor Abschluss der asynchronen Aktualisierung. Der Test wartet nun ausdrücklich auf die gespeicherten Tätigkeitszeiträume; der anschließende gezielte Lauf bestand in allen vier Browser-/Gerätevarianten. Die neuen Auth-/Formulartests bestanden in allen vier Varianten.

Für v0.1.20 vorbereitet und lokal im Docker installiert. Der Veröffentlichungsworkflow prüft den Release-Kandidaten vollständig erneut. Live-Konfiguration, Auth-Schutz und bestehende IP-Sperren wurden nicht verändert.
