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
 *   relais.ts planwarten <lauf> <fall>       (Variante «plan») wartet, bis der Auftrag für den Fragenplan bereitliegt
 *   relais.ts plan <lauf> <fall>   < Text    (Variante «plan») nimmt den Fragenplan entgegen
 *   relais.ts gabel <lauf> <fall>            verzweigt ein Kennenlernen beim Inserat: übernimmt den Stand aus dem Lauf «quelle»
 *                                            und schreibt coach-weiter.md und schueler-weiter.md (Variante «plan»: zuerst den
 *                                            Auftrag für den Plan, nach «plan» nochmals aufrufen)
 *
 * Einstellungen pro Lauf als kleine Dateien in $LOOP_DIR/<lauf>/:
 *   seed      Zahl: Der Code würfelt pro Schülerantwort das Verhalten (kurz, weiss nicht, ausweichend …) nach den
 *             Gewichten im Fall («verhalten»). Gleicher Seed = gleiche Folge in allen Varianten. Ohne Datei kein Würfeln.
 *   variante  basis (Standard) | auswerten (Coach schätzt zuerst die Antwort ein, schreibt die Nachricht zuletzt)
 *             | plan (Opus schreibt beim Inserat einen Fragenplan, der Coach arbeitet ihn ab)
 *   halt      inserat: Das Gespräch endet, sobald das Inserat eingefügt ist (nur Kennenlernen, als Quelle für «gabel»).
 *   quelle    Name des Laufs, dessen Kennenlernen «gabel» fortsetzt. So unterscheiden sich zwei Varianten nur im zweiten Teil.
 * Beim Inserat wird der Stand immer auch als stand-inserat.json abgelegt.
 * Läufe liegen in $LOOP_DIR (Standard /tmp/loop). Prompts werden aus <aktueller Ordner>/prompts gelesen.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { anfrageBauen } from "../../lib/coach";
import { beurteilungLesen, chatFuerBrief, nachbessernAnfrage, planLesen, schlankAnfrage } from "../../lib/brief";
import { lueckenLesen, lueckenUnterlagen, rueckfragenHinweis } from "../../lib/luecken";
import { findeSchueler, type Testschueler } from "../../lib/daten";
import { schuelerAnfrage } from "../../lib/schuelerKi";
import { aenderungenAnwenden, checklisteAnwenden, profilPruefen } from "../../lib/profil";
import { Antwort, leeresProfil, szeneVollstaendig, type Checkliste, type Nachricht, type Phase, type Profil, type Story } from "../../lib/schema";

type Fall = { id: string; gruppe: string; schueler?: Testschueler; inserat: string; leben: string; verhalten?: Record<string, number> };
type Stand = { msgs: Nachricht[]; profil: Profil; check: Checkliste; phase: Phase; story: Story | null; ins: string; fehlt: string[]; sugg: string[]; fehlversuche: number; ende: boolean; modi?: Record<string, string>; gekuerzt?: number; zuege?: unknown[] };
const MAX = 45;

const hier = dirname(fileURLToPath(import.meta.url));
const [befehl, lauf, id] = process.argv.slice(2);
const fall = (JSON.parse(readFileSync(join(hier, "faelle.json"), "utf8")) as Fall[]).find((f) => f.id === id);
if (!fall || !lauf) throw new Error("Aufruf: relais.ts <befehl> <lauf> <fall>");
const s = fall.schueler ?? findeSchueler(id)!;
const laufDir = join(process.env.LOOP_DIR ?? "/tmp/loop", lauf);
const dir = join(laufDir, id);
const einstellung = (name: string, standard: string) => (existsSync(join(laufDir, name)) ? readFileSync(join(laufDir, name), "utf8").trim() : standard);
const variante = einstellung("variante", "basis");
const seed = einstellung("seed", "");
const halt = einstellung("halt", "");
const quelle = einstellung("quelle", "");

/* ---------- Schülerverhalten per Code ---------- */

/** Vorgaben pro Antwort. «max» setzt der Code durch: Längere Antworten werden abgeschnitten. */
const MODI: Record<string, { max: number; text: string }> = {
  normal: { max: 25, text: "Antworte normal: ein bis zwei kurze Sätze, höchstens 25 Wörter, höchstens eine neue Einzelheit." },
  kurz: { max: 6, text: "Antworte diesmal ganz kurz: höchstens 6 Wörter. Passt eine Einzelheit zur Frage, nennst du sie nur als Stichwort." },
  weissnicht: { max: 8, text: "Diesmal fällt dir nichts ein oder du weisst es nicht. Sag das in höchstens 8 Wörtern und nenn keine neue Einzelheit, auch wenn du eine hättest." },
  ausweichend: { max: 15, text: "Weich diesmal aus: Antworte auf etwas Benachbartes oder lenk ab (höchstens 15 Wörter), ohne neue Einzelheit aus deinem Leben." },
  schwach: { max: 15, text: "Gib diesmal eine bequeme, schwache Antwort oder Begründung (höchstens 15 Wörter), etwa wegen Kollegen, Eltern oder «einfach so», ohne Einzelheit." },
  daneben: { max: 18, text: "Du liest die Nachricht diesmal nur flüchtig und antwortest auf etwas anderes, als gefragt war, oder nur auf einen Nebenpunkt (höchstens 18 Wörter)." },
  plaudern: { max: 60, text: "Diesmal schreibst du viel (40 bis 60 Wörter), vor allem Nebensächliches, das dir gerade einfällt (Kollegen, Wochenende, was heute war; das darfst du erfinden). Höchstens eine Einzelheit, die zur Frage passt, beiläufig und ohne Ausgang." },
  floskel: { max: 22, text: "Antworte diesmal mit einem schönen allgemeinen Satz über dich, wie man ihn in Bewerbungen liest (zuverlässig, teamfähig, motiviert …), ohne Beispiel und ohne Einzelheit (höchstens 22 Wörter)." },
};
const STANDARD_VERHALTEN: Record<string, number> = { normal: 55, kurz: 25, weissnicht: 8, ausweichend: 7, schwach: 5 };

/** Fester Zufall aus Text (FNV-1a, dann ein Mischschritt): gleiche Runde, gleicher Seed, gleiches Ergebnis. */
function zufall(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  let t = (h + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Verhalten für die n-te Schülernachricht, null ohne Seed. Die erste Antwort ist immer normal. */
function modus(n: number): string | null {
  if (!seed) return null;
  if (n === 1) return "normal";
  const v = fall!.verhalten ?? STANDARD_VERHALTEN;
  let r = zufall(`${id}:${n}:${seed}`) * Object.values(v).reduce((a, b) => a + b, 0);
  for (const [k, w] of Object.entries(v)) if ((r -= w) < 0) return k;
  return "normal";
}
const vorgabe = (n: number) => {
  const m = modus(n);
  return m
    ? `\n\nVORGABE DES TESTLEITERS FÜR DEINE NÄCHSTE ANTWORT (der Coach sieht sie nicht; sie geht allen anderen Regeln vor): ${MODI[m].text}\n` +
        "Ausnahme: Bittet der Coach nur um ein Ja oder Nein (eine Bestätigung), antwortest du kurz mit ja, nein oder einer Korrektur."
    : "";
};

/* ---------- Varianten des Coachs ---------- */

type Schema = { properties: Record<string, unknown>; required?: string[] } & Record<string, unknown>;
/** Variante «auswerten»: zuerst die Einschätzung der Schülerantwort, die Nachricht ganz am Schluss. */
function schemaFuerVariante(schema: Schema): Schema {
  if (variante !== "auswerten") return schema;
  const einschaetzung = {
    type: "object",
    description: "ZUERST ausfüllen, bevor du irgendetwas anderes schreibst: deine Einschätzung der letzten Schülernachricht",
    properties: {
      antwort: { type: "string", enum: ["noch_keine", "konkret", "vage", "ueberraschend", "ausweichend", "weiss_nicht", "floskel", "am_thema_vorbei", "nur_bestaetigung"], description: "wie die letzte Schülernachricht war" },
      neu: { type: "string", maxLength: 200, description: "was der Schüler darin Neues und für den Brief Brauchbares gesagt hat (leer, wenn nichts)" },
      luecke: { type: "string", maxLength: 200, description: "die eine Sache, die für einen guten Brief jetzt am meisten fehlt, bestimmt benannt" },
      zug: { type: "string", enum: ["nachhaken", "beispiele_geben", "anders_fragen", "naechstes_thema", "abschliessen"], description: "dein nächster Zug" },
    },
    required: ["antwort", "neu", "luecke", "zug"],
  };
  const folge = ["aenderungen", "checkliste", "story", "fuer_brief_fehlt", "verlauf", "phase", "nachricht", "vorschlaege", "mehrfach"];
  const rest = Object.keys(schema.properties).filter((k) => !folge.includes(k));
  return { ...schema, properties: Object.fromEntries([["einschaetzung", einschaetzung], ...[...folge, ...rest].map((k) => [k, schema.properties[k]])]), required: ["einschaetzung", ...(schema.required ?? [])] };
}
const ZUSATZ_AUSWERTEN =
  "\n---\nREIHENFOLGE DER FELDER (verbindlich): Füll das JSON genau in der Reihenfolge des Schemas aus. Zuerst «einschaetzung»: Wie war die letzte Antwort des Schülers, was war daran neu, " +
  "welche eine Sache fehlt für den Brief jetzt am meisten, was ist dein nächster Zug? Dann Profil («aenderungen»), «checkliste», «story» und «fuer_brief_fehlt». " +
  "Erst ganz am Schluss schreibst du «nachricht»: Sie setzt genau deinen Zug um und zielt auf die genannte Lücke. Vor der allerersten Nachricht ist «antwort» = «noch_keine».\n";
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
  const schema = schemaFuerVariante((a.tools![0] as { input_schema: Schema }).input_schema);
  writeFileSync(
    join(dir, "coach.md"),
    `${texte(a.system)}\n\n---\nSCHEMA DES WERKZEUGS «antworten» (JSON):\n${JSON.stringify(schema)}\n${variante === "auswerten" ? ZUSATZ_AUSWERTEN : ""}\n---\n${texte(a.messages[0].content)}\n`,
  );
  const p = schuelerAnfrage(s, [], []);
  writeFileSync(
    join(dir, "schueler.md"),
    `${p.system as string}\n\nDEIN LEBEN (das hast du wirklich erlebt; nur du weisst es, der Coach nicht):\n${fall!.leben}\n\n` +
      "So gehst du damit um: Erzähl davon nie von dir aus und nie mehrere Dinge auf einmal. Erwähnt der Coach etwas Passendes, deute es zuerst nur knapp an («ja einmal beim schnuppern»). " +
      "Die Einzelheiten gibst du erst, wenn er danach fragt, und dann nur die gefragte. Bei allgemeinen Fragen («was sind deine stärken») antwortest du allgemein oder weisst nichts. " +
      "Was nicht hier, im Lebenslauf oder im Zeugnis steht, hast du nicht erlebt: Dann sagst du «weiss nid» oder «nei». Erfinde keine neuen Erlebnisse. " +
      "Wird es dir zu lang oder fragt er zum dritten Mal nach demselben, darfst du genervt sein.\n" +
      (seed
        ? "\nZu jeder Nachricht des Coachs bekommst du eine VORGABE DES TESTLEITERS für deine nächste Antwort. Halte sie genau ein, auch die Wortzahl. " +
          "Was du wegen einer Vorgabe nicht gesagt hast, darfst du später sagen, wenn der Coach nochmals danach fragt und die Vorgabe es dann zulässt.\n"
        : ""),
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
  const zug = (json as { einschaetzung?: unknown }).einschaetzung;
  if (zug) x.zuege = [...(x.zuege ?? []), zug];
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
    writeFileSync(join(dir, "stand-inserat.json"), JSON.stringify(x, null, 1));
    if (halt === "inserat") {
      x.ende = true;
      schreiben(x);
      return console.log("ENDE: Das Kennenlernen ist abgeschlossen. Du bist fertig.");
    }
    const plan = variante === "plan" ? await planHolen(x) : "";
    return console.log(`Schüler (Nachricht ${n}): (Inserat eingefügt)\n\nINSERAT: ${x.ins}\n\nAKTUELLE PHASE: B\nHINWEIS: Der Schüler hat das Inserat eingefügt. Starte Phase B.${plan}`);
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
    const n = x.msgs.filter((m) => m.r === "s").length + 1;
    const m = modus(n);
    let text = t.slice(0, 1000);
    if (m) {
      // Der Code setzt die Wortgrenze durch (mit etwas Spiel), damit das Verhalten nicht vom Modell abhängt.
      const w = text.split(/\s+/);
      if (w.length > Math.ceil(MODI[m].max * 1.25)) {
        text = w.slice(0, MODI[m].max).join(" ");
        x.gekuerzt = (x.gekuerzt ?? 0) + 1;
      }
      x.modi = { ...(x.modi ?? {}), [n]: m };
    }
    x.msgs.push({ r: "s", t: text, n });
    schreiben(x);
  }
  const y = await warten("c");
  if (!y || y.ende) return console.log("ENDE: Das Gespräch ist fertig. Beende dich.");
  console.log(`Coach: ${y.msgs.at(-1)!.t}${y.sugg.length ? `\n\nAntippvorschläge: ${y.sugg.join(" | ")}` : ""}${vorgabe(y.msgs.filter((m) => m.r === "s").length + 1)}`);
}

/* ---------- Variante «plan»: Opus schreibt beim Inserat einen Fragenplan ---------- */

function planAuftragSchreiben(x: Stand) {
  writeFileSync(
    join(dir, "plan-auftrag.md"),
    `${readFileSync(join(hier, "fragenplan.md"), "utf8").trim()}\n\n===== UNTERLAGEN =====\n\nLEBENSLAUF:\n${s.lebenslauf}\n\nZEUGNIS:\n${s.zeugnis}\n\nINSERAT:\n${x.ins}\n\n` +
      `KENNENLERNEN (bisheriges Gespräch):\n${chatFuerBrief(x.msgs)}\n`,
  );
}

/** Der Plan, so wie ihn der Coach bekommt (leer, wenn keiner da ist). */
function planText(): string {
  const f = join(dir, "plan.md");
  if (!existsSync(f)) return "";
  return (
    "\n\nFRAGENPLAN (eine erfahrene Kollegin hat ihn für dieses Inserat und diesen Schüler geschrieben; arbeite ihn in Phase B der Reihe nach ab und weich ab, " +
    `wenn der Schüler etwas Besseres bringt; alle Regeln deiner Anweisung gelten weiter):\n${readFileSync(f, "utf8").trim()}`
  );
}

/** Schreibt den Auftrag für den Fragenplan und wartet bis zu 6 Minuten auf plan.md. Ohne Plan geht das Gespräch normal weiter. */
async function planHolen(x: Stand): Promise<string> {
  planAuftragSchreiben(x);
  const f = join(dir, "plan.md");
  for (let i = 0; i < 720 && !existsSync(f); i++) await pause(500);
  return planText();
}

/**
 * Verzweigt ein Kennenlernen beim Inserat: Der Stand kommt aus dem Lauf «quelle», Coach und Schüler setzen von dort fort.
 * Der Coach bekommt dieselbe Anfrage wie in der App (Verlauf, Profil, Checkliste, Story, Inserat), in der Variante «plan» mit dem Fragenplan.
 */
function gabel() {
  if (!quelle) return console.log("FEHLER: Im Lauf fehlt die Datei «quelle» (Name des Laufs mit dem Kennenlernen).");
  const von = join(process.env.LOOP_DIR ?? "/tmp/loop", quelle, id!);
  const f = join(von, "stand-inserat.json");
  if (!existsSync(f)) return console.log(`FEHLER: ${f} fehlt (das Kennenlernen ist nicht bis zum Inserat gekommen).`);
  const x = JSON.parse(readFileSync(f, "utf8")) as Stand;
  mkdirSync(dir, { recursive: true });
  if (variante === "plan" && !existsSync(join(dir, "plan.md"))) {
    planAuftragSchreiben(x);
    return console.log(`PLAN FEHLT: ${join(dir, "plan-auftrag.md")}`);
  }
  x.ende = false;
  x.phase = "B";
  schreiben(x);
  const hinweis = `Der Schüler hat das Inserat eingefügt. Starte Phase B.${planText()}`;
  const a = anfrageBauen({ schueler: s, msgs: x.msgs, profil: x.profil, check: x.check, phase: "B", inserat: x.ins, story: x.story, hinweis });
  const schema = (a.tools![0] as { input_schema: unknown }).input_schema;
  writeFileSync(join(dir, "coach-weiter.md"), `${texte(a.system)}\n\n---\nSCHEMA DES WERKZEUGS «antworten» (JSON):\n${JSON.stringify(schema)}\n\n---\n${texte(a.messages[0].content)}\n`);
  const verlauf = x.msgs.map((n) => (n.r === "c" ? `Coach: ${n.t}` : `Du: ${n.t}`)).join("\n");
  writeFileSync(join(dir, "schueler-weiter.md"), `${readFileSync(join(von, "schueler.md"), "utf8")}\nDAS GESPRÄCH BISHER (das hast du alles schon geschrieben, bleib dabei und widersprich dir nicht):\n${verlauf}\n`);
  console.log("GABEL");
}

async function planwarten() {
  for (let i = 0; i < 1080; i++) {
    if (existsSync(join(dir, "plan-auftrag.md"))) return console.log(`AUFTRAG: ${join(dir, "plan-auftrag.md")}`);
    if (existsSync(datei) && lesen().ende) return console.log("ENDE: Das Gespräch ist ohne Inserat zu Ende gegangen. Beende dich.");
    await pause(500);
  }
  console.log("NOCH NICHT: Ruf den Befehl nochmals auf.");
}

function planSchreiben() {
  const t = stdin();
  if (t.length < 80) return console.log("FEHLER: Der Plan ist leer oder zu kurz. Nochmals senden.");
  writeFileSync(join(dir, "plan.md"), t);
  console.log("OK: Plan gespeichert. Du bist fertig.");
}

const auftrag = (x: Stand) => ({ schueler: s, profil: x.profil, inserat: x.ins, story: x.story, msgs: x.msgs, plan: true, fehlt: x.fehlt });

/** Rückfragen des Briefschreibers: Auftrag an Opus, vor dem Schreiben die grössten Lücken zu nennen. */
function luecken() {
  const x = lesen();
  writeFileSync(
    join(dir, "luecken-auftrag.md"),
    // Derselbe Auftrag wie in der App (lib/luecken.ts, prompts/luecken.md), hier als eine Datei für den Agenten.
    `${readFileSync(join(process.cwd(), "prompts", "luecken.md"), "utf8").trim()}\n\n===== UNTERLAGEN =====\n\n` +
      lueckenUnterlagen({ schueler: s, inserat: x.ins, msgs: x.msgs, story: x.story, fehlt: x.fehlt }),
  );
}

/** Setzt das Gespräch mit den Rückfragen fort: Die Schlussnachricht des Coachs fällt weg, er bekommt die Lücken als Hinweis. */
function weiter() {
  const x = lesen();
  const f = join(dir, "luecken-roh.txt");
  const m = lueckenLesen(existsSync(f) ? readFileSync(f, "utf8") : "");
  if (!m) return console.log("KEINE");
  if (x.msgs.at(-1)?.r === "c") x.msgs.pop();
  x.ende = false;
  x.phase = "B";
  schreiben(x);
  const hinweis = rueckfragenHinweis(m);
  const a = anfrageBauen({ schueler: s, msgs: x.msgs, profil: x.profil, check: x.check, phase: "B", inserat: x.ins, story: x.story, hinweis });
  const schema = (a.tools![0] as { input_schema: unknown }).input_schema;
  writeFileSync(join(dir, "coach-weiter.md"), `${texte(a.system)}\n\n---\nSCHEMA DES WERKZEUGS «antworten» (JSON):\n${JSON.stringify(schema)}\n\n---\n${texte(a.messages[0].content)}\n`);
  const verlauf = x.msgs.map((n) => (n.r === "c" ? `Coach: ${n.t}` : `Du: ${n.t}`)).join("\n");
  writeFileSync(join(dir, "schueler-weiter.md"), `${readFileSync(join(dir, "schueler.md"), "utf8")}\nDAS GESPRÄCH BISHER (das hast du alles schon geschrieben, bleib dabei und widersprich dir nicht):\n${verlauf}\n`);
  console.log("WEITER");
}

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

const tun: Record<string, () => unknown> = { start, coach, schueler, luecken, weiter, brief, feilen, lesen: auswerten, planwarten, plan: planSchreiben, gabel };
void Promise.resolve(tun[befehl]?.());
