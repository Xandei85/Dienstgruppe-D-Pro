# Anleitung – Dienstgruppe D Pro

**Adresse der App:** https://xandei85.github.io/Dienstgruppe-D-Pro/schichtplan/

Schon erledigt: eigenes Supabase-Projekt `dienstgruppe-d-pro` (Frankfurt), Tabellen mit Zugriffsschutz,
alle Eintragungen und Monatsbemerkungen aus der alten App übernommen (das Original wurde nur gelesen),
App online gestellt.

> Die alte App `Dienstgruppe-D` und ihr Supabase-Projekt wurden **nicht verändert** und laufen weiter.

## Einmalig noch zu tun (ca. 3 Minuten)

### 1. Gemeinsamen Zugang anlegen
1. **supabase.com** öffnen → Projekt **dienstgruppe-d-pro** anklicken.
2. Links **Authentication** → **Users** → **Add user** → **Create new user**.
3. Eine E-Mail-Adresse und ein gutes Passwort eintragen, Haken bei **Auto Confirm User** → **Create user**.

### 2. Fremde Registrierung abschalten
1. Links **Authentication** → **Sign In / Providers**.
2. **Allow new users to sign up** ausschalten → **Save**.

Fertig. E-Mail und Passwort an die Kollegen weitergeben. Nach dem Anmelden wählt jeder oben bei
**„Ich bin“** seinen Namen – so steht im Änderungsprotokoll, wer was eingetragen hat.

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
