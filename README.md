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

Fünf Minuten vor jeder weiteren Phase und zu ihrem Beginn gibt es eine Ansage. Sind alle Aufgaben abgehakt, beginnt sofort die Vorlesezeit.

Starten kann man von 19:00 bis 20:25 Uhr, und zwar immer in der gerade laufenden Phase mit der verbleibenden Restzeit. In der letzten Phase beendet der Knopf **Fertig!** den Abend: vor 20:35 Uhr mit Lob, danach ohne Kommentar. Ab 20:35 Uhr zählt die App hoch, wie lange die Zeit schon überschritten ist.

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
| `startfenster.von`, `bis` | Wann der Start-Knopf funktioniert |
| `gruss` | Erste Ansage nach dem Start |
| `phasen[].start` | Beginn, z. B. `"20:00"` |
| `phasen[].titel`, `symbol` | Überschrift und Emoji |
| `phasen[].bild` | Was der Fuchs macht: `spielen`, `zaehne`, `vorlesen` oder weglassen |
| `phasen[].ansageBald`, `ansageJetzt` | Gesprochene Texte; `{minuten}` und `{name}` werden ersetzt |
| `phasen[].schritte` | Optional: Aufgaben zum Abhaken. Sind alle erledigt, beginnt sofort die nächste Phase |
| `phasen[].spruch` | Optional: Text in der Sprechblase |
| `ende.zeit` | Bis wann alles fertig sein soll |
| `ende.titel`, `symbol`, `lob` | Überschrift, Emoji und gesprochenes Lob |
| `ende.maxUeberzugMinuten` | Danach schaltet sich die Routine selbst ab, falls niemand „Fertig!“ drückt |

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
