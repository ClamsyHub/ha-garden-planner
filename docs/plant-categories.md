# Pflanzenkategorien verwalten

Unter **Einstellungen → Pflanzenkategorien** können Benutzer mit
Garden-Planner-Bearbeitungsrecht Kategorien anlegen, umbenennen und nach
Bestätigung löschen. Benutzer mit Leserecht sehen den gemeinsamen Katalog.
Kategorien gelten für alle Benutzer; die Namen selbst sind gemeinsame Inhalte.
Die unveränderten fünf Standardkategorien werden wie bisher in der gewählten
Oberflächensprache angezeigt. Eigene oder umbenannte Namen werden unverändert
angezeigt.

Die Auswahl bei Pflanzen, im Gartenkalender und in der KI-Vorschau sowie die
KI-Vorbereitung verwenden diesen Katalog. Auch unbenutzte Kategorien sind
verfügbar. Beim Umbenennen bleibt der interne Zuordnungswert stabil; vorhandene
Pflanzen müssen nicht einzeln geändert werden. Leere Kategorien lassen sich
löschen, auch die Standardkategorien. Gelöschte Kategorien werden beim Neustart
nicht wieder eingefügt.

Beim Löschversuch zeigt der Dialog alle noch zugeordneten Pflanzen an,
einschließlich archivierter Pflanzen, und sperrt die endgültige Löschung.
Zuerst die Kategorie dieser Pflanzen ändern oder die Zuordnung entfernen.
Der Server prüft dies zusätzlich innerhalb derselben Schreibtransaktion, sodass
auch veraltete Ansichten keine belegte Kategorie löschen können.

## Migration, Sicherung und Austausch

Datenbankschema **6** ergänzt die Tabelle `plant_categories`. Vor einer
Migration wird automatisch eine Datenbanksicherung erstellt. Alle zusätzlichen
Kategorien vorhandener Pflanzen werden übernommen. Alte deutsche
Standardbezeichnungen wie „Gemüse“, „Kräuter“ und „Obst“ werden den vorhandenen
Standardwerten zugeordnet, um doppelte sichtbare Standardkategorien zu vermeiden.
Andere frei gepflegte Kategorien bleiben erhalten. Historische
Kultur-Snapshots werden nicht umgeschrieben; gespeicherte Bilder bleiben erhalten.

JSON- und CSV-Exporte enthalten auch noch unbenutzte Kategorien. Ältere Exporte
werden um einen passenden Kategorienkatalog ergänzt. Migrationen und solche
Importe verwenden stabile IDs und Zeitstempel, damit private Backup-Vorschauen
bei wiederholtem Prüfen nicht allein durch neu erzeugte Kategorien veralten.

Vor einem produktiven Update eine vollständige HA-Sicherung anlegen und offene
Bearbeitungen abschließen. Nach dem Update HA neu starten und alle Panel-Tabs
neu laden. Eine ältere Integrationsversion unterstützt Schema 6 nicht; für einen
Rollback die vorherige Datenbanksicherung und die dazu passende Version
zusammen wiederherstellen.

Verfügbar ab v0.1.23. Die Migration wurde vor Veröffentlichung im lokalen Docker
geprüft; alle 52 vorhandenen Pflanzen einschließlich ihrer Bilder blieben erhalten.

Lokale Validierung: 143 Backend-Tests, 49 native HA-Tests, 63 Frontend-Unit-Tests und 12 Kategorien-Browserfälle auf Desktop/Mobil einschließlich WebKit bestanden. Weitere 20 Browserfälle zu bestehenden Pflanzen-, Kalender-, Backup-/Import- und KI-Abläufen bestanden. Ruff, Mypy, Typprüfung, Metadatenprüfung und reproduzierbarer Frontend-Build bestanden.
