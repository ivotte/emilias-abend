import { erstellePlan, faelligeAnsagen, formatDauer, formatZeit, fruehestesEnde, mitEnde, parseZeit, planAb, SCHRITT, sprechtexte, startErlaubt, verschiebe, zieheVor, zustand } from "./routine.js";

const $ = (id) => document.getElementById(id);
const fuchs = document.querySelector("#fuchs svg");
const params = new URLSearchParams(location.search);

let grundplan;        // aus config.json
let plan;             // für heute, ggf. mit verlängerter erster Phase
let takt = null;      // Intervall-ID, solange die Routine läuft
let zuletzt = 0;      // Uhrzeit des letzten Takts
let gezeigt = "";     // zuletzt aufgebaute Ansicht
let blaseTimer = 0;

/* ---------- Uhr (echt oder simuliert) ---------- */

let simulation = null; // läuft über Mitternacht einfach weiter (24:00, 24:01, …)
function simuliere(ab, tempo) { simulation = { ab, tempo, t0: Date.now() }; }
function jetzt() {
  if (simulation) return simulation.ab + ((Date.now() - simulation.t0) / 1000) * simulation.tempo;
  const d = new Date();
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() + d.getMilliseconds() / 1000;
}

/* ---------- Ton ---------- */

let audio;
function tonBereit() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = "playback"; // iPhone: auch bei Stummschalter
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== "running") audio.resume().catch(() => {});
  } catch { /* ohne Klang geht es auch */ }
}
function klang(toene, laut = 0.22) {
  if (!audio) return;
  toene.forEach((hz, i) => {
    const t = audio.currentTime + 0.03 + i * 0.17;
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = "sine"; o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(laut, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.75);
  });
}
const KLANG = { bald: [660, 880], jetzt: [523, 659, 784], zuSpaet: [784, 587], lob: [784, 659, 523, 392] };

// Vorab erzeugte Ansagen (audio/, siehe scripts/ansagen.mjs): Text → AudioBuffer
const aufnahmen = new Map();
async function ladeAufnahmen() {
  const index = await (await fetch("audio/index.json")).json();
  const decoder = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100);
  await Promise.all(Object.entries(index).map(async ([text, datei]) => {
    try {
      const antwort = await fetch(`audio/${datei}`);
      if (antwort.ok) aufnahmen.set(text, await decoder.decodeAudioData(await antwort.arrayBuffer()));
    } catch (fehler) { console.warn("Aufnahme fehlt:", text, fehler); }
  }));
}

// Entweder nur Aufnahmen oder nur die Gerätestimme: Auf dem iPhone übernimmt die Gerätestimme
// den Tonkanal und schaltet alles andere stumm, ohne dass der AudioContext es meldet.
let mitAufnahmen = false;
let stimmLauf = 0;    // wird erhöht, um laufende Ansagen abzubrechen
let quellen = [];
function schweig() {
  stimmLauf++;
  quellen.forEach((q) => { try { q.stop(); } catch { /* schon zu Ende */ } });
  quellen = [];
  if (!mitAufnahmen) window.speechSynthesis?.cancel();
}

/** Spricht die Texte nacheinander: mit den Aufnahmen, sonst mit der Stimme des Geräts. */
async function sprich(...texte) {
  const lauf = stimmLauf;
  const puffer = texte.map((t) => aufnahmen.get(t));
  if (audio && mitAufnahmen) {
    if (audio.state !== "running") {
      await Promise.race([audio.resume().catch(() => {}), new Promise((ok) => setTimeout(ok, 800))]);
    }
    if (lauf !== stimmLauf) return;
    if (audio.state === "running") {
      let t = audio.currentTime + 0.05;
      quellen = puffer.map((p) => {
        const q = audio.createBufferSource();
        q.buffer = p; q.connect(audio.destination); q.start(t);
        t += p.duration + 0.15;
        return q;
      });
      return;
    }
  }
  sprichGeraet(texte.join(" "));
}

const aussprachen = new Set(); // Referenz halten, sonst bricht Chrome lange Ansagen ab
function sprichGeraet(text) {
  if (!("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "de-DE"; u.rate = 0.95; u.pitch = 1.1;
  const stimme = speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-").startsWith("de"));
  if (stimme) u.voice = stimme;
  u.onend = u.onerror = () => aussprachen.delete(u);
  aussprachen.add(u);
  speechSynthesis.resume();
  speechSynthesis.speak(u);
}
window.speechSynthesis?.getVoices(); // stößt das Laden der Stimmen an

function sage(ansage) {
  klang(KLANG[ansage.art]);
  setTimeout(() => { if (takt) sprich(ansage.text); }, KLANG[ansage.art].length * 170 + 350);
  blase(ansage.text, true, ansage.art === "zuSpaet" ? 5000 : 9000); // danach sind die Aufgaben wieder zu sehen
}

/* ---------- Bildschirm wach halten ---------- */

let wachhalter = null;
async function bleibWach() {
  if (!takt || document.visibilityState !== "visible" || (wachhalter && !wachhalter.released)) return;
  try {
    const w = await navigator.wakeLock.request("screen");
    if (takt) wachhalter = w; else w.release();
  } catch { /* nicht unterstützt oder Energiesparmodus */ }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !grundplan) return;
  // Das Handy hält die App oft über Nacht offen: Ein neuer Tag beginnt wieder am Anfang.
  if (!simulation && laufTag && laufTag !== heute()) { laufTag = ""; startseite(); }
  if (takt) { tonBereit(); bleibWach(); tick(); }
});

/* ---------- Darstellung ---------- */

const mische = (a, b, x) => "#" + [1, 3, 5].map((i) => {
  const p = parseInt(a.slice(i, i + 2), 16), q = parseInt(b.slice(i, i + 2), 16);
  return Math.round(p + (q - p) * x).toString(16).padStart(2, "0");
}).join("");
const FARBEN = { // Abendrot → Dämmerung → Nacht
  "--himmel-oben": ["#2d2c70", "#191c4f", "#070a22"],
  "--himmel-mitte": ["#8b4f8e", "#403a7c", "#131844"],
  "--himmel-unten": ["#f0956f", "#7a5a98", "#2b3069"],
  "--h1": ["#5a4a86", "#3b3b74", "#23285a"],
  "--h2": ["#3c4a78", "#2a3564", "#191f49"],
  "--h3": ["#27425c", "#1c2c4d", "#101737"],
};
function himmel(x) {
  const s = document.documentElement.style, i = x < 0.5 ? 0 : 1, y = x * 2 - i;
  for (const [k, f] of Object.entries(FARBEN)) s.setProperty(k, mische(f[i], f[i + 1], y));
  s.setProperty("--sterne", Math.min(1, 0.25 + x * 1.5));
  document.querySelector("meta[name=theme-color]").content = s.getPropertyValue("--himmel-oben");
}

function blase(text, laut = false, dauer = 9000) {
  clearTimeout(blaseTimer);
  $("blase").textContent = text;
  $("blase").classList.toggle("laut", laut);
  const hatSchritte = $("schritte").childElementCount > 0;
  $("blase").hidden = !text || (hatSchritte && !laut);
  $("schritte").hidden = !$("blase").hidden;
  if (laut && takt) blaseTimer = setTimeout(() => blase($("blase").dataset.ruhig), dauer);
}

function schritteBauen(liste) {
  $("schritte").replaceChildren(...liste.map((s) => {
    const li = document.createElement("li"), b = document.createElement("button"), icon = document.createElement("span");
    b.type = "button"; b.setAttribute("aria-pressed", "false");
    icon.textContent = s.symbol ?? "⭐";
    b.append(icon, s.text);
    b.onclick = () => {
      const fertig = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", fertig);
      icon.textContent = fertig ? "✅" : s.symbol ?? "⭐";
      if (fertig) { klang([784, 1175], 0.15); hopp(); }
      pruefeSchritte();
    };
    li.append(b);
    return li;
  }));
}

/** Alles abgehakt? Nach einem kurzen Moment (falls es ein Vertipper war) beginnt die nächste Phase. */
let schrittTimer = 0;
function pruefeSchritte() {
  clearTimeout(schrittTimer);
  const { index } = zustand(plan, jetzt());
  const alle = () => [...$("schritte").querySelectorAll("button")].every((b) => b.getAttribute("aria-pressed") === "true");
  if (!alle() || index + 1 >= plan.phasen.length) return;
  const t = jetzt(); // es zählt der Moment des letzten Häkchens
  schrittTimer = setTimeout(() => {
    if (!takt || zustand(plan, jetzt()).index !== index || !alle()) return;
    const { lob, ende } = plan.phasen[index];
    const rechtzeitig = t < ende;
    plan = zieheVor(plan, index, t);
    merkeLauf({ ...lauf, vorgezogen: [...lauf.vorgezogen, [index, t]] });
    if (zustand(plan, jetzt()).vorbei) { abschluss(); return; } // so spät, dass keine Zeit mehr bleibt
    pfadBauen();
    schweig();
    tick();
    if (lob && rechtzeitig) {
      sage({ art: "lob", text: lob });
      hopp();
      sternenregen();
    } else sage({ art: "jetzt", text: plan.phasen[index + 1].ansageJetzt });
  }, 1200);
}

const PFOTEN = 4;
function pfadBauen() {
  const halt = (symbol, zeit) => {
    const li = document.createElement("li"), i = document.createElement("i");
    li.className = "halt"; i.textContent = symbol; li.append(i, formatZeit(zeit));
    return li;
  };
  const teile = plan.phasen.flatMap((p) => {
    const weg = document.createElement("li");
    weg.className = "weg"; weg.setAttribute("aria-hidden", "true");
    weg.innerHTML = '<svg><use href="#pfote"/></svg>'.repeat(PFOTEN);
    return [halt(p.symbol ?? "⭐", p.start), weg];
  });
  $("pfad").replaceChildren(...teile, halt(plan.schluss.symbol ?? "🏁", plan.ende));
}
function pfadZeigen(t, index = plan.phasen.length) {
  const halte = $("pfad").querySelectorAll(".halt");
  [...plan.phasen.map((p) => p.start), plan.ende].forEach((z, i) => halte[i].classList.toggle("da", i <= index && t >= z));
  $("pfad").querySelectorAll(".weg").forEach((weg, i) => {
    const p = plan.phasen[i], anteil = i > index ? 0 : (t - p.start) / (p.ende - p.start);
    [...weg.children].forEach((s, k) => s.classList.toggle("an", anteil >= (k + 1) / (PFOTEN + 1)));
  });
}

/** Ein Stern pro Minute (höchstens 60) rund um den Mond. Für vergangene Minuten leuchtet er. */
function mondZeigen(von, bis, t) {
  const n = Math.max(1, Math.min(60, Math.round((bis - von) / 60)));
  const g = $("sterne");
  if (g.childElementCount !== n) {
    const versetzt = n > 30; // viele Sterne stehen abwechselnd innen und außen
    const groesse = versetzt ? 22 : Math.min(38, 800 / n);
    g.innerHTML = Array.from({ length: n }, (_, i) => {
      const r = versetzt ? (i % 2 ? 146 : 123) : 131, w = ((i + 0.5) * 2 * Math.PI) / n;
      return `<use href="#stern" class="stern" width="${groesse}" height="${groesse}" x="${r * Math.sin(w) - groesse / 2}" y="${-r * Math.cos(w) - groesse / 2}"/>`;
    }).join("");
  }
  const vorbei = ((t - von) / (bis - von)) * n;
  [...g.children].forEach((s, i) => {
    s.classList.toggle("an", i + 1 <= vorbei);
    s.classList.toggle("aktiv", i === Math.floor(vorbei));
    s.classList.toggle("endspurt", n > 5 && (i + 0.5) / n > 1 - 300 / (bis - von));
  });
}
function zahlZeigen(rest) {
  let zahl, einheit;
  if (rest > 5940) { zahl = formatZeit(Math.ceil(rest / 60) * 60); einheit = "Stunden"; }
  else if (rest > 60) { zahl = Math.ceil(rest / 60); einheit = "Minuten"; }
  else { zahl = Math.max(1, Math.ceil(rest)); einheit = zahl === 1 ? "Sekunde" : "Sekunden"; }
  setzeZahl("noch", zahl, einheit);
}
function setzeZahl(vor, zahl, einheit) {
  $("vor").textContent = vor; $("zahl").textContent = zahl; $("einheit").textContent = einheit;
  $("zahl").classList.toggle("lang", String(zahl).length > 3);
  $("mondtext").textContent = `${vor} ${zahl} ${einheit}`.trim();
}

/** Baut die Ansicht nur dann neu auf, wenn sich die Phase geändert hat. */
function wechsle(schluessel, { ansicht, titel, bild, schritte = [], ruhig = "" }) {
  if (gezeigt === schluessel) return;
  gezeigt = schluessel;
  document.body.dataset.ansicht = ansicht;
  $("titel").textContent = titel;
  $("titel").classList.toggle("lang", titel.length > 20);
  fuchs.dataset.bild = bild ?? "";
  schritteBauen(schritte);
  $("blase").dataset.ruhig = ruhig;
  blase(ruhig);
}

function zeichne(t) {
  const { index, ueberzogen } = zustand(plan, t);
  const p = plan.phasen[index];
  $("uhr").textContent = `${formatZeit(t)} Uhr`;
  $("probe").hidden = !simulation;
  pfadZeigen(t, index);
  himmel(Math.min(1, Math.max(0, (t - plan.start) / (plan.ende - plan.start))));
  wechsle(`phase${index}`, { ansicht: "lauf", titel: p.titel, bild: p.bild, schritte: p.schritte, ruhig: p.spruch ?? p.ansageJetzt });
  $("fertig").hidden = index !== plan.phasen.length - 1;
  document.body.classList.toggle("ueberzogen", ueberzogen !== null);
  mondZeigen(p.start, p.ende, Math.min(t, p.ende));
  if (ueberzogen === null) zahlZeigen(p.ende - t);
  else setzeZahl("schon", formatDauer(ueberzogen), "Minuten drüber");
}

function hopp() {
  fuchs.classList.remove("hopp"); void fuchs.getBoundingClientRect(); fuchs.classList.add("hopp");
}
function sternenregen() {
  const farben = ["#ffdf80", "#fff4e2", "#c9c4ff"];
  $("sternenregen").innerHTML = Array.from({ length: 36 }, (_, i) =>
    `<i style="left:${Math.random() * 100}%;background:${farben[i % 3]};animation-duration:${5 + Math.random() * 4}s;animation-delay:${Math.random() * 2}s"></i>`).join("");
  setTimeout(() => $("sternenregen").replaceChildren(), 11500);
}

/* ---------- Ablauf ---------- */

function tick() {
  const t = jetzt();
  if (t >= plan.ende + plan.schluss.maxUeberzug) { vergissLauf(); startseite(); return; } // vergessen auszuschalten
  if (zustand(plan, t).vorbei) { abschluss(t - plan.ende > 60); return; } // Handy war länger gesperrt: niemanden wecken
  zeichne(t);
  faelligeAnsagen(plan, zuletzt, t).forEach((a, i) => setTimeout(() => { if (takt) sage(a); }, i * 1500));
  zuletzt = t;
}
function anhalten() {
  clearTimeout(schrittTimer);
  clearInterval(takt); takt = null;
  wachhalter?.release().catch(() => {}); wachhalter = null;
}

// Eigener Name, weil sich alle Apps unter derselben github.io-Adresse den Speicher teilen.
const SPEICHER = "abend-lauf";
// Merkt sich den heutigen Start: Lädt das Handy die App nach Ende des Startfensters
// neu oder wird versehentlich ✕ gedrückt, kann man trotzdem weitermachen.
const heute = () => new Date().toDateString();
let lauf;             // { start, ende, vorgezogen: [[Phase, Uhrzeit], …] }
function merkeLauf(neu) {
  lauf = neu;
  if (simulation) return;
  try { localStorage.setItem(SPEICHER, JSON.stringify({ tag: heute(), ...lauf })); } catch { /* privater Modus */ }
}
function vergissLauf() {
  if (simulation) return;
  try { localStorage.removeItem(SPEICHER); } catch { /* privater Modus */ }
}
function offenerLauf(t) {
  if (simulation) return null;
  try {
    const alt = JSON.parse(localStorage.getItem(SPEICHER));
    const ende = alt?.ende ?? grundplan.ende;
    if (alt?.tag !== heute() || alt.start > t || t >= ende + grundplan.schluss.maxUeberzug) return null;
    return { start: alt.start, ende, vorgezogen: alt.vorgezogen ?? [] };
  } catch { return null; }
}

let laufTag = "";     // Tag, an dem die gezeigte Routine gestartet wurde

const planFuer = ({ start, ende, vorgezogen }, basis) =>
  vorgezogen.reduce((p, [index, zeit]) => zieheVor(p, index, zeit), planAb(mitEnde(basis, ende), start));

/* ---------- Drehrad: Wann ist Schlafenszeit? ---------- */

const SPEICHER_ENDE = "abend-ende"; // zuletzt verwendetes Ende
function letztesEnde() {
  try {
    const e = Number(localStorage.getItem(SPEICHER_ENDE));
    if (e > grundplan.start && e <= grundplan.spaetestens) return e;
  } catch { /* privater Modus */ }
  return grundplan.ende;
}

let wahl = null;      // { art: "echt" | "kurz" | "echtzeit", basis, wert } solange das Rad zu sehen ist
/** Der noch nicht beendete Abend von heute, falls es einen gibt. */
function weiter(t) {
  const alt = wahl.art === "echt" ? offenerLauf(t) : null;
  return alt && !zustand(planFuer(alt, wahl.basis), t).vorbei ? alt : null;
}
const startUhrzeit = () => (wahl.art === "kurz" ? grundplan.start : jetzt());
function grenzen() {
  const t = startUhrzeit(), von = fruehestesEnde(wahl.basis, t);
  return { von: Math.min(von, weiter(t)?.ende ?? von), bis: wahl.basis.spaetestens };
}
const eingestellt = () => {
  const { von, bis } = grenzen();
  return Math.min(bis, Math.max(von, Math.round(wahl.wert / SCHRITT) * SCHRITT));
};

function waehleEnde(art = "echt", basis = grundplan) {
  tonBereit();
  wahl = { art, basis, wert: art === "echtzeit" ? basis.ende : letztesEnde() };
  const t = startUhrzeit(), begonnen = weiter(t);
  if (begonnen) wahl.wert = begonnen.ende;
  else {
    const erlaubt = startErlaubt(basis, t);
    if (erlaubt !== "ja") { wahl = null; nichtJetzt(erlaubt); return; }
  }
  wahl.wert = eingestellt();
  wechsle("wahl", { ansicht: "wahl", titel: "Wann ist Schlafenszeit?", ruhig: "Dreh den Stern im Kreis!" });
  $("probe").hidden = art === "echt";
  radZeigen(true);
}

let gezeigtesEnde = 0;
function radZeigen(neu = false) {
  const ende = eingestellt();
  $("griff").setAttribute("transform", `rotate(${((wahl.wert % 3600) / 3600) * 360})`);
  if (!neu && ende === gezeigtesEnde) return;
  if (!neu) klang([1047], 0.05);
  gezeigtesEnde = ende;
  setzeZahl("bis", formatZeit(ende), "Uhr");
  const rad = $("rad"), { von, bis } = grenzen();
  rad.setAttribute("aria-valuemin", von / 60);
  rad.setAttribute("aria-valuemax", bis / 60);
  rad.setAttribute("aria-valuenow", ende / 60);
  rad.setAttribute("aria-valuetext", `${formatZeit(ende)} Uhr`);
  plan = mitEnde(wahl.basis, ende);
  pfadBauen();
  pfadZeigen(-1);
}
function dreheUm(sekunden) {
  const { von, bis } = grenzen();
  wahl.wert = Math.min(bis, Math.max(von, wahl.wert + sekunden));
  radZeigen();
}

$("marken").innerHTML = Array.from({ length: 12 }, (_, i) => `<circle cy="-131" r="${i % 3 ? 3 : 5.5}" transform="rotate(${i * 30})"/>`).join("");
// Eine ganze Umdrehung ist eine Stunde, wie beim Minutenzeiger.
let winkel = null;
const winkelVon = (e) => {
  const r = $("rad").getBoundingClientRect();
  return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2);
};
$("rad").addEventListener("pointerdown", (e) => {
  if (!wahl || !e.isPrimary) return;
  $("rad").setPointerCapture(e.pointerId);
  winkel = winkelVon(e);
});
$("rad").addEventListener("pointermove", (e) => {
  if (winkel === null || !wahl || !e.isPrimary) return;
  const neu = winkelVon(e);
  let um = neu - winkel;
  if (um > Math.PI) um -= 2 * Math.PI; else if (um < -Math.PI) um += 2 * Math.PI;
  winkel = neu;
  dreheUm((um / (2 * Math.PI)) * 3600);
});
for (const art of ["pointerup", "pointercancel"]) $("rad").addEventListener(art, (e) => {
  if (!e.isPrimary) return;
  winkel = null;
  if (wahl) { wahl.wert = eingestellt(); radZeigen(); } // einrasten
});
$("rad").addEventListener("keydown", (e) => {
  const um = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
  if (!um || !wahl) return;
  e.preventDefault();
  dreheUm(um * SCHRITT);
});

/** Zweiter Tipp: Der Abend beginnt mit dem eingestellten Ende. */
function starten() {
  if (!wahl) return;
  tonBereit();
  const { art, basis } = wahl, begonnen = weiter(jetzt());
  if (art === "echt" && !begonnen) { // das Rad kann lange offen gewesen sein
    const erlaubt = startErlaubt(basis, jetzt());
    if (erlaubt !== "ja") { startseite(); nichtJetzt(erlaubt); return; }
  }
  const ende = eingestellt();
  if (art === "kurz") simuliere(basis.start, Math.max(1, (ende - basis.start) / 120));
  const t = jetzt();
  wahl = null; winkel = null;
  if (!simulation) try { localStorage.setItem(SPEICHER_ENDE, ende); } catch { /* privater Modus */ }
  merkeLauf({ ...(begonnen ?? { start: t, vorgezogen: [] }), ende });
  laufTag = heute();
  plan = planFuer(lauf, basis);
  mitAufnahmen = sprechtexte(plan).every((text) => aufnahmen.has(text));
  pfadBauen();
  zuletzt = t;
  gezeigt = "";
  takt = setInterval(tick, 250);
  bleibWach();
  tick();
  if (!takt) return; // das eingestellte Ende war schon vorbei
  // Die Gerätestimme muss auf dem iPhone direkt im Tipp auf „Los!“ loslegen, sonst bleibt sie später stumm.
  sprich(plan.gruss);
  blase(plan.gruss, true);
}

// Ein Tipp holt den Ton zurück, falls ihn z. B. ein Anruf unterbrochen hat.
for (const art of ["touchend", "click"]) document.addEventListener(art, () => { if (takt) tonBereit(); });

function nichtJetzt(grund) {
  const { fenster: { von, vorlauf }, spaetestens } = grundplan;
  $("blase").replaceChildren(grund === "zuFrueh"
    ? `Unser Abend beginnt erst um ${formatZeit(von)} Uhr. Dann kannst du starten.`
    : `Starten kannst du abends von ${formatZeit(von)} bis ${formatZeit(spaetestens - vorlauf)} Uhr.`);
  const knopf = (text, onclick) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "simulation"; b.textContent = text; b.onclick = onclick;
    $("blase").append(b);
  };
  knopf("Simulation (2\u00a0min)", simuliereKurz);
  knopf("Simulation (Echtzeit)", simuliereEchtzeit);
}

/** Der ganze Abend im Zeitraffer, ab dem Beginn der ersten Phase. */
function simuliereKurz() { waehleEnde("kurz"); }
/** Der ganze Abend in voller Länge: Die Uhr geht richtig, dafür beginnt die erste Phase in dieser Minute. */
function simuliereEchtzeit() {
  const t = jetzt();
  simuliere(t, 1);
  waehleEnde("echtzeit", verschiebe(grundplan, Math.floor(t / 60) * 60));
}

/** Gute Nacht: wenn die Zeit um ist oder schon vorher mit „Fertig!“. */
function abschluss(stumm = false) {
  if (!takt) return;
  vergissLauf();
  anhalten();
  schweig();
  $("fertig").hidden = true;
  document.body.classList.remove("ueberzogen");
  himmel(1);
  $("uhr").textContent = `${formatZeit(jetzt())} Uhr`;
  const { titel = "Geschafft!", lob } = plan.schluss;
  wechsle("ende", { ansicht: "ende", titel, bild: "ende", ruhig: lob });
  setzeZahl("", "💤", "");
  pfadZeigen(plan.ende);
  mondZeigen(0, 1200, 1200); // zum Schluss leuchtet ein ganzer Kranz
  if (stumm) return;
  klang(KLANG.lob);
  setTimeout(() => { if (gezeigt === "ende") sprich(lob); }, 900);
  hopp();
  sternenregen();
}

function startseite() {
  anhalten();
  schweig();
  simulation = null;
  wahl = null; winkel = null;
  testUhr();
  plan = mitEnde(grundplan, letztesEnde());
  pfadBauen();
  $("fertig").hidden = true;
  document.body.classList.remove("ueberzogen");
  const name = plan.name;
  wechsle("start", { ansicht: "start", titel: name ? `${name}${/[sßxz]$/i.test(name) ? "’" : "s"} Abend` : "Guten Abend", bild: "", ruhig: "Tippe auf Start, dann beginnt unser Abend!" });
  himmel(0);
  pfadZeigen(-1);
  $("uhr").textContent = `${formatZeit(jetzt())} Uhr`;
  $("probe").hidden = true;
}

/** Zum Testen: ?jetzt=07:19:50 stellt die Uhr, &tempo=10 lässt sie schneller laufen. */
function testUhr() {
  if (params.has("jetzt")) simuliere(parseZeit(params.get("jetzt")), Number(params.get("tempo")) || 1);
}

$("start").onclick = () => waehleEnde();
$("los").onclick = starten;
$("stopp").onclick = startseite;
$("fertig").onclick = () => abschluss();
$("fuchs").onclick = () => { hopp(); klang([880, 1175, 988], 0.12); };
setInterval(() => { if (!takt && (gezeigt === "start" || gezeigt === "wahl")) $("uhr").textContent = `${formatZeit(jetzt())} Uhr`; }, 1000);

try {
  const antwort = await fetch("config.json");
  if (!antwort.ok) throw new Error("config.json wurde nicht gefunden.");
  grundplan = erstellePlan(await antwort.json());
  startseite();
  ladeAufnahmen().catch(console.warn);
} catch (fehler) {
  $("blase").textContent = `Fehler in der Konfiguration: ${fehler.message}`;
  $("start").disabled = true;
  console.error(fehler);
}

navigator.serviceWorker?.register("sw.js").catch(console.error);
