# Watzmann-Post

Persönliche Nachrichten-App im Zeitungsstil, ohne Werbung und ohne Tracking.

**Reiter:** Berchtesgaden (Aufmacher mit Foto, Polizeiticker, Wetter, Webcams) · Polizei · Berge · Welt · Technik · Gemerkt
**☕ Briefing:** Das Wichtigste der letzten 24 Stunden auf einer Seite.

## Funktionen
- Lokale Nachrichten aus dem Berchtesgadener Land zuerst (bgl24 + Google-News-Suche)
- Polizeiticker: bgl24-Meldungen mit Polizei-/Einsatz-Stichworten + regionale Polizeimeldungen
- **Mein Radar:** eigene Orte/Begriffe werden markiert und nach oben sortiert
- Wetter Berchtesgaden (3 Tage, Schneefall) und amtliche DWD-Warnungen als Banner
- „Das Wichtigste in Kürze“ (Top 5 der tagesschau) im Reiter Welt
- Jeder Artikel öffnet sich direkt in der App (Lesemodus ohne Werbung, Cookie-Banner und Ballast)
- Vorlesen, Lesefortschritt, Schriftgröße, „Weiterlesen“-Vorschläge
- Gemerkte Artikel werden komplett gespeichert und sind offline lesbar
- Fotos zu den Meldungen; Google-News-Links werden beim Abruf in die echte Artikeladresse aufgelöst
- Webcams aus der Region werden automatisch gesucht (foto-webcam.eu) und direkt als Bild gezeigt
- Bezahlartikel werden als **ABO** markiert (und lassen sich ausblenden)
- Merken, Gelesen-Markierung, „Neu seit letztem Besuch“, Suche, Dunkelmodus, Quellen an/aus
- Offline: letzte Ausgabe bleibt verfügbar
- **Berge:** Bergwetter für Berchtesgaden, Königssee, Jenner, Kehlstein, Watzmannhaus, Predigtstuhl
  (Temperatur, gefühlt, Wind/Böen, Schneehöhe, Neuschnee, Nullgradgrenze, Sonnenauf-/-untergang),
  Webcams als Bild mit Vollbildansicht, eigene Webcams in den Einstellungen
- **Push-Nachrichten:** Morgen-Briefing (ca. 6:20 Uhr) und sofortiger Polizei-Alarm für die Radar-Orte

## So kommen die Nachrichten in die App
Eine GitHub Action (`.github/workflows/news.yml`) holt alle 20 Minuten die Feeds aus
`news/feeds.json` und schreibt `news/data/news.json`. Die App lädt diese Datei sofort.
Ist sie älter als 45 Minuten, lädt die App zusätzlich live nach (Knopf ↻).

Quellen ändern: einfach `news/feeds.json` bearbeiten.

## Online stellen
1. Den Branch mit diesen Dateien auf `main` bringen (die Action läuft nur auf dem Standard-Branch).
2. Repo → Settings → Pages → Branch `main`, Ordner `/ (root)`.
3. Repo → Actions → „Nachrichten aktualisieren“ → **Run workflow** (erste Ausgabe erzeugen).
4. Aufrufen: `https://<benutzer>.github.io/<repo>/news/`

## Als App installieren
- **Mac (Safari 17+):** Seite öffnen → Menü *Ablage* → *Zum Dock hinzufügen…*
- **iPhone/iPad:** Safari → Teilen → *Zum Home-Bildschirm*

## Push-Nachrichten einrichten (einmalig, ca. 3 Minuten)
1. App öffnen (iPhone: vorher „Zum Home-Bildschirm“ und von dort starten) → ⚙ → **Push einrichten**.
2. Die App erzeugt dein eigenes Schlüsselpaar und zeigt drei Werte an. Auf GitHub unter
   *Settings → Secrets and variables → Actions → New repository secret* anlegen:
   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `PUSH_SUBSCRIPTIONS`.
3. Actions → „Nachrichten aktualisieren“ einmal starten. Danach können weitere Geräte im
   gleichen Menü „Push einrichten“ – sie nutzen automatisch denselben Schlüssel.
   Ihren Geräte-Code einfach als neue Zeile zu `PUSH_SUBSCRIPTIONS` hinzufügen.
4. Testen: Actions → „Morgen-Briefing senden“ → *Run workflow*.

Optional: unter *Variables* eine Variable `PUSH_RADAR` (z. B. `Schönau, Ramsau, Bischofswiesen`)
anlegen – nur Polizeimeldungen aus diesen Orten lösen einen Alarm aus.
