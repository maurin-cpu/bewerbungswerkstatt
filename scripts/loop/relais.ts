/**
 * Optimierungs-Loop ohne API-Schlüssel: Coach und Schüler sind zwei getrennte Agenten, dieses Skript
 * gibt die Nachrichten weiter. Prompts, Schema, Profil, Belegprüfung und Brief-Auftrag kommen aus lib/.
 *
 *   relais.ts start <lauf> <fall>            legt den Lauf an, schreibt coach.md und schueler.md
 *   relais.ts coach <lauf> <fall>   < JSON    Coach antwortet; wartet auf die nächste Schülernachricht
 *   relais.ts schueler <lauf> <fall> [< Text] Schüler antwortet (leer = nur warten); wartet auf den Coach
 *   relais.ts brief <lauf> <fall>            schreibt brief-auftrag.md für Opus
 *   relais.ts feilen <lauf> <fall>           schreibt feilen-auftrag.md (zweiter Blick auf den fertigen Brief)
 *   relais.ts lesen <lauf> <fall>            liest brief-roh.txt, schreibt brief.txt und bericht.json
 * Läufe liegen in $LOOP_DIR (Standard /tmp/loop). Prompts werden aus <aktueller Ordner>/prompts gelesen.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { anfrageBauen } from "../../lib/coach";
import { beurteilungLesen, nachbessernAnfrage, planLesen, schlankAnfrage } from "../../lib/brief";
import { findeSchueler, type Testschueler } from "../../lib/daten";
import { schuelerAnfrage } from "../../lib/schuelerKi";
import { aenderungenAnwenden, checklisteAnwenden, profilPruefen } from "../../lib/profil";
import { Antwort, leeresProfil, szeneVollstaendig, type Checkliste, type Nachricht, type Phase, type Profil, type Story } from "../../lib/schema";

type Fall = { id: string; gruppe: string; schueler?: Testschueler; inserat: string; leben: string };
type Stand = { msgs: Nachricht[]; profil: Profil; check: Checkliste; phase: Phase; story: Story | null; ins: string; fehlt: string[]; sugg: string[]; fehlversuche: number; ende: boolean };
const MAX = 45;

const hier = dirname(fileURLToPath(import.meta.url));
const [befehl, lauf, id] = process.argv.slice(2);
const fall = (JSON.parse(readFileSync(join(hier, "faelle.json"), "utf8")) as Fall[]).find((f) => f.id === id);
if (!fall || !lauf) throw new Error("Aufruf: relais.ts <befehl> <lauf> <fall>");
const s = fall.schueler ?? findeSchueler(id)!;
const dir = join(process.env.LOOP_DIR ?? "/tmp/loop", lauf, id);
const datei = join(dir, "stand.json");
const lesen = () => JSON.parse(readFileSync(datei, "utf8")) as Stand;
const schreiben = (x: Stand) => {
  writeFileSync(datei + ".neu", JSON.stringify(x, null, 1));
  renameSync(datei + ".neu", datei);
};
const stdin = () => (process.stdin.isTTY ? "" : readFileSync(0, "utf8").trim());
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const texte = (c: unknown): string => (typeof c === "string" ? c : (c as { text: string }[]).map((b) => b.text).join("\n\n"));

/** Wartet, bis die andere Seite dran war (höchstens 9 Minuten). */
async function warten(auf: "c" | "s"): Promise<Stand | null> {
  for (let i = 0; i < 1080; i++) {
    const x = lesen();
    if (x.ende || x.msgs.at(-1)?.r === auf) return x;
    await pause(500);
  }
  return null;
}

function start() {
  mkdirSync(dir, { recursive: true });
  const leer: Stand = { msgs: [], profil: leeresProfil(), check: {}, phase: "A", story: null, ins: "", fehlt: [], sugg: [], fehlversuche: 0, ende: false };
  schreiben(leer);
  const a = anfrageBauen({ schueler: s, msgs: [], profil: leer.profil, check: {}, phase: "A", inserat: "", story: null });
  const schema = (a.tools![0] as { input_schema: unknown }).input_schema;
  writeFileSync(join(dir, "coach.md"), `${texte(a.system)}\n\n---\nSCHEMA DES WERKZEUGS «antworten» (JSON):\n${JSON.stringify(schema)}\n\n---\n${texte(a.messages[0].content)}\n`);
  const p = schuelerAnfrage(s, [], []);
  writeFileSync(
    join(dir, "schueler.md"),
    `${p.system as string}\n\nDEIN LEBEN (das hast du wirklich erlebt; nur du weisst es, der Coach nicht):\n${fall!.leben}\n\n` +
      "So gehst du damit um: Erzähl davon nie von dir aus und nie mehrere Dinge auf einmal. Erwähnt der Coach etwas Passendes, deute es zuerst nur knapp an («ja einmal beim schnuppern»). " +
      "Die Einzelheiten gibst du erst, wenn er danach fragt, und dann nur die gefragte. Bei allgemeinen Fragen («was sind deine stärken») antwortest du allgemein oder weisst nichts. " +
      "Was nicht hier, im Lebenslauf oder im Zeugnis steht, hast du nicht erlebt: Dann sagst du «weiss nid» oder «nei». Erfinde keine neuen Erlebnisse. " +
      "Wird es dir zu lang oder fragt er zum dritten Mal nach demselben, darfst du genervt sein.\n",
  );
}

async function coach() {
  const x = lesen();
  const roh = stdin();
  let json: unknown;
  try {
    json = JSON.parse(roh);
  } catch (e) {
    return console.log(`FEHLER: kein gültiges JSON (${(e as Error).message}). Nochmals senden.`);
  }
  if (x.msgs.at(-1)?.r === "c") return console.log("FEHLER: Du hast schon geantwortet, der Schüler ist dran.");
  const ok = Antwort.safeParse(json);
  if (!ok.success) {
    x.fehlversuche++;
    schreiben(x);
    return console.log("Deine letzte Antwort passte nicht zum Schema: " + ok.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") + ". Bitte korrigieren.");
  }
  const a = ok.data;
  x.profil = aenderungenAnwenden(x.profil, a.aenderungen).profil;
  x.check = checklisteAnwenden(x.check, a.checkliste);
  x.story = a.story ?? x.story;
  x.fehlt = a.fuer_brief_fehlt;
  x.sugg = a.vorschlaege;
  x.phase = (a.phase === "B" || a.phase === "fertig") && !x.ins ? "inserat" : a.phase;
  x.msgs.push({ r: "c", t: a.nachricht });
  const n = x.msgs.filter((m) => m.r === "s").length + 1;
  if (x.phase === "fertig" || n > MAX) {
    x.ende = true;
    schreiben(x);
    return console.log("ENDE: Das Gespräch ist abgeschlossen. Du bist fertig.");
  }
  if (x.phase === "inserat") {
    x.ins = fall!.inserat;
    x.phase = "B";
    x.msgs.push({ r: "s", t: "(Inserat eingefügt)", n });
    schreiben(x);
    return console.log(`Schüler (Nachricht ${n}): (Inserat eingefügt)\n\nINSERAT: ${x.ins}\n\nAKTUELLE PHASE: B\nHINWEIS: Der Schüler hat das Inserat eingefügt. Starte Phase B.`);
  }
  schreiben(x);
  const y = await warten("s");
  if (!y) return console.log("ZEIT ABGELAUFEN: Der Schüler hat nicht geantwortet. Beende dich.");
  const m = y.msgs.at(-1)!;
  console.log(`Schüler (Nachricht ${m.n}): ${m.t}\n\nAKTUELLE PHASE: ${y.phase}`);
}

async function schueler() {
  const t = stdin();
  const x = lesen();
  if (t) {
    if (x.msgs.at(-1)?.r !== "c") return console.log("FEHLER: Der Coach ist dran.");
    x.msgs.push({ r: "s", t: t.slice(0, 1000), n: x.msgs.filter((m) => m.r === "s").length + 1 });
    schreiben(x);
  }
  const y = await warten("c");
  if (!y || y.ende) return console.log("ENDE: Das Gespräch ist fertig. Beende dich.");
  console.log(`Coach: ${y.msgs.at(-1)!.t}${y.sugg.length ? `\n\nAntippvorschläge: ${y.sugg.join(" | ")}` : ""}`);
}

const auftrag = (x: Stand) => ({ schueler: s, profil: x.profil, inserat: x.ins, story: x.story, msgs: x.msgs, plan: true, fehlt: x.fehlt });

function brief() {
  const a = schlankAnfrage(auftrag(lesen()));
  writeFileSync(join(dir, "brief-auftrag.md"), `${texte(a.system)}\n\n===== AUFTRAG =====\n\n${texte(a.messages[0].content)}\n`);
}

function feilen() {
  const b = planLesen(readFileSync(join(dir, "brief-roh.txt"), "utf8")).brief;
  const x = lesen();
  const a = nachbessernAnfrage({ ...auftrag(x), brief: { betreff: b.betreff, anrede: b.anrede, absaetze: b.absaetze.map((text) => ({ text, belege: [] })) } }, "feilen.md");
  writeFileSync(join(dir, "feilen-auftrag.md"), `${a.system as string}\n\n===== UNTERLAGEN UND BRIEF =====\n\n${texte(a.messages[0].content)}\n`);
}

function auswerten() {
  const x = lesen();
  const f = join(dir, "brief-roh.txt");
  const roh = existsSync(f) ? readFileSync(f, "utf8") : "";
  const gefeilt = join(dir, "feilen-roh.txt");
  const { plan, brief: erster } = planLesen(roh);
  const b = existsSync(gefeilt) ? beurteilungLesen(readFileSync(gefeilt, "utf8")).brief : erster;
  const text = `Betreff: ${b.betreff}\n\n${b.anrede}\n\n${b.absaetze.join("\n\n")}\n\nFreundliche Grüsse\n${s.name}\n`;
  writeFileSync(join(dir, "brief.txt"), text);
  const gespraech = x.msgs.map((m) => (m.r === "c" ? `Coach: ${m.t}` : `Schüler (N${m.n}): ${m.t}`)).join("\n\n");
  writeFileSync(join(dir, "gespraech.txt"), gespraech);
  const pr = profilPruefen(x.profil, x.msgs, s);
  const bericht = {
    fall: id, runden: x.msgs.filter((m) => m.r === "s").length, fertig: x.phase === "fertig", fehlversuche: x.fehlversuche,
    woerter: b.absaetze.join(" ").split(/\s+/).filter(Boolean).length, luecken: (text.match(/\[[^\]]+\]/g) ?? []),
    szenenVollstaendig: (x.story?.belege ?? []).filter((z) => szeneVollstaendig(z)).length, betrieb: szeneVollstaendig(x.story?.betrieb), motivation: szeneVollstaendig(x.story?.motivation),
    ungeprueft: Object.entries(pr).filter(([, v]) => v === "ungeprüft").map(([k]) => k), fehlt: x.fehlt,
    coachWoerter: Math.round(x.msgs.filter((m) => m.r === "c").reduce((n, m) => n + m.t.split(/\s+/).length, 0) / Math.max(1, x.msgs.filter((m) => m.r === "c").length)),
  };
  writeFileSync(join(dir, "bericht.json"), JSON.stringify({ ...bericht, plan }, null, 1));
  console.log(JSON.stringify(bericht));
}

const tun: Record<string, () => unknown> = { start, coach, schueler, brief, feilen, lesen: auswerten };
void Promise.resolve(tun[befehl]?.());
