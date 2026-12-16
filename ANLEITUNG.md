# Anleitung: Watzmann-Post einrichten (für Einsteiger)

Du brauchst nur einen Browser (am besten Safari) und dein GitHub-Konto.
Programmieren musst du nichts. Plane etwa 15 Minuten ein (mit Push-Nachrichten etwa 25).

---

## Schritt 1: Die neue App freischalten („Merge“)

Die App liegt fertig auf GitHub, aber noch in einem Entwurf. Mit einem Klick übernimmst du sie.

1. Öffne diesen Link: **https://github.com/Xandei85/Dienstgruppe-D-Pro/pull/1**
2. Falls GitHub fragt: oben rechts auf **Sign in** und mit deinem GitHub-Konto anmelden.
3. Ganz nach unten scrollen. Dort ist ein grüner Knopf **Merge pull request**. Draufklicken.
4. Danach erscheint **Confirm merge**. Auch draufklicken.
5. Fertig, wenn ein lila Kasten mit **Merged** erscheint.

---

## Schritt 2: Prüfen, ob die Webseite eingeschaltet ist

1. Öffne: **https://github.com/Xandei85/Dienstgruppe-D-Pro/settings/pages**
2. Unter **Build and deployment** muss stehen:
   - Source: **Deploy from a branch**
   - Branch: **main** und daneben **/ (root)**
3. Steht dort etwas anderes: genau so einstellen und auf **Save** klicken.
   Steht es schon so da: nichts ändern.

---

## Schritt 3: Den Nachrichten-Abruf einschalten

GitHub holt die Nachrichten automatisch alle 20 Minuten ab. Das muss einmal erlaubt werden.

**3a: Schreibrechte erlauben**
1. Öffne: **https://github.com/Xandei85/Dienstgruppe-D-Pro/settings/actions**
2. Ganz nach unten zu **Workflow permissions** scrollen.
3. **Read and write permissions** auswählen und **Save** klicken.

**3b: Den ersten Abruf von Hand starten**
1. Öffne: **https://github.com/Xandei85/Dienstgruppe-D-Pro/actions**
2. Falls ein grüner Knopf **I understand my workflows, go ahead and enable them** erscheint: draufklicken.
3. Links in der Liste auf **Nachrichten aktualisieren** klicken.
4. Rechts erscheint ein Knopf **Run workflow**. Draufklicken, dann im kleinen Fenster nochmal auf den grünen Knopf **Run workflow**.
5. Etwa 1 Minute warten und die Seite neu laden. Ein **grüner Haken ✓** bedeutet: alles funktioniert.
   Ein **rotes X** bedeutet: Es gab einen Fehler. Klick drauf, mach ein Bildschirmfoto und schick es mir.

---

## Schritt 4: Die App öffnen und installieren

Nach Schritt 1 dauert es etwa 2 bis 5 Minuten, bis die Seite online ist.

**Adresse der App:** **https://xandei85.github.io/Dienstgruppe-D-Pro/news/**

**Am Mac (Safari):**
1. Die Adresse in Safari öffnen.
2. Oben im Menü auf **Ablage** klicken, dann **Zum Dock hinzufügen…**, dann **Hinzufügen**.
3. Die Watzmann-Post liegt jetzt als App im Dock (unten am Bildschirm).

**Am iPhone/iPad (Safari):**
1. Die Adresse in Safari öffnen.
2. Unten auf den **Teilen-Knopf** tippen (Quadrat mit Pfeil nach oben).
3. Nach unten wischen und **Zum Home-Bildschirm** antippen, dann **Hinzufügen**.
4. Ab jetzt immer über das neue Symbol auf dem Home-Bildschirm öffnen.

---

## Schritt 5 (freiwillig): Push-Nachrichten einrichten

Damit bekommst du morgens das Briefing und sofort eine Meldung bei Polizeiberichten aus deinen Orten.
**Tipp:** Mach diesen Schritt komplett am iPhone, dann kannst du einfach kopieren und einfügen.

**5a: In der App**
1. Die Watzmann-Post **über das Symbol auf dem Home-Bildschirm** öffnen (nicht über Safari).
2. Oben rechts auf **⚙** tippen und nach unten zu **Push-Nachrichten** scrollen.
3. **Push einrichten** antippen und die Frage nach Mitteilungen mit **Erlauben** beantworten.
4. Es erscheinen **drei Kästen** mit Namen und langen Codes:
   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` und `PUSH_SUBSCRIPTIONS`.
   Die App nicht schließen.

**5b: Die drei Codes bei GitHub eintragen** (für jeden Kasten einmal wiederholen)
1. In Safari diese Adresse öffnen (neuer Tab):
   **https://github.com/Xandei85/Dienstgruppe-D-Pro/settings/secrets/actions/new**
2. Bei **Name** den Namen genau abschreiben, zum Beispiel `VAPID_PUBLIC_KEY`
   (Großbuchstaben und Unterstriche genau so).
3. Zurück zur App, beim passenden Kasten auf **Kopieren** tippen.
4. Zurück zu GitHub, bei **Secret** lange tippen und **Einsetzen** wählen.
5. Auf **Add secret** tippen.
6. Das Ganze für die anderen beiden Kästen wiederholen.
   Am Ende stehen auf der Seite drei Einträge.

⚠️ Den Code `VAPID_PRIVATE_KEY` niemandem zeigen und nirgendwo anders speichern.

**5c: Testen**
1. Öffne: **https://github.com/Xandei85/Dienstgruppe-D-Pro/actions**
2. Links **Nachrichten aktualisieren**, dann **Run workflow** und nochmal **Run workflow**. Etwa 1 Minute warten.
3. Danach links **Morgen-Briefing senden**, dann **Run workflow** und nochmal **Run workflow**.
4. Nach etwa 1 Minute sollte auf dem iPhone die Nachricht „☕ Guten Morgen – dein Briefing“ ankommen.

**5d: Push zusätzlich am Mac (erst nach 5a bis 5c)**
1. Am iPhone in der App: ⚙, dann **Geräte-Code anzeigen** und den Code kopieren. Schick ihn dir z. B. per Notiz oder AirDrop auf den Mac.
2. Am Mac in der Watzmann-Post-App: ⚙, dann **Push einrichten**. Jetzt erscheint nur **ein** Kasten (PUSH_SUBSCRIPTIONS).
3. Bei GitHub auf der Secrets-Seite beim Eintrag **PUSH_SUBSCRIPTIONS** auf den Stift ✏️ klicken.
4. In das Feld **zwei Zeilen** eintragen: in die erste Zeile den Code vom iPhone, in die zweite Zeile den Code vom Mac. Dann **Update secret**.

---

## Schritt 6 (freiwillig): Persönlich einstellen

In der App oben rechts auf ⚙:
- **Mein Radar:** deine Orte eintragen, durch Komma getrennt. Diese Meldungen werden blau markiert und stehen oben.
- **Quellen:** Häkchen weg, wenn du eine Zeitung nicht sehen willst.
- **Eigene Webcams:** auf einer Webcam-Seite mit gedrückter Ctrl-Taste auf das Bild klicken (Rechtsklick), dann **Bildadresse kopieren**. Dann in der App eintragen:
  `Watzmann | hier-die-kopierte-Adresse`

**Nur Polizei-Alarme für bestimmte Orte:**
GitHub → **https://github.com/Xandei85/Dienstgruppe-D-Pro/settings/variables/actions/new**,
Name `PUSH_RADAR`, Wert z. B. `Schönau, Ramsau, Bischofswiesen`, dann **Add variable**.

---

## Wenn etwas nicht klappt

| Problem | Lösung |
|---|---|
| Die App-Adresse zeigt „404“ | 5 Minuten warten. Dann Schritt 2 prüfen. |
| Die App zeigt keine Nachrichten | Schritt 3b nochmal ausführen. Oder in der App auf ↻ tippen. |
| Rotes X bei Actions | Draufklicken, Bildschirmfoto machen und mir schicken. |
| Push kommt nicht an | iPhone: App nur vom Home-Bildschirm öffnen. Einstellungen → Mitteilungen → Watzmann-Post → erlauben. |
| Nach Wochen keine neuen Nachrichten mehr | Schritt 3b nochmal ausführen. |

Bei jeder Frage: einfach ein Bildschirmfoto machen und mir schreiben, an welchem Schritt du hängst.
