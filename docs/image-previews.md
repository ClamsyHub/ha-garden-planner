# Kleine Vorschaubilder und unveränderte Originale

Pflanzen-, Sorten-, Kultur-, Ereignis- und Tagebuchfotos sowie Rückschnittskizzen
verwenden in Listen und Detailansichten separate WebP-Vorschauen. Die längste
Kante beträgt höchstens 640 Pixel, die Qualität zunächst 85; nur wenn die Grenze
von 96 KiB überschritten wird, wird die Vorschauqualität weiter begrenzt.
Kleine vorhandene Bilder werden nicht hochskaliert.

Die Vorschau wird bei Bedarf aus dem gespeicherten PNG erzeugt, auch für schon
vorhandene Bilder. Dafür wird Pillow verwendet, das bereits Bestandteil von
Home Assistant ist. Verarbeitung und Dateizugriffe laufen im bestehenden
Datenbank-Executor, nicht im HA-Ereignisloop. Listen und Snapshots bleiben bildfrei.
Der authentifizierte `thumbnail`-Befehl liefert nur Bildvorschau und Revision;
die vorhandenen Garden-Planner-Leserechte werden geprüft.

Unter dem Garden-Planner-Datenverzeichnis entsteht ein `thumbnails`-Cache.
Inhaltsbasierte Dateinamen verhindern veraltete Vorschaubilder nach Bildwechseln.
Der Dateicache ist auf 64 MiB begrenzt und entfernt bei Bedarf ältere Einträge.
Fehlende oder erkennbar beschädigte Cachedateien werden bei Bedarf neu erzeugt; auch ein
nicht beschreibbarer Cache verhindert die Anzeige nicht. Der Browser hält
höchstens 64 Vorschauen (maximal etwa 8 MiB Base64-Nutzdaten) pro API-Sitzung vor.
Cachedateien können entfernt werden und sind kein Bestandteil des gemeinsamen
JSON-/CSV-Exports. Die gespeicherten Originale bleiben unverändert.

Ein Klick, Enter oder Leertaste auf die Vorschau öffnet die Vollbildansicht und
lädt erst dann den vollständigen Datensatz mit dem Original. Die Ansicht zeigt
den Ladestatus bzw. einen Fehler mit expliziter Wiederholungsmöglichkeit.
Schließen während des Ladens verhindert, dass eine späte Antwort die Ansicht
wieder öffnet. Erneutes Klicken oder Escape schließt sie und stellt Fokus und
Scrollposition wieder her. Beim Bearbeiten müssen Originale weiterhin geladen
werden, damit Speichern sie weder verkleinert noch verliert.

Pflanzenfotos füllen ihre Vorschaufläche mit `cover`; dabei kann ein Teil am Rand
beschnitten sein. Im Vollbild bleibt das ganze Original mit `contain` sichtbar.
Rückschnittskizzen bleiben auch in der Vorschau vollständig mit `contain`
sichtbar, damit Beschriftungen und Schnittmarkierungen erhalten bleiben.

Messung an einem vorhandenen lokalen Foto: 449.018 Byte PNG gegenüber 41.002 Byte
WebP (90,9 % weniger Bilddaten); erste Erzeugung rund 231 ms, Abruf aus dem
Dateicache rund 4 ms. Dies ist eine Einzelmessung; Bildinhalt, Hardware und
vorhandener Cache bestimmen die tatsächliche Einsparung und Laufzeit.

Das Datenbankschema bleibt unverändert. Kein erneuter Upload vorhandener Bilder
und keine Neugenerierung über die KI nötig. Reine Backend-Tests benötigen Pillow
nicht; HA-Tests nutzen die bestehende HA-Abhängigkeit, der Browser-Testhost
benötigt dieselbe Bibliothek ausdrücklich (siehe Frontend-README und CI).

Validierung: 136 reine Backend-Tests, 48 HA-Tests, 62 Frontend-Unit-Tests und 12 neue Thumbnail-/Vollbild-Browserfälle bestanden. Weitere 20 bestehende Browserfälle zu Pflanzen-, Sorten-, Kultur-, Ereignis- und Rückschnittbildern bestanden ebenfalls. Ruff, Mypy, Typprüfung, Formatierung, Metadatenprüfung und reproduzierbarer Frontend-Build bestanden.
