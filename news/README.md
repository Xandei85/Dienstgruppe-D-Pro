# Watzmann-Post

Persönliche Nachrichten-App im Zeitungsstil, ohne Werbung und ohne Tracking.

**Reiter:** Berchtesgaden (Aufmacher + Polizeiticker + Wetter + Service) · Polizei · Welt · Technik · Gemerkt

## Funktionen
- Lokale Nachrichten aus dem Berchtesgadener Land zuerst (bgl24 + Google-News-Suche)
- Polizeiticker: bgl24-Meldungen mit Polizei-/Einsatz-Stichworten + regionale Polizeimeldungen
- **Mein Radar:** eigene Orte/Begriffe werden markiert und nach oben sortiert
- Wetter Berchtesgaden (3 Tage, Schneefall) und amtliche DWD-Warnungen als Banner
- „Das Wichtigste in Kürze“ (Top 5 der tagesschau) im Reiter Welt
- Lesemodus: frei zugängliche Artikel ohne Werbung, Cookie-Banner und Ballast
- Bezahlartikel werden als **ABO** markiert (und lassen sich ausblenden)
- Merken, Gelesen-Markierung, „Neu seit letztem Besuch“, Suche, Dunkelmodus, Quellen an/aus
- Offline: letzte Ausgabe bleibt verfügbar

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
