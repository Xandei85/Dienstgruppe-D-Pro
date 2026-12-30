# Watzmann-Ticker

Nachrichten-Ticker mit eigenen Kurzberichten, ohne Werbung und ohne Tracking.
Fünf Reiter im Stil einer großen Nachrichtenseite: **Schlagzeilen** (Startseite mit Aufmacher, Top-Themen, Rubrik **Bayern**, Ressorts Politik / Wirtschaft & Wissen / Panorama und „Meistbeachtet“; Schlagzeilen und Weltnachrichten sind hier zusammengeführt), **Berchtesgaden** (bis zu 15 Meldungen aus Berchtesgaden, Ramsau, Marktschellenberg, Bischofswiesen, Schönau a. Königssee und dem Landkreis, ohne Unwetterwarnungen),
**Polizei** (Meldungen aus Berchtesgaden, Schönau a. Königssee, Ramsau, Marktschellenberg, Bischofswiesen),
**Wetter** (Morgen-Wetterbericht mit Flugwetter für Gleitschirm, siehe unten) und **Webcams** (ramsau.de, foto-webcam.eu). Jede Meldung öffnet eine Artikelseite mit Vorspann, Absätzen,
Foto und Hintergrund.

## So funktioniert es

```
GitHub Actions (alle 15 Min.)          GitHub Pages (Browser)
scripts/build-ticker.mjs  ──►  news/data/ticker.json  ──►  news/app.js
   │  Quellen abrufen (eine fällt aus → Rest läuft weiter)
   │  gleiche Ereignisse zusammenfassen (Wortvergleich + KI)
   │  sortieren: unabhängige Quellen, Tragweite, Aktualität
   │  Kurzberichte per Claude Haiku 5.5 (nur bei neuen Fakten)
   └► news/data/ticker-cache.json (Zwischenspeicher)
```

- **API-Schlüssel** nur als GitHub-Actions-Secret `ANTHROPIC_API_KEY`. Die App im Browser hat keinen Schlüssel.
- **Kosten sparen:** Texte werden zwischengespeichert. Ein neuer Text entsteht nur, wenn ein Ereignis neue Meldungen
  bekommt (bei einer zusätzlichen unabhängigen Quelle sofort, sonst höchstens einmal pro Stunde). Höchstens 16 Texte je Lauf.
- **Texte:** nur Fakten aus den Quellen, eigenständig formuliert. Eine Prüfung verwirft Texte, die 8 Wörter am Stück aus
  einer Quelle übernehmen. Bei einer Quelle zeigt die App „Bisher eine Quelle“, bei Widersprüchen „Quellen widersprechen sich“.
  Nur eine Überschrift → nur ein knapper Satz. Jeder KI-Text trägt den Hinweis „Mit KI erstellt“.
- **Ohne Schlüssel** (oder wenn die KI ablehnt/ausfällt) bleibt der letzte Text stehen bzw. es wird nur die Überschrift gezeigt.
- **robots.txt** jeder Quelle wird vor dem Abruf geprüft.

## Persönliche Extras (nur im Browser gespeichert)

Wetter für Berchtesgaden im Kopf, Suche über alle Reiter (Taste „/“),
Merkliste (Artikel bleiben offline lesbar), „Neu“-Markierung seit dem letzten Besuch, Vorlesen, Schriftgröße,
Einstellungen (Startreiter, Reiter ausblenden, Laufband an/aus).

## Lagebericht-Video (morgens und abends)

Ganz oben auf der Startseite steht der **Lagebericht**: ein kurzes Video-Briefing im Stil eines Lageraums über die
letzten 12 Stunden. Weltkarte mit Kamerafahrt zu jedem Ereignis, Stichpunkte, Symbolbild, Untertitel und Sprecherstimme.

- `scripts/build-briefing.mjs` läuft nach jedem Ticker-Lauf, arbeitet aber nur, wenn eine Lagebericht-Uhrzeit erreicht ist
  (`news/ticker-sources.json` → `briefing.slots`, deutsche Zeit: **05:30** und **21:00**). Grundlage sind nur die Meldungen
  der letzten 12 Stunden aus `news/data/ticker.json`. Claude wählt 5 bis 7 Ereignisse, schreibt den Sprechertext und nennt
  die Kartenposition. Ergebnis: `news/data/briefing.json` (aktueller und die letzten 6 Lageberichte). Kosten: ein KI-Aufruf
  je Lagebericht, weniger als 1 Cent.
- Das „Video“ spielt `news/briefing.js` im Browser ab (Karte: Natural Earth, gemeinfrei).
- **Sprecherstimme:** `scripts/tts.mjs` macht daraus auf dem Server eine MP3 mit Zeitmarken je Szene (`news/data/audio/`),
  Untertitel und Szenenwechsel laufen synchron dazu. Reihenfolge: **OpenAI gpt-4o-mini-tts** (Secret `OPENAI_API_KEY`,
  sehr natürlich, ca. 1–2 Cent je Lagebericht) → **ElevenLabs** (Secret `ELEVENLABS_API_KEY`) → **Piper „Thorsten“**
  (freie neuronale Stimme, kostenlos, ohne Schlüssel). Einstellbar in `ticker-sources.json` → `briefing.tts`.
  Es bleiben nur die letzten 3 Sprecherdateien liegen (je ca. 1 MB); ältere Berichte liest das Gerät vor.
- Sofort neu erstellen: Actions → „Ticker aktualisieren“ → „Run workflow“ → Haken bei „Lagebericht-Video jetzt neu erstellen“.

## Wetterbericht mit Flugwetter (einmal am Morgen)

`scripts/build-wetter.mjs` läuft nach jedem Ticker-Lauf, schreibt aber nur einmal am Tag ab **05:15 Uhr** einen Bericht
(`ticker-sources.json` → `wetter`). Grundlage sind vier Wettermodelle über Open-Meteo: **ICON-D2** (DWD, 2 km, das
genaueste für den Alpenrand), **ICON-EU**, **ECMWF IFS** und das KI-Wettermodell **ECMWF AIFS**, dazu die Luftdruckdifferenz
Bozen–Innsbruck für Föhn und die DWD-Warnungen. Claude (`claude-sonnet-5-5`, ein Aufruf am Tag, wenige Cent) vergleicht die
Modelle und schreibt Tagesprognose, Bergwetter, Aussichten und die Flugwetter-Bewertung für Gleitschirm (Höhenwind 1500/3000 m,
Föhn, Thermik, Wolkenbasis, Gewitter). Ergebnis: `news/data/wetter.json`. Aktuelles Wetter, 24 Stunden, 7 Tage und Bergwetter
lädt die App live von Open-Meteo. Austro Control und DHV sind verlinkt (deren Texte dürfen nicht übernommen werden).
Sofort neu erstellen: „Run workflow“ → Haken bei „Wetterbericht jetzt neu erstellen“.

## Bezahlartikel: eigene Berichte statt Paywall-Umgehung

WELT, SPIEGEL, FAZ und Süddeutsche (auch deren Bayern-Teil) sind als Quellen mit `"paid": true`
eingetragen. Von ihnen wird **nichts hinter der Bezahlschranke abgerufen**: genutzt werden nur Überschrift und Anreißer aus dem
öffentlichen RSS-Feed als Faktenquelle. Die KI führt diese Fakten mit frei zugänglichen Berichten zum selben Ereignis
(BBC, DW, NPR, BR24 …) zu einem eigenständig formulierten Bericht zusammen. In der Artikelansicht steht die Quelle mit dem
Zusatz „Abo“ und Link zum Original.

## Zugangsschutz (Passwort)

Das Repository ist öffentlich. Damit Texte und Bildadressen nicht für jeden lesbar sind, verschlüsselt der Server
`ticker.json`, `briefing.json` und den Zwischenspeicher mit **AES-256-GCM**, sobald das Actions-Secret **`TICKER_PASSWORD`**
gesetzt ist (`scripts/sealed.mjs`). Die App fragt dann einmal je Gerät nach dem Passwort und merkt sich nur den daraus
abgeleiteten Schlüssel (`news/sealed.js`, „Gerät sperren“ unter Einstellungen). Zeitungsfotos (`pressImages`) gibt es nur
in verschlüsselten Daten. Das Wetter (`wetter.json`) und die Sprecherdateien bleiben unverschlüsselt.
Passwort ändern: Secret neu setzen und den Zwischenspeicher `news/data/ticker-cache.json` löschen, alle Geräte einmal neu entsperren.

## Fotos und Hintergrund

**Zeitungsfotos:** `ticker-sources.json` → `pressImages` (Standard `false`). Mit `true` (oder einer Liste von Quellen-IDs)
nimmt der Ticker das Titelbild aus dem RSS-Feed der Zeitung, lädt es direkt von deren Server, nennt die Zeitung und verlinkt
den Originalartikel. Ohne Zeitungsfoto gilt:



Die KI nennt zu jeder Meldung ein passendes Thema (meist den Ort). Dazu holt der Server den Artikel der deutschen
Wikipedia (Hintergrund-Kasten, CC BY-SA 4.0) und dessen Titelbild – aber nur, wenn das Bild auf Wikimedia Commons
liegt und Urheber und freie Lizenz dort lesbar sind. Urheber und Lizenz stehen unter jedem Foto. Es sind Symbolbilder,
keine Fotos vom Ereignis. Fremde Pressefotos werden nicht übernommen. Ohne passendes Foto zeigt die App eine farbige
Rubrik-Kachel.

## Quellen

Die Liste steht in `news/ticker-sources.json` (Name, Adresse, Lizenz). Geprüft am 16.12.2026:

| Tab | Quelle | Nutzung erlaubt, weil |
| --- | --- | --- |
| Welt | BBC News (RSS) | BBC erlaubt das Einbinden der Feeds mit Quellenangabe |
| Welt | Wikipedia „Current events“ | CC BY-SA 4.0 |
| Welt | GDELT DOC 2.0 API | frei nutzbar mit Nennung; **von GitHub aus derzeit oft nicht erreichbar (Zeitüberschreitung/429)** |
| Welt | Europäische Kommission (Presse-RSS) | CC BY 4.0 |
| Welt | Bayerische Staatsregierung (RSS) | Pressemitteilungen mit Quellenangabe frei |
| BGL | Landratsamt Berchtesgadener Land | Pressemitteilungen mit Quellenangabe frei |
| BGL | Nationalpark Berchtesgaden | amtliche Mitteilungen, mit Quellenangabe |
| BGL | Berchtesgadener Anzeiger, Passauer Neue Presse (Übersichtsseiten) | nur frei sichtbare Überschrift, Anreißer und Fakten; eigener Text mit Link zum Original, Bezahlschranken werden nicht umgangen |
| BGL | Lawinenwarndienst Bayern (RSS) | Pressemitteilungen frei |
| Polizei | Polizeipräsidium Oberbayern Süd (RSS) | offizieller Feed, robots.txt erlaubt /rss/; nur Meldungen mit den 5 Orten |
| Schlagzeilen | BBC, Deutsche Welle, NPR (RSS) | frei zugänglich, Feeds zur nicht-kommerziellen Nutzung mit Quellenangabe; Bezahl-Artikel werden gefiltert |

Nicht eingebaut (Gründe auch in `ticker-sources.json` → `excluded`): t-online, tagesschau.de, UN News,
Bundesregierung, die Gemeinde-Webseiten und der Lawinenlagebericht.

## Lokal testen

```bash
npm ci --prefix scripts
ANTHROPIC_API_KEY=… node scripts/build-ticker.mjs   # ohne Schlüssel: nur Überschriften
BRIEFING_FORCE=1 node scripts/build-briefing.mjs   # Lagebericht sofort erzeugen
node scripts/test-mock-briefing.mjs                 # Lagebericht mit simulierter KI testen (briefing.json danach nicht committen)
npx serve news                                      # dann http://localhost:3000
```
