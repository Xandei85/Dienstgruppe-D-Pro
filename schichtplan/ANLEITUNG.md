# Anleitung – Dienstgruppe D Pro

**Adresse der App:** https://xandei85.github.io/Dienstgruppe-D-Pro/schichtplan/

Schon erledigt: eigenes Supabase-Projekt `dienstgruppe-d-pro` (Frankfurt), Tabellen,
alle Eintragungen und Monatsbemerkungen aus der alten App übernommen (das Original wurde nur gelesen),
App online gestellt.

> Die alte App `Dienstgruppe-D` und ihr Supabase-Projekt wurden **nicht verändert** und laufen weiter.

## Zugang
Die App funktioniert **ohne Anmeldung** (wie die alte App): Wer den Link hat, kann lesen und eintragen.
Jeder wählt oben bei **„Ich bin“** seinen Namen – so steht im Änderungsprotokoll, wer was eingetragen hat.
Den Link deshalb nur innerhalb der Dienstgruppe weitergeben.

## Frei und Stunden selbst eintragen
1. Oben bei „Ich bin“ den eigenen Namen wählen.
2. Tab **Mein Bereich** → Karte „Frei eintragen“: Kürzel antippen (U, AZA, AA, K …), dann die Tage im Kalender antippen. Nochmal tippen löscht den Eintrag wieder.
3. **AA** funktioniert wie AZA: der Dienst fällt weg, die Stunden werden vom Konto abgezogen. AZA und AA werden getrennt gezählt (zwei Stundenkonten).
4. Darunter „Mein Stundenkonto laut Dienstrechner“: Stand und Datum eintragen, z. B. am Monatsanfang. Die App rechnet ab diesem Tag mit allen Diensten und Einträgen weiter.

## Auf dem Handy als App
- **iPhone (Safari):** Seite öffnen → Teilen-Symbol → **„Zum Home-Bildschirm“**.
- **Android (Chrome):** Menü ⋮ → **„App installieren“**.

## Kürzel aus der alten App
`U2`, `AA`, `S`, `F`, `N`, `★`, `🍺`, `🎉` wurden als „nur Hinweis“ übernommen (sie ändern keine Stunden).
Wenn z. B. `U2` wie Urlaub zählen soll: **Verwaltung → Kürzel → Bearbeiten → Wirkung** wählen.

## Sicherung
**Verwaltung → Daten → „Komplette Sicherung (JSON)“** – Empfehlung: einmal im Monat.

## Technik (für Helfer)
- Code: Ordner `schichtplan/` im GitHub-Projekt `Dienstgruppe-D-Pro`, reines HTML/JS, kein Build.
- Datenbank-Schema: `schichtplan/sql/schema.sql`. Verbindung: `schichtplan/js/config.js`.
