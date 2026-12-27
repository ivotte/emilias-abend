import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { erstellePlan, faelligeAnsagen, formatDauer, formatZeit, fruehestesEnde, mitEnde, parseZeit, planAb, sprechtexte, startErlaubt, verschiebe, zieheVor, zustand } from "../routine.js";

const config = JSON.parse(readFileSync(new URL("../config.json", import.meta.url)));
const beispiel = {
  name: "Mia",
  startfenster: { von: "06:00", bis: "07:30" },
  phasen: [
    { start: "07:00", titel: "A" },
    { start: "07:25", titel: "B" },
    { start: "07:35", titel: "C" },
  ],
  ende: { zeit: "07:40" },
};
const plan = erstellePlan(beispiel);
const z = parseZeit;

test("die mitgelieferte config.json ist gültig", () => {
  assert.ok(erstellePlan(config).phasen.length > 0);
});

test("ein ganzer Morgen im Sekundentakt löst jede Ansage genau einmal aus", () => {
  const log = [];
  for (let t = z("06:50"); t < z("07:50"); t++) {
    for (const a of faelligeAnsagen(plan, t, t + 1)) log.push([t + 1, a.art, a.phase]);
  }
  assert.deepEqual(log, [
    [z("07:20"), "bald", 1],
    [z("07:25"), "jetzt", 1],
    [z("07:30"), "bald", 2],
    [z("07:35"), "jetzt", 2],
  ]);
});

test("Phasengrenzen und Ende", () => {
  assert.equal(zustand(plan, z("07:00")).index, 0);
  assert.equal(zustand(plan, z("07:25")).index, 1);
  assert.deepEqual(zustand(plan, z("07:39:59")), { index: 2, ueberzogen: null, vorbei: false });
  assert.equal(zustand(plan, z("07:40")).vorbei, true);
  assert.equal(formatDauer(125), "2:05");
});

test("starten geht von 6:00 bis einschließlich 7:30", () => {
  const erwartet = { "05:59:59": "zuFrueh", "06:00": "ja", "07:30:59": "ja", "07:31": "zuSpaet" };
  for (const [zeit, ergebnis] of Object.entries(erwartet)) assert.equal(startErlaubt(plan, z(zeit)), ergebnis, zeit);
});

test("früher Start verlängert nur die erste Phase", () => {
  const frueh = planAb(plan, z("06:20"));
  assert.deepEqual([frueh.phasen[0].start, frueh.phasen[0].ende], [z("06:20"), z("07:25")]);
  assert.deepEqual(frueh.phasen.slice(1), plan.phasen.slice(1));
  assert.equal(zustand(frueh, z("06:20")).index, 0);
  assert.equal(planAb(plan, z("07:28")), plan);
});

test("nach einer Pause wird nur die aktuelle Phase nachgeholt", () => {
  const a = faelligeAnsagen(plan, z("07:10"), z("07:28"));
  assert.deepEqual(a.map((x) => [x.art, x.phase]), [["jetzt", 1]]);
  assert.deepEqual(faelligeAnsagen(plan, z("07:10"), z("07:23")), []);
  assert.deepEqual(faelligeAnsagen(plan, z("07:10"), z("09:00")), []);
});

test("fehlerhafte Konfigurationen werden verständlich abgelehnt", () => {
  assert.throws(() => z("7.25"), /Ungültige Uhrzeit/);
  assert.throws(() => z("25:00"), /Ungültige Uhrzeit/);
  assert.throws(() => erstellePlan({ ...beispiel, ende: { zeit: "07:30" } }), /muss aber vor/);
  assert.throws(() => erstellePlan({ ...beispiel, phasen: [] }), /phasen/);
  assert.throws(() => erstellePlan({ ...beispiel, startfenster: { von: "06:00", bis: "08:00" } }), /startfenster/);
});

test("sprechtexte enthält jede Ansage genau einmal", () => {
  assert.deepEqual(sprechtexte(plan), [
    "Guten Morgen, Mia!", "Noch 5 Minuten bis: B", "Jetzt: B",
    "Noch 5 Minuten bis: C", "Jetzt: C", "Super, Mia!",
  ]);
});

test("vorzeitig fertig: nächste Phase beginnt sofort und wird länger", () => {
  const neu = zieheVor(plan, 0, z("07:12"));
  assert.equal(zustand(neu, z("07:12")).index, 1);
  assert.deepEqual([neu.phasen[1].start, neu.phasen[1].ende], [z("07:12"), z("07:35")]);
  const log = [];
  for (let t = z("07:12"); t < z("07:45"); t++) for (const a of faelligeAnsagen(neu, t, t + 1)) log.push([t + 1, a.art, a.phase]);
  assert.deepEqual(log, [[z("07:30"), "bald", 2], [z("07:35"), "jetzt", 2]]);
  assert.equal(zieheVor(plan, 2, z("07:36")), plan);
});

test("verschobener Ablauf (Simulation in Echtzeit), auch über Mitternacht", () => {
  const spaet = verschiebe(plan, z("23:30"));
  assert.equal(startErlaubt(spaet, z("23:30:40")), "ja");
  assert.deepEqual([...spaet.phasen.map((p) => p.start), spaet.ende].map(formatZeit), ["23:30", "23:55", "0:05", "0:10"]);
  const log = [];
  for (let t = z("23:30"); t < z("23:30") + 3000; t++) for (const a of faelligeAnsagen(spaet, t, t + 1)) log.push([formatZeit(t + 1), a.art, a.phase]);
  assert.deepEqual(log, [["23:50", "bald", 1], ["23:55", "jetzt", 1], ["0:00", "bald", 2], ["0:05", "jetzt", 2]]);
  assert.equal(plan.start, z("07:00"));
});

test("der Abend: ab 19:00 zählt die Restzeit der ersten Phase", () => {
  const abend = erstellePlan(config);
  assert.equal(startErlaubt(abend, z("18:59:59")), "zuFrueh");
  assert.equal(startErlaubt(abend, z("19:20")), "ja");
  const p = planAb(abend, z("19:20"));
  assert.deepEqual([zustand(p, z("19:20")).index, p.phasen[0].start, p.phasen[0].ende], [0, z("19:00"), z("20:00")]);
  assert.deepEqual([...abend.phasen.map((x) => x.start), abend.ende].map(formatZeit), ["19:00", "20:00", "20:20", "20:35"]);
  assert.equal(abend.phasen[1].schritte.length, 4);
});

const abend = erstellePlan(config);
const ansagenVon = (p, von, bis) => {
  const log = [];
  for (let t = z(von); t < z(bis); t++) for (const a of faelligeAnsagen(p, t, t + 1)) log.push([formatZeit(t + 1), a.art, a.phase]);
  return log;
};

test("offene Aufgaben: die Phase läuft weiter, mit Ermahnung und Verspätung", () => {
  assert.deepEqual(ansagenVon(abend, "19:00", "21:00"), [["19:55", "bald", 1], ["20:00", "jetzt", 1], ["20:15", "bald", 2], ["20:20", "zuSpaet", 1]]);
  assert.deepEqual(zustand(abend, z("20:23:10")), { index: 1, ueberzogen: 190, vorbei: false });
  assert.deepEqual(zustand(abend, z("20:50")), { index: 1, ueberzogen: 1800, vorbei: false });
});

test("Aufgaben erledigt: rechtzeitig, zu spät und nach dem Ende", () => {
  const frueh = zieheVor(abend, 1, z("20:10"));
  assert.deepEqual(ansagenVon(frueh, "20:10", "20:40"), []);
  assert.equal(zustand(frueh, z("20:10")).index, 2);
  const spaet = zieheVor(abend, 1, z("20:26"));
  assert.deepEqual(zustand(spaet, z("20:26")), { index: 2, ueberzogen: null, vorbei: false });
  assert.equal(zustand(spaet, z("20:35")).vorbei, true);
  assert.equal(zustand(zieheVor(abend, 1, z("20:40")), z("20:40")).vorbei, true);
});

test("Start erst zur Vorlesezeit holt die verpasste Phase nicht nach", () => {
  assert.equal(zustand(planAb(abend, z("20:22")), z("20:22")).index, 2);
  assert.equal(zustand(planAb(abend, z("20:05")), z("20:22")).index, 1);
});

test("die Texte des Abends", () => {
  assert.deepEqual(sprechtexte(abend), [
    "Guten Abend, Emilia!",
    "Noch 5 Minuten, dann machst du dich fertig zum Schlafengehen.", "Jetzt fertig machen zum Schlafengehen!",
    "Noch 5 Minuten bis zur Vorlesezeit.", "Beeil dich, Emilia! Jetzt wäre schon Vorlesezeit!", "Jetzt ist Vorlesezeit!",
    "Super, Emilia! Jetzt ist noch viel Zeit zum Vorlesen!", "Schlaf gut, Emilia!",
  ]);
});

test("Drehrad: anderes Ende verschiebt alles außer dem Beginn der Freizeit", () => {
  const zeiten = (p) => [...p.phasen.map((x) => x.start), p.ende].map(formatZeit);
  assert.deepEqual(zeiten(mitEnde(abend, z("21:15"))), ["19:00", "20:40", "21:00", "21:15"]);
  assert.deepEqual(zeiten(mitEnde(abend, z("19:40"))), ["19:00", "19:05", "19:25", "19:40"]);
  assert.deepEqual(ansagenVon(mitEnde(abend, z("21:15")), "19:00", "21:30"), [["20:35", "bald", 1], ["20:40", "jetzt", 1], ["20:55", "bald", 2], ["21:00", "zuSpaet", 1]]);
  assert.deepEqual(mitEnde(abend, abend.ende), abend);
});

test("Drehrad: frühestes Ende und spätester Start", () => {
  assert.equal(formatZeit(fruehestesEnde(abend, z("19:00"))), "19:40");
  assert.equal(formatZeit(fruehestesEnde(abend, z("20:25:30"))), "20:35");
  assert.equal(formatZeit(fruehestesEnde(abend, z("20:26"))), "20:40");
  assert.equal(startErlaubt(abend, z("22:20:59")), "ja");
  assert.equal(formatZeit(fruehestesEnde(abend, z("22:20:59"))), "22:30");
  assert.equal(startErlaubt(abend, z("22:21")), "zuSpaet");
});

test("Ende nach erledigten Aufgaben verlängert: es bleibt bei der Vorlesezeit", () => {
  const p = zieheVor(mitEnde(abend, z("22:00")), 1, z("20:10"));
  assert.equal(zustand(p, z("20:15")).index, 2);
  assert.deepEqual(ansagenVon(p, "20:10", "22:00"), []);
});
