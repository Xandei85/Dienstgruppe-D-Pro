# Watzmann-Ticker

Nachrichten-Ticker mit eigenen Kurzberichten, ohne Werbung und ohne Tracking.
Zwei Tabs: **Welt** (10 wichtigste Ereignisse) und **Berchtesgaden** (bis zu 10 Meldungen aus Ort und Landkreis).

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
| BGL | Deutscher Wetterdienst (über Bright Sky) | offene DWD-Daten (GeoNutzV) |
| BGL | Lawinenwarndienst Bayern (RSS) | Pressemitteilungen frei |

Nicht eingebaut (Gründe auch in `ticker-sources.json` → `excluded`): t-online, tagesschau.de, UN News,
Bundesregierung, Polizei Bayern, die Gemeinde-Webseiten und der Lawinenlagebericht.

## Lokal testen

```bash
npm ci --prefix scripts
ANTHROPIC_API_KEY=… node scripts/build-ticker.mjs   # ohne Schlüssel: nur Überschriften
npx serve news                                      # dann http://localhost:3000
```
