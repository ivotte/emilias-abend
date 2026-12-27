// Reine Ablauf-Logik ohne Browser-Abhängigkeiten. Alle Zeiten sind Sekunden seit Mitternacht.

export function parseZeit(text) {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(text).trim());
  if (!m || +m[1] > 23 || +m[2] > 59 || +(m[3] ?? 0) > 59) {
    throw new Error(`Ungültige Uhrzeit: „${text}“ (erwartet wird z. B. "07:25")`);
  }
  return +m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0);
}

export function formatZeit(sek) {
  const min = Math.floor(sek / 60);
  return `${Math.floor(min / 60) % 24}:${String(min % 60).padStart(2, "0")}`;
}

const fuelle = (text, werte) => text.replace(/\{(\w+)\}/g, (ganz, k) => werte[k] ?? ganz);

/** Prüft die Konfiguration und macht daraus einen Ablaufplan mit allen Ansagen. */
export function erstellePlan(config) {
  if (!Array.isArray(config.phasen) || config.phasen.length === 0) {
    throw new Error("In der Konfiguration fehlt die Liste „phasen“.");
  }
  if (!config.ende?.zeit) throw new Error("In der Konfiguration fehlt „ende.zeit“.");

  const name = config.name ?? "";
  const vorwarnung = config.vorwarnungMinuten ?? 5;
  if (typeof vorwarnung !== "number" || !(vorwarnung >= 0)) {
    throw new Error("„vorwarnungMinuten“ muss eine Zahl ab 0 sein.");
  }
  const werte = { name, minuten: vorwarnung };
  const ende = parseZeit(config.ende.zeit);

  const phasen = config.phasen.map((p, i) => {
    const start = parseZeit(p.start);
    const bis = i + 1 < config.phasen.length ? parseZeit(config.phasen[i + 1].start) : ende;
    if (bis <= start) {
      throw new Error(`„${p.titel}“ beginnt um ${p.start}, muss aber vor ${formatZeit(bis)} Uhr beginnen.`);
    }
    return {
      ...p,
      start,
      ende: bis,
      schritte: p.schritte ?? [],
      ansageJetzt: fuelle(p.ansageJetzt ?? `Jetzt: ${p.titel}`, werte),
      ansageBald: fuelle(p.ansageBald ?? `Noch {minuten} Minuten bis: ${p.titel}`, werte),
      lob: p.lob && fuelle(p.lob, werte),
      wartet: Boolean(p.wartetAufSchritte && p.schritte?.length), // endet erst, wenn alles abgehakt ist
    };
  });

  // Zum Start gibt es nur den Gruß, alle weiteren Phasen werden nach der Uhr angesagt.
  const ansagen = [];
  phasen.forEach((p, phase) => {
    if (p.wartet && p.ansageZuSpaet) {
      ansagen.push({ zeit: p.ende, art: "zuSpaet", phase, text: fuelle(p.ansageZuSpaet, werte) });
    }
    if (phase === 0) return;
    ansagen.push({ zeit: p.start, art: "jetzt", phase, text: p.ansageJetzt });
    if (vorwarnung > 0) {
      ansagen.push({ zeit: p.start - vorwarnung * 60, art: "bald", phase, text: p.ansageBald });
    }
  });
  // Bei gleicher Uhrzeit kommt „Jetzt …“ vor „Noch fünf Minuten …“.
  ansagen.sort((a, b) => a.zeit - b.zeit || (a.art === "bald") - (b.art === "bald"));

  const fenster = {
    von: config.startfenster?.von ? parseZeit(config.startfenster.von) : phasen[0].start - 3600,
    bis: config.startfenster?.bis ? parseZeit(config.startfenster.bis) : ende - 60,
  };
  if (fenster.von > fenster.bis || fenster.bis >= ende) {
    throw new Error("„startfenster“: „von“ muss vor „bis“ liegen und „bis“ vor „ende.zeit“.");
  }

  const spaetestens = config.ende.spaetestens ? parseZeit(config.ende.spaetestens) : ende;
  if (spaetestens < ende) throw new Error("„ende.spaetestens“ darf nicht vor „ende.zeit“ liegen.");
  // So lange vor dem Ende darf man höchstens noch starten, auch wenn das Ende verstellt wird.
  fenster.vorlauf = ende - fenster.bis;

  return {
    spaetestens,
    name, gruss: fuelle(config.gruss ?? (name ? "Guten Morgen, {name}!" : "Guten Morgen!"), werte), phasen, start: phasen[0].start, ende, ansagen, fenster,
    schluss: {
      ...config.ende,
      lob: fuelle(config.ende.lob ?? "Super, {name}!", werte),
      maxUeberzug: (config.ende.maxUeberzugMinuten ?? 60) * 60,
    },
  };
}

/** Alle Texte, die gesprochen werden (für scripts/ansagen.mjs). */
export function sprechtexte(plan) {
  return [...new Set([plan.gruss, ...plan.ansagen.map((a) => a.text), ...plan.phasen.flatMap((p) => p.lob ?? []), plan.schluss.lob])];
}

/** Darf man jetzt starten? "zuFrueh" | "ja" | "zuSpaet" (die letzte Minute zählt noch mit) */
export function startErlaubt(plan, jetzt) {
  if (jetzt < plan.fenster.von) return "zuFrueh";
  return jetzt < plan.spaetestens - plan.fenster.vorlauf + 60 ? "ja" : "zuSpaet";
}

export const SCHRITT = 300; // Das Ende lässt sich in 5-Minuten-Schritten einstellen.

/** Das früheste wählbare Ende: Alle Phasen müssen hineinpassen, und beim Start muss noch etwas Zeit bleiben. */
export function fruehestesEnde(plan, jetzt) {
  const mindestens = Math.max(
    Math.floor(jetzt / 60) * 60 + plan.fenster.vorlauf,
    plan.phasen[0].start + (plan.ende - plan.phasen[0].ende) + SCHRITT,
  );
  return Math.min(plan.spaetestens, Math.ceil(mindestens / SCHRITT) * SCHRITT);
}

/** Anderes Ende: Die erste Phase wird länger oder kürzer, alle weiteren verschieben sich und bleiben gleich lang. */
export function mitEnde(plan, ende) {
  const um = ende - plan.ende;
  return {
    ...plan,
    ende,
    phasen: plan.phasen.map((p, i) => ({ ...p, start: i ? p.start + um : p.start, ende: p.ende + um })),
    ansagen: plan.ansagen.map((a) => ({ ...a, zeit: a.zeit + um })), // gehören alle zu den verschobenen Zeiten
  };
}

/**
 * Der Plan für einen konkreten Abend: Wer früher startet, hat eine längere erste Phase.
 * Phasen, die beim Start schon vorbei waren, werden nicht nachgeholt.
 */
export function planAb(plan, startZeit) {
  if (startZeit >= plan.start) {
    const verpasst = (p) => p.wartet && p.ende <= startZeit;
    if (!plan.phasen.some(verpasst)) return plan;
    return { ...plan, phasen: plan.phasen.map((p) => (verpasst(p) ? { ...p, wartet: false } : p)) };
  }
  const [erste, ...rest] = plan.phasen;
  return { ...plan, start: startZeit, phasen: [{ ...erste, start: startZeit }, ...rest] };
}

/** Derselbe Ablauf, aber die erste Phase beginnt zu „startZeit“ (kann über Mitternacht hinausgehen). */
export function verschiebe(plan, startZeit) {
  const um = startZeit - plan.start;
  return {
    ...plan,
    start: plan.start + um,
    ende: plan.ende + um,
    spaetestens: plan.spaetestens + um,
    fenster: { ...plan.fenster, von: plan.fenster.von + um, bis: plan.fenster.bis + um },
    phasen: plan.phasen.map((p) => ({ ...p, start: p.start + um, ende: p.ende + um })),
    ansagen: plan.ansagen.map((a) => ({ ...a, zeit: a.zeit + um })),
  };
}

/**
 * Phase „index“ ist fertig: Die nächste beginnt sofort und dauert dafür länger (oder kürzer, wenn es spät geworden ist).
 * Alle Ansagen bis zu ihrem Beginn entfallen, die späteren bleiben.
 */
export function zieheVor(plan, index, jetzt) {
  if (index + 1 >= plan.phasen.length) return plan;
  const phasen = plan.phasen.map((p, i) =>
    i <= index ? { ...p, start: Math.min(p.start, jetzt), ende: i < index ? Math.min(p.ende, jetzt) : jetzt, wartet: false } : i === index + 1 ? { ...p, start: jetzt } : p);
  return { ...plan, phasen, ansagen: plan.ansagen.filter((a) => a.phase > index + 1 || (a.phase === index + 1 && a.art === "zuSpaet")) };
}

/**
 * Aktuelle Phase. Sind in einer wartenden Phase noch Aufgaben offen, bleibt sie über ihr Ende
 * hinaus aktiv, mit den überzogenen Sekunden. Nach der letzten Phase ist der Ablauf „vorbei“.
 */
export function zustand(plan, jetzt) {
  const index = plan.phasen.findIndex((p) => jetzt < p.ende || p.wartet);
  if (index < 0) return { index: plan.phasen.length - 1, ueberzogen: null, vorbei: true };
  const { ende } = plan.phasen[index];
  return { index, ueberzogen: jetzt >= ende ? jetzt - ende : null, vorbei: false };
}

/** Überzogene Zeit als Minuten:Sekunden, z. B. "2:05" */
export function formatDauer(sek) {
  return `${Math.floor(sek / 60)}:${String(Math.floor(sek % 60)).padStart(2, "0")}`;
}

/**
 * Ansagen, die seit dem letzten Takt fällig wurden. War das Handy zwischendurch
 * gesperrt, werden veraltete Ansagen verschluckt, die aktuelle Phase aber nachgeholt.
 */
export function faelligeAnsagen(plan, zuletzt, jetzt) {
  const { index, ueberzogen, vorbei } = zustand(plan, jetzt);
  if (vorbei) return [];
  return plan.ansagen.filter((a) => {
    if (a.zeit <= zuletzt || a.zeit > jetzt) return false;
    if (a.art === "jetzt") return a.phase === index && ueberzogen === null;
    if (a.art === "zuSpaet") return a.phase === index;
    return jetzt - a.zeit <= 45;
  });
}
