# Dienstgruppe D Pro

Schichtplan-App für eine Dienstgruppe im 4-Schicht-Modell der Bayerischen Polizei.
Eigenständige Neuentwicklung – die ursprüngliche App `Dienstgruppe-D` bleibt unverändert.

- **Anleitung zur Inbetriebnahme:** [ANLEITUNG.md](ANLEITUNG.md)
- **Funktionen, Rechenregeln, Ideen:** [KONZEPT.md](KONZEPT.md)

## Technik in Kürze
- Reines HTML/CSS/JavaScript, kein Build-Schritt – läuft auf GitHub Pages.
- Ohne Eintrag in `js/config.js`: Demo-Modus (Daten nur im Browser).
- Mit Eintrag: gemeinsame Daten über ein eigenes Supabase-Projekt (Schema: `sql/schema.sql`),
  Anmeldung nötig, Live-Aktualisierung über Supabase Realtime.

| Datei | Inhalt |
|---|---|
| `index.html` | Seitengerüst |
| `css/app.css` | Gestaltung |
| `js/calc.js` | Schichtrhythmus, Feiertage, Stunden, DuZ-Berechnung |
| `js/store.js` | Datenspeicher (Demo/Supabase), Import aus alter App |
| `js/app.js` | Oberfläche (Heute, Monat, Konto, Wache, Statistik, Verwaltung) |
| `sql/schema.sql` | Tabellen und Zugriffsschutz für Supabase |
| `sw.js`, `manifest.json` | Installierbar als App, offline nutzbar |
