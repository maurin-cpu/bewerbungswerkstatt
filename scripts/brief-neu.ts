/**
 * Schreibt den Brief zu einem gespeicherten Lauf neu, ohne das Gespräch zu wiederholen.
 * Chat, Profil, Story-Plan und Inserat kommen unverändert aus der Datei; neu ist nur, was die
 * Schreib-KI daraus macht. So lassen sich Änderungen an Prompts und Ablauf am gleichen Material vergleichen.
 *
 * Aufruf:  npm run brief -- data/laeufe/noah/<datei>.json [--n 3] [--name v2] [--chat an|aus] [--plan an|aus] [--zwei an|aus]
 *   --n     wie viele Briefe (gleichzeitig), um die Streuung zu sehen (Standard 1)
 *   --name  Kennzeichen für diese Fassung der Prompts, steht im Dateinamen des Ergebnisses
 *   --nachbessern an  danach beurteilt Opus den Brief und schreibt ihn neu (zweiter Durchgang)
 *   --chat, --plan  Testschalter; ohne Angabe so, wie der Brief im Lauf geschrieben wurde (laut Verlauf)
 *   --zwei          Testschalter «Zwei Fassungen, bessere wählen»; ohne Angabe wie im Lauf. Hat der Coach im Lauf
 *                   Rückfragen gestellt, bekommt der Schreibauftrag wie in der App den Zusatz dazu.
 * Ergebnis: data/laeufe/<Testschüler>/versuche/<Zeit>_<name>.json und der Brieftext in der Konsole.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { briefNachbessern, briefPruefen, briefSchreiben, briefZusammensetzen } from "../lib/brief";
import { briefAlsText } from "../lib/briefText";
import { findeSchueler, mitBeruf } from "../lib/daten";
import { profilBereinigen, profilPruefen } from "../lib/profil";
import type { Nachricht, Story } from "../lib/schema";

// Wie in simulate.ts: .env.local lesen, auch wenn die Variable in der Umgebung leer gesetzt ist.
if (existsSync(".env.local")) {
  for (const z of readFileSync(".env.local", "utf8").split("\n")) {
    const m = z.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

type Lauf = { testschueler: { id: string }; beruf: string | null; inserat: string; msgs: Nachricht[]; story: Story | null; fehlt?: string[]; profil: unknown; log?: string[]; rueckfragen?: { text: string } | null };

const args = process.argv.slice(2);
const datei = args.find((a) => a.endsWith(".json"));
const wert = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
if (!datei) throw new Error("Bitte einen gespeicherten Lauf angeben: npm run brief -- data/laeufe/noah/<datei>.json");

const lauf = JSON.parse(readFileSync(datei, "utf8")) as Lauf;
const gefunden = findeSchueler(lauf.testschueler.id);
if (!gefunden) throw new Error(`Unbekannter Testschüler: ${lauf.testschueler.id}`);
const schueler = mitBeruf(gefunden, lauf.beruf);
const profil = profilBereinigen(lauf.profil);

// Die Schalter stehen im Verlauf beim letzten geschriebenen Brief («Opus las den Chat mit», «mit Plan»).
const zuletzt = lauf.log?.find((l) => l.startsWith("Bewerbung Version")) ?? "";
const schalter = (name: string, imLauf: boolean) => (wert(name) ? wert(name) === "an" : imLauf);
const mitChat = schalter("chat", zuletzt.includes("Opus las den Chat mit"));
const mitPlan = schalter("plan", zuletzt.includes("mit Plan"));
const mitZwei = schalter("zwei", zuletzt.includes("zwei Fassungen"));
const nachgefragt = !!lauf.rueckfragen?.text;
const n = Math.max(1, Math.min(6, Number(wert("n") ?? 1)));
const name = (wert("name") ?? "versuch").replace(/[^a-z0-9-]/gi, "-");

const zweiterDurchgang = wert("nachbessern") === "an";

async function einmal() {
  const auftrag = { schueler, profil, inserat: lauf.inserat, story: lauf.story, fehlt: lauf.fehlt, msgs: mitChat ? lauf.msgs : undefined, plan: mitPlan, zwei: mitZwei, nachgefragt };
  const erster = await briefSchreiben(auftrag);
  let { antwort, verbrauch } = erster;
  const plan = erster.plan;
  let vorher: string | null = null;
  let beurteilung: string | null = null;
  if (zweiterDurchgang) {
    vorher = erster.antwort.brief.absaetze.map((x) => x.text).join("\n\n");
    const n2 = await briefNachbessern({ ...auftrag, plan: false, zwei: false, brief: erster.antwort.brief });
    antwort = n2.antwort;
    beurteilung = n2.beurteilung;
    verbrauch = { ...verbrauch, kostenUsd: verbrauch.kostenUsd + n2.verbrauch.kostenUsd };
  }
  const pruefung = briefPruefen(antwort.brief, profil, profilPruefen(profil, lauf.msgs, schueler));
  return {
    text: briefAlsText(briefZusammensetzen(antwort.brief, schueler, 1)),
    woerter: pruefung.woerter,
    floskeln: pruefung.floskeln,
    plan: plan ?? null,
    zweite: erster.zweite ?? null,
    vorher,
    beurteilung,
    nachricht: antwort.nachricht,
    hinweise: antwort.brief.hinweise,
    kostenUsd: Number(verbrauch.kostenUsd.toFixed(3)),
  };
}

async function main() {
  console.log(`Lauf: ${datei}\nSchalter: Chat ${mitChat ? "an" : "aus"}, Plan ${mitPlan ? "an" : "aus"}, zwei Fassungen ${mitZwei ? "an" : "aus"}${nachgefragt ? ", nach Rückfragen" : ""} · ${n} Brief(e) · Fassung «${name}»`);
  // Scheitert ein Brief, bleiben die anderen erhalten.
  const alle = await Promise.allSettled(Array.from({ length: n }, einmal));
  for (const r of alle) if (r.status === "rejected") console.error("Ein Brief ist gescheitert:", r.reason instanceof Error ? r.reason.message : r.reason);
  const briefe = alle.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  briefe.forEach((b, i) => console.log(`\n=== Brief ${i + 1} von ${n} · ${b.woerter} Wörter · ${b.kostenUsd} USD ===\n${b.text}\n\nNachricht an den Schüler: ${b.nachricht}`));
  const ordner = join(dirname(datei!), "versuche");
  mkdirSync(ordner, { recursive: true });
  const zeit = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const ziel = join(ordner, `${zeit}_${name}.json`);
  writeFileSync(ziel, JSON.stringify({ lauf: basename(datei!), fassung: name, mitChat, mitPlan, mitZwei, nachgefragt, briefe }, null, 2));
  console.log(`\nGespeichert: ${ziel}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
