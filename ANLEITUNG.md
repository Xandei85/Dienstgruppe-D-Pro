# Anleitung: Watzmann-Ticker einrichten (für Einsteiger)

Du brauchst nur einen Browser und dein GitHub-Konto. Programmieren musst du nichts.
Plane etwa 15 Minuten ein.

Der Ticker hat zwei Tabs:
- **Welt**: die 10 wichtigsten Ereignisse
- **Berchtesgaden**: bis zu 10 Meldungen aus Ort und Landkreis

Die Kurzberichte schreibt eine KI (Claude Haiku 5.5) auf dem Server. Dafür brauchst du einen
eigenen API-Schlüssel von Anthropic. **Kosten: etwa 2 bis 4 Euro im Monat.**

---

## Schritt 1: API-Schlüssel bei Anthropic holen

1. Öffne **https://console.anthropic.com** und lege ein Konto an (oder melde dich an).
   Das ist ein eigenes Konto, nicht dasselbe wie dein claude.ai-Abo.
2. Links auf **Billing** (Abrechnung) klicken und Guthaben aufladen. 5 US-Dollar reichen für mehrere Monate.
   Tipp: Unter **Limits** kannst du ein Monatslimit einstellen, zum Beispiel 5 US-Dollar. Dann kann es nie teurer werden.
3. Links auf **API Keys** klicken, dann **Create Key**. Als Namen zum Beispiel `watzmann-ticker` eingeben.
4. Der Schlüssel beginnt mit `sk-ant-…`. **Kopieren.** Er wird nur einmal angezeigt.
   Den Schlüssel niemals in einen Chat, eine E-Mail oder eine Datei schreiben, nur in Schritt 2 einfügen.

## Schritt 2: Den Schlüssel sicher auf dem Server hinterlegen

1. Öffne **https://github.com/Xandei85/Dienstgruppe-D-Pro/settings/secrets/actions**
2. Auf den grünen Knopf **New repository secret** klicken.
3. Bei **Name** genau das eintragen: `ANTHROPIC_API_KEY`
4. Bei **Secret** den kopierten Schlüssel einfügen.
5. Auf **Add secret** klicken.

Der Schlüssel liegt jetzt nur verschlüsselt auf GitHub. Die App im Browser sieht ihn nie.

## Schritt 3: Den Ticker freischalten („Merge“)

1. Öffne den Pull Request, den ich dir verlinkt habe.
2. Ganz nach unten scrollen, auf **Merge pull request** und dann **Confirm merge** klicken.
3. Fertig, wenn ein lila Kasten mit **Merged** erscheint.

Danach startet der Ticker von selbst und läuft alle 15 Minuten.
Den Lauf siehst du hier: **https://github.com/Xandei85/Dienstgruppe-D-Pro/actions** → **Ticker aktualisieren**.
Grüner Haken = alles gut. Rotes X = Bildschirmfoto machen und mir schicken.

## Schritt 4: Die App öffnen

**Adresse:** **https://xandei85.github.io/Dienstgruppe-D-Pro/news/**

Am iPhone: in Safari öffnen → **Teilen-Knopf** → **Zum Home-Bildschirm**.
Am Mac: in Safari öffnen → Menü **Ablage** → **Zum Dock hinzufügen…**.

Die App zeigt beim Öffnen sofort den letzten Stand und lädt im Hintergrund nach.
Oben steht „Zuletzt aktualisiert“; mit **Neu laden** holst du den neuesten Stand vom Server.

---

## Häufige Fragen

**Wie sehe ich, was die KI kostet?**
In der Anthropic-Konsole unter **Usage**. Zusätzlich steht eine Schätzung in der Datei
`news/data/ticker.json` unter `costThisMonth`.

**Was passiert, wenn das Guthaben leer ist oder der Schlüssel fehlt?**
Der Ticker läuft weiter, zeigt dann aber nur die Überschriften der Quellen, ohne Kurzbericht.

**Was passiert, wenn eine Quelle ausfällt?**
Die anderen laufen weiter. Unten in der App steht, welche Quelle gerade nicht erreichbar ist.
