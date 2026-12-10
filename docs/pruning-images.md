# Rückschnitt-Beispielbilder

Unter **Meine Pflanzen → Details → Tätigkeitszeiträume** einen Zeitraum mit Tätigkeit **Rückschnitt** hinzufügen oder bearbeiten. Im Abschnitt „Rückschnitt-Beispielbilder“ bis zu drei JPEG-, PNG- oder WebP-Dateien wählen. Vorschauen lassen sich vor dem Speichern einzeln entfernen. Die Bilder erscheinen bei den Pflanzendetails und im Kalenderdetail des Zeitraums. Andere Tätigkeiten zeigen keinen Upload. Bei einem Wechsel von Rückschnitt auf eine andere Tätigkeit werden die Bildzuordnungen beim Speichern entfernt; Abbrechen verwirft Änderungen.

Die vorhandene Bildverarbeitung erzeugt lokal PNG-Vorschauen bis 2048 Pixel / 768 KiB pro Rückschnittbild. Originaldateien werden nicht gespeichert. Speicherung im bestehenden JSON-Datenfeld der SQLite-Datensätze; keine Schema-Migration notwendig. Bilder sind in JSON-, CSV-Export und Sicherungen enthalten. Alte CSV-Dateien ohne das neue optionale Feld bleiben importierbar. Die Übersicht lädt nur die Bildanzahl; Bilddaten werden bei Bedarf über die bestehenden authentifizierten Schnittstellen geladen. Bestehende Lese-/Schreibberechtigungen gelten unverändert.

Verfügbar ab v0.1.15. Die Erweiterung wurde vor der Veröffentlichungsfreigabe in der lokalen Docker-Testumgebung geprüft.

