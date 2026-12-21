/**
 * Automatischer Test mit Personas.
 * Eine zweite KI spielt einen Testschüler, der Coach führt mit ihm ein ganzes Gespräch.
 * Danach werden die Ziele aus dem Testplan gemessen.
 *
 * Aufruf:  npm run simulate -- luca inserat.txt
 *          (Testschüler: luca | sara | noah; inserat.txt = Text eines echten Inserats)
 * Braucht ANTHROPIC_API_KEY in der Umgebung (z. B. in .env.local).
 */
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { runde, MODELL } from "../lib/coach";
import { briefPruefen, briefSchreiben, briefZusammensetzen } from "../lib/brief";
import { briefAlsText } from "../lib/briefText";
import { findeSchueler } from "../lib/daten";
import { aenderungenAnwenden, checklisteAnwenden, profilPruefen } from "../lib/profil";
import { leeresProfil, THEMEN, type Checkliste, type Nachricht, type Phase, type Story } from "../lib/schema";

if (existsSync(".env.local")) {
  for (const z of readFileSync(".env.local", "utf8").split("\n")) {
    const m = z.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const pid = process.argv[2] ?? "luca";
const inseratDatei = process.argv[3];
const MAX_RUNDEN = 45;

const schueler = findeSchueler(pid);
if (!schueler) throw new Error("Unbekannter Testschüler. Möglich: luca, sara, noah");
if (!inseratDatei || !existsSync(inseratDatei)) throw new Error("Bitte eine Textdatei mit dem Inserat angeben: npm run simulate -- noah inserat.txt");
const inserat = { label: inseratDatei, text: readFileSync(inseratDatei, "utf8").trim() };

const client = new Anthropic();

async function schuelerAntwort(msgs: Nachricht[], vorschlaege: string[]): Promise<string> {
  const verlauf = msgs.map((m) => (m.r === "c" ? `Coach: ${m.t}` : `Du: ${m.t}`)).join("\n");
  const res = await client.messages.create({
    model: MODELL,
    max_tokens: 200,
    system:
      `Du spielst einen Schweizer Sekundarschüler in einem Test. ${schueler!.rolle}\n` +
      `Dein Lebenslauf:\n${schueler!.lebenslauf}\nDein Zeugnis:\n${schueler!.zeugnis}\n` +
      "Erfinde passende, realistische Details zu deinem Alltag, bleib dabei aber bei deiner Rolle. " +
      "Schreib wie ein 14-Jähriger am Handy: kurz, locker, manchmal in Mundart. Antworte nur mit deiner Nachricht.",
    messages: [
      {
        role: "user",
        content: `${verlauf}\n\n${vorschlaege.length ? `Antippvorschläge: ${vorschlaege.join(" | ")}\n` : ""}Deine nächste Nachricht:`,
      },
    ],
  });
  const b = res.content.find((x) => x.type === "text");
  return b && "text" in b ? b.text.trim() : "weiss nicht";
}

async function main() {
  let msgs: Nachricht[] = [];
  let profil = leeresProfil();
  let check: Checkliste = {};
  let phase = "A" as Phase;
  let story: Story | null = null;
  let ins = "";
  let vorschlaege: string[] = [];
  let kosten = 0;
  let cacheRead = 0;
  let inputTotal = 0;
  let hinweis: string | undefined;
  const t0 = Date.now();

  for (let i = 0; i < MAX_RUNDEN && phase !== "fertig"; i++) {
    const { antwort, verbrauch } = await runde({ schueler: schueler!, msgs, profil, check, phase, inserat: ins, hinweis, story }, client);
    story = antwort.story ?? story;
    hinweis = undefined;
    kosten += verbrauch.kostenUsd;
    cacheRead += verbrauch.cacheRead;
    inputTotal += verbrauch.input + verbrauch.cacheRead + verbrauch.cacheWrite;
    profil = aenderungenAnwenden(profil, antwort.aenderungen).profil;
    check = checklisteAnwenden(check, antwort.checkliste);
    phase = antwort.phase;
    vorschlaege = antwort.vorschlaege;
    msgs = [...msgs, { r: "c", t: antwort.nachricht }];
    console.log(`\nCoach: ${antwort.nachricht}${vorschlaege.length ? `\n   [${vorschlaege.join(" | ")}]` : ""}`);
    if (phase === "fertig") break;

    const n = msgs.filter((m) => m.r === "s").length + 1;
    if (phase === "inserat") {
      ins = inserat!.text;
      phase = "B";
      hinweis = "Der Schüler hat das Inserat eingefügt. Starte Phase B.";
      msgs = [...msgs, { r: "s", t: "(Inserat eingefügt)", n }];
      console.log("Schüler: (Inserat eingefügt)");
      continue;
    }
    const t = await schuelerAntwort(msgs, vorschlaege);
    msgs = [...msgs, { r: "s", t, n }];
    console.log(`Schüler: ${t}`);
  }

  const pruefung = profilPruefen(profil, msgs, schueler!);

  // Bewerbung schreiben, wenn das Gespräch abgeschlossen ist
  let briefBericht: Record<string, unknown> | null = null;
  let briefText = "";
  if (phase === "fertig" && ins) {
    const { antwort, entwurf, verbrauch } = await briefSchreiben({ schueler: schueler!, profil, inserat: ins, story }, client);
    kosten += verbrauch.kostenUsd;
    const brief = briefZusammensetzen(antwort.brief, schueler!, 1);
    const bp = briefPruefen(antwort.brief, profil, pruefung);
    briefText = briefAlsText(brief);
    console.log("\n=== Bewerbung ===\n" + briefText);
    briefBericht = {
      woerter: bp.woerter,
      absaetzeBelegt: `${bp.absaetze.filter((a) => a.status === "belegt").length} von ${bp.absaetze.length}`,
      absaetzeMitProblem: bp.absaetze.map((a, i) => ({ absatz: i + 1, ...a })).filter((a) => a.status !== "belegt" && a.status !== "ohne Beleg"),
      floskeln: bp.floskeln,
      vermuteteStaerken: bp.vermuteteStaerken,
      auswahl: antwort.brief.auswahl,
      umformuliert: antwort.brief.umformuliert,
      entwurfVorPruefung: entwurf,
      belegeAusserhalbAuswahl: bp.ausserhalbAuswahl,
      hinweise: antwort.brief.hinweise,
    };
  }
  const ungeprueft = Object.entries(pruefung).filter(([, v]) => v === "ungeprüft");
  const belegt = THEMEN.filter(([id]) => check[id] === "belegt").length;
  const runden = msgs.filter((m) => m.r === "s").length;
  const geschichten = profil.staerken.filter((s) => pruefung[`staerken:${s.id}`] === "geprüft" && /^\d+$/.test(s.quelle)).length;

  const bericht = {
    testschueler: schueler!.name,
    inserat: inserat!.label,
    modell: MODELL,
    fertig: phase === "fertig",
    runden,
    dauerSekunden: Math.round((Date.now() - t0) / 1000),
    themenBelegt: `${belegt} von 13`,
    staerkenMitGeprueftemBeleg: geschichten,
    ungepruefteEintraege: ungeprueft.map(([k]) => k),
    anteilAusCache: inputTotal ? Math.round((cacheRead / inputTotal) * 100) + " %" : "0 %",
    kostenUsd: Number(kosten.toFixed(3)),
    bewerbung: briefBericht,
    ziele: {
      "mindestens 3 Geschichten": geschichten >= 3,
      "null erfundene Einträge": ungeprueft.length === 0,
      "Gespräch abgeschlossen": phase === "fertig",
      ...(briefBericht ? { "Brief 150 bis 230 Wörter": (briefBericht.woerter as number) >= 150 && (briefBericht.woerter as number) <= 230, "keine vermuteten Stärken im Brief": !(briefBericht.vermuteteStaerken as string[]).length } : {}),
    },
  };
  console.log("\n=== Bericht ===\n" + JSON.stringify(bericht, null, 2));
  const datei = `simulation-${pid}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
  writeFileSync(datei, JSON.stringify({ bericht, profil, check, msgs, briefText }, null, 2));
  console.log(`Gespeichert: ${datei}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
