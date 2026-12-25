# Dienstgruppe D Pro – Konzept, Funktionen und Ideen

## Was die Pro-Version heute schon kann

| Reiter | Wofür | Highlights |
|---|---|---|
| **Heute** | Auf einen Blick: Was ist heute/an diesem Tag los? | Dein nächster Dienst, Wochenleiste, Besetzung je Schicht (wer da ist, wer fehlt und warum, Aushilfen), Ist-/Mindeststärke mit Warnung, Wachinger mit 1-Klick „Ich mache Wache“, **Tagesbemerkung**, Termine/Veranstaltungen, Aushilfen |
| **Monat** | Das bekannte „Excel-Raster“ | Schichttage vorbelegt (S bzw. FN), Feiertage/Ferien Bayern farbig, eigene Zeile antippen → Kürzel wählen, Zusatzzeilen für Wache, Stärke, Bemerkungen, Termine; Stunden je Person; CSV-Export für Excel; Drucken |
| **Mein Bereich** | Persönliche Übersicht | **Frei eintragen** (U/AZA/AA/K/… per Knopf und Kalender), **Stundenkonto laut Dienstrechner** eintragen – die App rechnet ab diesem Stand weiter, getrennte Übersicht AZA- und AA-Stunden, Soll/Ist/Saldo im Monat und Jahr, **DuZ möglich vs. tatsächlich** (Nacht, Sonn-/Feiertag, Samstag), Mehrarbeitswert, Urlaubs-/AZA-Übersicht, Liste der eigenen Dienste mit Stunden und Zulage, Jahresübersicht, **Dienste in den Handy-Kalender** (.ics) |
| **Wache** | Gerechtigkeitsliste Wachinger | Rangliste mit Quote (Wachen ÷ eigene Nachtdienste), Vorschlag „wer ist dran“, Verlauf |
| **Statistik** | Für alle | Stunden, Saldo, DuZ, Wachen und Abwesenheiten je Person, unterbesetzte Schichten |
| **Verwaltung** | Gleichberechtigt für alle | Mitarbeiter, Reihenfolge, Schichtzeiten, Mindeststärke, Zulagensätze, Ferien, eigene Kürzel, Sicherung, **Übernahme aus der alten App (nur lesend)**, Änderungsprotokoll |

## Wie gerechnet wird

**Schichtrhythmus (4-Schicht-Modell DG D):** Tag 1 Spätdienst 12:45–18:45 (6 h), Tag 2 Frühdienst
06:45–12:45 (6 h) + Nachtdienst 18:45–06:45 (12 h), dann 2 Tage frei = 24 h je Block.
Startdatum wie im Original (02.01.2026 = Spätdienst), in der Verwaltung änderbar.

**Kürzel und ihre Wirkung**

| Kürzel | Wirkung auf Stunden |
|---|---|
| U – Urlaub, K – Krank, LG – Lehrgang | ganzer Dienst fällt weg, Stunden werden **gutgeschrieben** (Konto bleibt neutral) |
| AZA – Arbeitszeitausgleich | ganzer Dienst fällt weg, geht **vom Stundenkonto** ab |
| AZA6 / AZA12 | nur Spät-/Frühdienst (6 h) bzw. nur Nachtdienst (12 h) frei |
| TA – Tausch abgegeben | Dienst fällt weg, keine Gutschrift |
| TÜ – Tausch übernommen | zusätzliche Schicht (F, S, N …) wird gezählt |
| GV, PE, eigene | nur Hinweis – Wirkung in der Verwaltung frei einstellbar |

**Soll-Stunden:** Wochenstunden ÷ 5 × Werktage (Mo–Fr ohne Feiertage). Im 4-Schicht-Modell entstehen
dadurch rechnerisch ca. 2 h/Woche Plus – genau das, was ihr über AZA wieder abbaut. Wer kein Soll
möchte, stellt in der Verwaltung „kein Soll“ ein.

**Zulage für Dienst zu ungünstigen Zeiten (DuZ, § 11 BayZulV), € je Stunde:**

| Dienstzeit | ab 01.10.2026 | ab 01.09.2027 | ab 01.01.2028 |
|---|---:|---:|---:|
| Sonn-/Feiertag 6–20 Uhr | 4,36 | 4,45 | 4,49 |
| Sonn-/Feiertag 0–6 und 20–24 Uhr | 5,69 | 5,80 | 5,86 |
| Karsamstag/Pfingstsamstag 12–20 Uhr | 4,36 | 4,45 | 4,49 |
| 24./31.12. 12–20 Uhr (sofern kein Sonntag) | 4,36 | 4,45 | 4,49 |
| Übriger Samstag 13–20 Uhr mit Polizeizulage | 1,09 | 1,11 | 1,12 |
| Übriger Samstag 13–20 Uhr ohne diese Zulage | 0,86 | 0,88 | 0,89 |
| Sonstige Nachtzeit 0–6 und 20–24 Uhr | 5,69 | 5,80 | 5,86 |

Die App nimmt automatisch den Satz, der am jeweiligen Tag gilt. Beim Nachtdienst (18:45–6:45) gibt es die
Zulage nur für 20–6 Uhr, also 10 Stunden: 56,90 € je Nacht ab 10/2026, 58,00 € ab 09/2027, 58,60 € ab 2028.

**Mehrarbeitsvergütung (Art. 61 BayBesG), ab 01.10.2026:** A5–A8 19,00 € · A9–A12 26,09 € · A13–A16 35,95 € je Stunde –
nur, wenn kein Freizeitausgleich innerhalb eines Jahres möglich war.

Alle Sätze sind in der Verwaltung änderbar. Die App ist eine Schätzung, maßgeblich ist die Abrechnung des LfF.

Quellen: [LfF – Anlage 4 BayZulV (gültig ab 1.10.2026)](https://www.lff.bayern.de/media/z3jn4sig/erschwerniszulagen-bayzulv-anlg-4.pdf),
[besoldung-bayern.de – Zulagen](https://www.besoldung-bayern.de/besoldung_in_bayern/zulagen_in_bayern),
[besoldung-bayern.de – Mehrarbeitsvergütung](https://www.besoldung-bayern.de/besoldung_in_bayern/mehrarbeitsverguetung-in-bayern),
[KM Bayern – Ferientermine](https://www.km.bayern.de/termine/ferien-und-feiertage).

## Was gegenüber dem Original besser ist

- **Live für alle:** Änderungen erscheinen sofort auf allen Handys (ohne Neuladen).
- **Änderungsprotokoll:** Wer hat wann was eingetragen?
- **Tag statt nur Monat:** Tagesbemerkungen, Termine, Aushilfen und Wache gehören zu einem konkreten Tag.
- **Sicherung & Export:** Komplett-Sicherung als Datei, CSV für Excel, Kalender-Export.
- **Funktioniert offline** (zuletzt geladener Stand) und lässt sich als App installieren.

## Ideen für die nächsten Ausbaustufen

1. **Tauschbörse:** „Ich suche Tausch für 21.12. Nacht“ – Kollegen können mit einem Klick zusagen, beide
   Einträge (TA/TÜ) werden automatisch gesetzt.
2. **Urlaubsplanung mit Ampel:** Beim Eintragen von U sofort sehen, ob die Mindeststärke noch passt.
3. **Benachrichtigungen** (Push oder Telegram/Signal-Bot): neue Tagesbemerkung, Tauschanfrage, morgen Dienst.
4. **Optionaler Zugangsschutz** (z. B. gemeinsames Passwort), falls der Link einmal nach außen gelangt.
5. **Monatsabschluss als PDF** für den DGL / die Personalstelle.
6. **Fahrzeug- und Funkrufnamen-Einteilung** je Schicht (wer fährt mit wem, welcher Streifenwagen).
7. **Sonderdienste/Einsätze** mit Stunden (z. B. Fußballeinsatz außerhalb des Rhythmus) direkt im Konto.
8. **Geburtstage & Jubiläen** im Heute-Reiter.
9. **Mehrere Dienstgruppen** (A–D) in einer App, damit Aushilfen direkt aus dem Plan der anderen DG kommen.
10. **Jahresplaner-Ansicht** (12 Monate auf einer Seite) für die Urlaubsplanung.
