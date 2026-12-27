# Emilias Abend 🌙

Eine kleine Web-App (PWA), die ein Kind durch den Abend bis zum Schlafengehen begleitet. Schwester-App von „Emilias Morgen“. Nach dem Tipp auf **Start** zeigt sie:

- die aktuelle Phase und wie viele Minuten noch bleiben,
- einen Mond mit einem Stern pro Minute: Für vergangene Minuten leuchtet er golden, die letzten fünf sind korallrot,
- unten den Weg durch den ganzen Abend. Der Himmel wird dabei langsam dunkel.

| Zeit | Phase |
| --- | --- |
| 19:00–20:00 | Freizeit |
| 20:00–20:20 | Fertig machen zum Schlafengehen (Schlafanzug anziehen, Zähne putzen, Trinken, Toilette) |
| 20:20–20:35 | Vorlesezeit |

Fünf Minuten vor jeder weiteren Phase und zu ihrem Beginn gibt es eine Ansage.

Beim Fertigmachen kommt es auf die Häkchen an:

- **Alles vor 20:20 Uhr abgehakt:** Es gibt ein Lob, und die Vorlesezeit beginnt sofort.
- **Um 20:20 Uhr noch etwas offen:** Es kommt eine Ermahnung. Die Phase läuft weiter und zeigt die Verspätung an, bis alles abgehakt ist. Die Vorlesezeit wird entsprechend kürzer.

## Schlafenszeit einstellen

Nach **Start** erscheint ein Drehrad mit der zuletzt verwendeten Schlafenszeit in der Mitte. Eine Umdrehung ist eine Stunde, eingestellt wird in 5-Minuten-Schritten bis 22:30 Uhr. **Los!** startet den Abend. Vorlesezeit und Fertigmachen bleiben gleich lang und rücken mit, die Freizeit wird länger oder kürzer. Die Uhrzeiten oben gelten für 20:35 Uhr.

Starten kann man ab 19:00 Uhr bis 10 Minuten vor der Schlafenszeit, und zwar immer in der gerade laufenden Phase mit der verbleibenden Restzeit. Die Vorlesezeit endet zur Schlafenszeit oder schon vorher mit dem Knopf **Fertig!**, beides mit „Schlaf gut“.

## Auf dem Handy installieren

- **iPhone:** Seite in Safari öffnen → Teilen → *Zum Home-Bildschirm*
- **Android:** Seite in Chrome öffnen → Menü → *App installieren*

Die App muss im Vordergrund bleiben: Bei gesperrtem Bildschirm oder in einer anderen App gibt es keine Ansagen. Solange die Routine läuft, hält sie den Bildschirm wach, sofern das Gerät das unterstützt. Bitte die Lautstärke aufdrehen.

## Ablauf anpassen

Alles steht in [`config.json`](config.json). Jede Phase dauert bis zum Beginn der nächsten, die letzte bis `ende.zeit`. Eine Uhrzeit steht also immer nur an einer Stelle.

| Feld | Bedeutung |
| --- | --- |
| `name` | Name des Kindes (für Titel und Ansagen) |
| `stimme.id`, `modell` | Stimme und Modell bei ElevenLabs |
| `vorwarnungMinuten` | Wie lange vorher „Noch … Minuten“ kommt (0 = nie) |
| `startfenster.von`, `bis` | Wann der Start-Knopf funktioniert. Wird das Ende verstellt, verschiebt sich `bis` mit |
| `gruss` | Erste Ansage nach dem Start |
| `phasen[].start` | Beginn, z. B. `"20:00"` |
| `phasen[].titel`, `symbol` | Überschrift und Emoji |
| `phasen[].bild` | Was der Fuchs macht: `spielen`, `zaehne`, `vorlesen` oder weglassen |
| `phasen[].ansageBald`, `ansageJetzt` | Gesprochene Texte; `{minuten}` und `{name}` werden ersetzt |
| `phasen[].schritte` | Optional: Aufgaben zum Abhaken. Sind alle erledigt, beginnt sofort die nächste Phase |
| `phasen[].wartetAufSchritte` | Optional: `true` = die Phase endet erst, wenn alles abgehakt ist |
| `phasen[].lob` | Optional: Lob, wenn alles vor dem Ende der Phase abgehakt ist (statt `ansageJetzt` der nächsten) |
| `phasen[].ansageZuSpaet` | Optional: Ermahnung, wenn eine wartende Phase überzogen wird |
| `phasen[].spruch` | Optional: Text in der Sprechblase |
| `ende.zeit` | Wann der Abend endet (Vorauswahl beim ersten Mal, danach gilt die zuletzt verwendete Zeit) |
| `ende.spaetestens` | Bis wohin sich das Ende am Drehrad einstellen lässt |
| `ende.titel`, `symbol`, `lob` | Überschrift, Emoji und gesprochener Gruß zum Schluss |
| `ende.maxUeberzugMinuten` | Danach schaltet sich die Routine selbst ab, falls die Aufgaben nie abgehakt werden |

### Stimme

Mit [ElevenLabs](https://elevenlabs.io) lassen sich die Ansagen vorab erzeugen, sie liegen dann in `audio/`. Solange dort Aufnahmen fehlen (auch nach Änderungen an gesprochenen Texten, am Namen oder an `vorwarnungMinuten`), spricht die Stimme des Geräts alle Ansagen. Uhrzeiten kann man ohne neue Aufnahmen ändern.

```bash
npm run ansagen               # fehlende Ansagen erzeugen
npm run ansagen -- --stimme   # andere Stimme aussuchen
```

Der API-Schlüssel wird dabei verdeckt abgefragt und nicht gespeichert. Er darf nie in dieses Repository.

Den Namen unter dem App-Symbol legt `manifest.webmanifest` fest (auf dem iPhone `apple-mobile-web-app-title` in `index.html`).

## Ausprobieren und entwickeln

Außerhalb des Startfensters bietet **Start** zwei Simulationen an:

- **Simulation (2 min):** der ganze Abend im Zeitraffer, mit den Uhrzeiten aus der Konfiguration.
- **Simulation (Echtzeit):** der ganze Abend in voller Länge und mit der echten Uhrzeit. Die erste Phase beginnt sofort, alle weiteren Zeiten verschieben sich entsprechend.

Außerdem lässt sich die Uhr über die Adresse stellen: `?jetzt=19:54:50`, wahlweise mit Zeitraffer `&tempo=10`.

```bash
npm start   # http://localhost:8124
npm test    # Tests der Ablauf-Logik (Node ab Version 18)
```

Kein Build, keine Abhängigkeiten. `scripts/ansagen.mjs` erzeugt die Ansagen. `routine.js` enthält die Ablauf-Logik, `app.js` Anzeige und Ton, `sw.js` den Offline-Betrieb.
