# Rückschnitt-Beispielbilder

Unter **Meine Pflanzen → Details → Tätigkeitszeiträume** einen Zeitraum mit Tätigkeit **Rückschnitt** hinzufügen oder bearbeiten. Im Abschnitt „Rückschnitt-Beispielbilder“ bis zu drei JPEG-, PNG- oder WebP-Dateien wählen. Vorschauen lassen sich vor dem Speichern einzeln entfernen. Die Bilder erscheinen bei den Pflanzendetails und im Kalenderdetail des Zeitraums. Andere Tätigkeiten zeigen keinen Upload. Bei einem Wechsel von Rückschnitt auf eine andere Tätigkeit werden die Bildzuordnungen beim Speichern entfernt; Abbrechen verwirft Änderungen.

Rückschnittbilder bis 10 MiB und 40 Megapixel werden im Original gespeichert. Garden Planner legt das Bildverzeichnis automatisch an und migriert vorhandene Bilder mit vorheriger SQLite-Sicherung auf Schema 7. SQLite enthält Bildreferenzen. WebP-Vorschauen bis 640 Pixel werden automatisch erzeugt. Bilder sind in vollständigen ZIP- und lokalen SQLite-Sicherungen enthalten; bei JSON- und CSV-Exporten können sie optional eingeschlossen werden. Alte CSV-Dateien ohne das neue optionale Feld bleiben importierbar. Die Übersicht lädt nur die Bildanzahl; Bilddaten werden bei Bedarf über die bestehenden authentifizierten Schnittstellen geladen. Bestehende Lese-/Schreibberechtigungen gelten unverändert.

Verfügbar ab v0.1.15. Die Erweiterung wurde vor der Veröffentlichungsfreigabe in der lokalen Docker-Testumgebung geprüft.

