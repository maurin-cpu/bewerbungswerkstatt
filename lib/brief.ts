import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { kosten, MODELL, promptDatei, TTL, UngueltigeAntwort, type Verbrauch } from "./coach";
import type { Testschueler } from "./daten";
import type { Pruefung } from "./profil";
import type { Nachricht, Profil, Story } from "./schema";

/** Modell fürs Schreiben. Standard: Opus 5.5, weil hier Sprache und Auswahl am meisten zählen. Der Chat bleibt bei COACH_MODEL. */
export const BRIEF_MODELL = process.env.BRIEF_MODEL || "claude-opus-5-5";
/** Denktiefe fürs Schreiben (low, medium, high). Standard medium, die Voreinstellung von Opus 5.5. */
export const BRIEF_EFFORT = (["low", "medium", "high"] as const).find((e) => e === process.env.BRIEF_EFFORT) ?? "medium";
/**
 * Ablauf: «schlank» (Standard) = ein Opus-Aufruf mit kurzem Auftrag aus Story-Plan und Profil, freier Text,
 * danach füllt Sonnet das Schema (Belege, Empfänger, Bestätigung). «redaktion» = Entwurf mit allen Regeln,
 * dann Überarbeitung mit kurzem Prompt. «lektorat» = Entwurf, dann alte Prüfliste mit allen Regeln.
 */
export function briefAblauf(): "schlank" | "redaktion" | "lektorat" {
  const v = process.env.BRIEF_ABLAUF;
  return v === "lektorat" || v === "redaktion" ? v : "schlank";
}

const satz = z.string().min(1).max(1500);

/** Das feste Schema des Bewerbungsschreibens, wie die KI es liefert. */
export const BriefInhalt = z.object({
  empfaenger: z
    .object({
      firma: z.string().min(1).max(120),
      kontakt: z.string().max(120).describe("Kontaktperson, z. B. «Frau Sandra Keller», sonst leer"),
      strasse: z.string().max(120).describe("Strasse und Hausnummer, sonst leer"),
      ort: z.string().max(120).describe("PLZ und Ort, z. B. «8212 Neuhausen am Rheinfall», sonst leer"),
    })
    .describe("Aus dem Inserat oder aus dem Profil (bewerbung.adresse_betrieb, bewerbung.kontaktperson). Nie erfinden."),
  auswahl: z
    .array(
      z.object({
        beleg: z.string().max(40).describe('ID des Profileintrags, z. B. "staerken:s1"'),
        anforderung: z.string().max(160).describe("zu welcher Anforderung des Inserats er passt"),
        warum: z.string().max(200).describe("warum dieser Beleg stark ist"),
      }),
    )
    .min(1)
    .max(3)
    .describe("Zuerst ausfüllen: die zwei, höchstens drei stärksten Belege. Nur diese kommen in den Brief."),
  betreff: z.string().min(1).max(160),
  anrede: z.string().min(1).max(120),
  absaetze: z
    .array(
      z.object({
        text: satz,
        belege: z.array(z.string().max(40)).max(8).describe('IDs der Profileinträge, z. B. "staerken:s1"'),
      }),
    )
    .min(3)
    .max(6),
  gruss: z.string().min(1).max(80).describe('z. B. "Freundliche Grüsse"'),
  beilagen: z.array(z.string().max(80)).max(6).default([]).describe("z. B. Lebenslauf, Zeugnisse, Schnupperberichte"),
  hinweise: z.array(z.string().max(200)).max(6).describe("was fehlt oder unsicher ist, für den Schüler"),
  umformuliert: z
    .array(
      z.object({
        schueler: z.string().max(300).describe("was der Schüler gesagt hat, möglichst wörtlich"),
        brief: z.string().max(400).describe("der Satz, wie er jetzt im Brief steht"),
      }),
    )
    .max(6)
    .default([])
    .describe("Aussagen des Schülers, die du umformuliert hast; der Schüler bestätigt sie, bevor er den Brief sieht"),
});
export type BriefInhalt = z.infer<typeof BriefInhalt>;

export const BriefAntwort = z.object({
  nachricht: z.string().min(1).max(600).describe("kurze Nachricht an den Schüler: was du geschrieben oder geändert hast, oder deine Frage"),
  brief: BriefInhalt,
  vorschlaege: z
    .array(z.string().max(60))
    .max(3)
    .default([])
    .describe("2 bis 3 Antippvorschläge, wenn du nach mehr Material fragst; sonst leer"),
});
export type BriefAntwort = z.infer<typeof BriefAntwort>;

/** Der Brief, wie er im Browser liegt: Inhalt der KI plus Kopf, den der Code setzt. */
export type Brief = BriefInhalt & {
  absender: { name: string; strasse: string; ort: string };
  datumZeile: string;
  /** Der Schüler hat die Umformulierungen bestätigt (wird im Browser gesetzt). */
  bestaetigt?: boolean;
  /** Absätze des ersten Entwurfs vor der zweiten Prüfung, für die Testansicht. */
  entwurf?: string[];
  /** Beurteilung von Opus beim Nachbessern (Knopf in der Testansicht). */
  beurteilung?: string;
  /** Plan von Opus vor dem Schreiben (Testschalter «Opus plant zuerst»). */
  plan?: string;
  /** Testschalter «Zwei Fassungen»: welche Fassung gewählt wurde, warum, und die Absätze der anderen. */
  zweite?: ZweiteFassung;
  version: number;
};

/** Ergebnis der Auswahl zwischen zwei Fassungen, für die Testansicht. */
export type ZweiteFassung = { gewaehlt: 1 | 2; grund: string; absaetze: string[] };

const WERKZEUG = "bewerbung";

/** Zwischenstand eines KI-Aufrufs, für die Anzeige in der App und die Fehlermeldung. */
export type Fortschritt = { schritt: string; sek: number; zeichen: number };
const melder = new AsyncLocalStorage<(f: Fortschritt) => void>();
/** Führt die Arbeit aus und meldet laufend, bei welchem Schritt die KI steht. */
export const mitFortschritt = <T>(melden: (f: Fortschritt) => void, arbeit: () => Promise<T>) => melder.run(melden, arbeit);

/** Ein KI-Aufruf hat seine Zeitgrenze überschritten. Nennt den Schritt und wie weit die Antwort war. */
export class ZuLangsam extends Error {
  constructor(public stand: Fortschritt) {
    super(`${stand.schritt}: nach ${stand.sek} s abgebrochen, bis dahin ${stand.zeichen} Zeichen`);
  }
}

/** Zeitgrenzen pro Schritt in Sekunden. Zusammen unter den fünf Minuten, die Vercel erlaubt. */
const GRENZE_OPUS = 170;
const GRENZE_SCHEMA = 50;
/** Schreiben plus Schliff: zusammen mit dem Schema-Schritt (höchstens zweimal) unter 300 Sekunden. */
const GRENZE_SCHREIBEN = 140;
const GRENZE_SCHLIFF = 50;
/**
 * Testschalter «Zwei Fassungen»: Schreiben und Schliff laufen doppelt, aber gleichzeitig, danach wählt ein
 * Aufruf aus. Mit knapperen Grenzen bleibt alles zusammen mit dem Schema-Schritt unter 300 Sekunden.
 */
const GRENZEN_ZWEI = { schreiben: 120, schliff: 45 };
const GRENZE_WAHL = 30;
/** Obergrenze für den Text zwischen Anrede und Gruss (steht auch in prompts/schlank.md). */
const MAX_WOERTER = 230;

/**
 * Schickt eine Anfrage mit Streaming und wartet auf die fertige Nachricht. Zählt mit, wie viele Zeichen
 * (Denken, Text, Werkzeug) schon gekommen sind, meldet das alle paar Sekunden und bricht an der Zeitgrenze
 * mit einer genauen Meldung ab. (Test-Clients ohne stream() werden direkt aufgerufen.)
 */
export async function senden(client: Anthropic, anfrage: Anthropic.MessageCreateParamsNonStreaming, schritt = "KI", grenze = GRENZE_OPUS): Promise<Anthropic.Message> {
  if (typeof client.messages.stream !== "function") return client.messages.create(anfrage);
  const melden = melder.getStore();
  const start = Date.now();
  let zeichen = 0;
  const stand = (): Fortschritt => ({ schritt, sek: Math.round((Date.now() - start) / 1000), zeichen });
  const stream = client.messages.stream(anfrage);
  stream.on("streamEvent", (e) => {
    if (e.type !== "content_block_delta") return;
    const d = e.delta as { text?: string; thinking?: string; partial_json?: string };
    zeichen += (d.text ?? d.thinking ?? d.partial_json ?? "").length;
  });
  let zuSpaet = false;
  melden?.(stand());
  const takt = setInterval(() => melden?.(stand()), 3000);
  const wecker = setTimeout(() => {
    zuSpaet = true;
    stream.abort();
  }, grenze * 1000);
  try {
    const m = await stream.finalMessage();
    console.log(`Brief: ${schritt} fertig nach ${stand().sek} s, ${zeichen} Zeichen, ${m.usage.output_tokens} Tokens, Ende: ${m.stop_reason}`);
    return m;
  } catch (e) {
    console.error(`Brief: ${schritt} gescheitert nach ${stand().sek} s, ${zeichen} Zeichen`, zuSpaet ? "(Zeitgrenze)" : e);
    if (zuSpaet) throw new ZuLangsam(stand());
    throw e;
  } finally {
    clearInterval(takt);
    clearTimeout(wecker);
  }
}

/** Client fürs Schreiben: Ein Aufruf darf höchstens 200 Sekunden dauern, ohne automatischen zweiten Versuch, damit die ganze Anfrage unter fünf Minuten bleibt. */
const briefClient = () => new Anthropic({ timeout: 200_000, maxRetries: 0 });

/** Alle Musterbriefe aus prompts/muster/ (Dateien, die mit einer Zahl beginnen). */
function musterbriefe(): string[] {
  try {
    return readdirSync(join(process.cwd(), "prompts", "muster"))
      .filter((f) => /^\d.*\.md$/.test(f))
      .sort()
      .map((f) => promptDatei(`muster/${f}`).trim());
  } catch {
    return [];
  }
}

let schreibPromptCache: string | null = null;
/** Schreib-Guideline plus alle Musterbriefe. */
export function schreibPrompt(): string {
  if (schreibPromptCache) return schreibPromptCache;
  const muster = musterbriefe();
  schreibPromptCache = muster.length
    ? `${promptDatei("schreiben.md")}\n\n## Musterbriefe\n\n${muster.join("\n\n---\n\n")}\n`
    : promptDatei("schreiben.md");
  return schreibPromptCache;
}

function jsonSchema(): Record<string, unknown> {
  const s = z.toJSONSchema(BriefAntwort, { target: "draft-7" }) as Record<string, unknown>;
  delete s.$schema;
  return s;
}

/** Ort aus der ersten Zeile des Lebenslaufs («Name, geboren …, Ort»). */
export function wohnort(lebenslauf: string): string {
  const erste = lebenslauf.split("\n")[0] ?? "";
  const teile = erste.split(",").map((t) => t.trim());
  return teile.length >= 3 ? teile[teile.length - 1] : "";
}

export function datumZeile(ort: string, heute = new Date()): string {
  const d = new Intl.DateTimeFormat("de-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Zurich" }).format(heute);
  return ort ? `${ort}, ${d}` : d;
}

export type Auftrag = {
  schueler: Testschueler;
  profil: Profil;
  inserat: string;
  brief?: BriefInhalt;
  wunsch?: string;
  story?: Story | null;
  /** Testschalter «Opus liest den Chat mit»: der Chatverlauf als Hauptquelle fürs Schreiben. */
  msgs?: Nachricht[];
  /** Testschalter «Opus plant zuerst»: Opus füllt vor dem Brief ein festes Gerüst aus. */
  plan?: boolean;
  /** Was laut Coach für einen guten Brief noch fehlt oder zu dünn ist («fuer_brief_fehlt»). */
  fehlt?: string[];
  /** Testschalter «Zwei Fassungen»: Opus schreibt den Brief zweimal, ein weiterer Aufruf wählt die bessere Fassung. */
  zwei?: boolean;
  /** Der Coach hat vor dem Brief Rückfragen gestellt (Testschalter «Rückfragen vor dem Brief»). */
  nachgefragt?: boolean;
};

/** Chatverlauf für Opus: Schülernachrichten nummeriert, technische Zeilen weggelassen. */
export function chatFuerBrief(msgs: Nachricht[]): string {
  let n = 0;
  return msgs
    .filter((m) => m.t.trim() && !m.b && m.t !== "(Inserat eingefügt)")
    // Dieselbe Nummer wie in den Quellen des Profils (m.n); ohne Nummer wird gezählt.
    .map((m) => (m.r === "c" ? `Coach: ${m.t}` : `Schüler (N${m.n ?? ++n}): ${m.t}`))
    .join("\n");
}

/**
 * Baut die Anfrage. Feste Teile zuerst (Schreib-Guideline, Unterlagen und Inserat), damit
 * Prompt-Caching greift; Profil, bisheriger Brief und Wunsch zuletzt.
 */
export function briefAnfrage(a: Auftrag): Anthropic.MessageCreateParamsNonStreaming {
  const cc = { type: "ephemeral" as const, ttl: TTL };
  const unterlagen =
    `LEBENSLAUF:\n${a.schueler.lebenslauf}\n\nZEUGNIS:\n${a.schueler.zeugnis}\n\nINSERAT:\n${a.inserat || "(kein Inserat)"}`;
  const auftrag = a.brief
    ? `BISHERIGER BRIEF: ${JSON.stringify(a.brief)}\n\nNACHRICHT DES SCHÜLERS (Änderungswunsch oder neue Information): ${a.wunsch ?? ""}\n\nPasse den Brief an.`
    : "Schreib jetzt das Bewerbungsschreiben.";
  return {
    model: BRIEF_MODELL,
    // max_tokens zählt Denken und Antwort zusammen.
    max_tokens: 16000,
    output_config: { effort: BRIEF_EFFORT },
    system: [
      { type: "text", text: schreibPrompt(), cache_control: cc },
      { type: "text", text: unterlagen, cache_control: cc },
    ],
    tools: [{ name: WERKZEUG, description: "Das Bewerbungsschreiben im festen Schema.", input_schema: jsonSchema() as Anthropic.Tool.InputSchema }],
    // Neuere Modelle (z. B. claude-sonnet-5-5) lehnen ein erzwungenes Werkzeug ab. Der Prompt verlangt das
    // Werkzeug, Zod prüft die Antwort, und bei einer Antwort ohne Werkzeug fragt der Server einmal nach.
    tool_choice: { type: "auto" },
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: `PROFIL DES SCHÜLERS: ${JSON.stringify(profilFuerBrief(a.profil))}` },
          { type: "text", text: `${auftrag} Antworte ausschliesslich mit einem Aufruf des Werkzeugs «${WERKZEUG}», ohne Text davor oder danach.` },
        ],
      },
    ],
  };
}

/** Profil mit den IDs so, wie der Brief sie zitiert («staerken:s1»). */
export function profilFuerBrief(p: Profil): Record<string, unknown> {
  const o: Record<string, unknown> = { basis: p.basis, bewerbung: p.bewerbung };
  for (const [k, v] of Object.entries(p)) {
    if (Array.isArray(v)) o[k] = v.map((e: { id: string }) => ({ ...e, id: `${k}:${e.id}` }));
  }
  return o;
}

type Ergebnis<T> = { antwort: T; u: { input: number; cacheWrite: number; cacheRead: number; output: number }; versuche: number };
type Pruefer<T> = { safeParse: (x: unknown) => { success: true; data: T } | { success: false; error: z.ZodError } };

/** Ruft Claude auf und prüft die Antwort mit Zod. Bei einer kaputten Antwort fragt es einmal nach. */
async function rufen<T = BriefAntwort>(
  anfrage: Anthropic.MessageCreateParamsNonStreaming,
  client: Anthropic,
  schema: Pruefer<T> = BriefAntwort as unknown as Pruefer<T>,
  werkzeug = WERKZEUG,
): Promise<Ergebnis<T>> {
  const u = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  let fehler = "";
  for (let versuch = 1; versuch <= 2; versuch++) {
    const req: Anthropic.MessageCreateParamsNonStreaming = fehler
      ? {
          ...anfrage,
          messages: [
            {
              role: "user",
              content: [
                ...(anfrage.messages[0].content as Anthropic.TextBlockParam[]),
                { type: "text", text: `Deine letzte Antwort passte nicht zum Schema: ${fehler}. Bitte korrigieren.` },
              ],
            },
          ],
        }
      : anfrage;
    const res = await senden(client, req, "Sonnet setzt den Brief ins Schema", GRENZE_SCHEMA);
    u.input += res.usage.input_tokens;
    u.cacheWrite += res.usage.cache_creation_input_tokens ?? 0;
    u.cacheRead += res.usage.cache_read_input_tokens ?? 0;
    u.output += res.usage.output_tokens;
    const block = res.content.find((b) => b.type === "tool_use");
    const ok = schema.safeParse(block && "input" in block ? block.input : null);
    if (ok.success) return { antwort: ok.data, u, versuche: versuch };
    fehler = !block
      ? `Du hast das Werkzeug «${werkzeug}» nicht benutzt. Antworte nur mit dem Werkzeug`
      : ok.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; ");
  }
  throw new UngueltigeAntwort(fehler);
}

/**
 * Zweiter Durchgang: Ein Lektor prüft den Entwurf gegen die Regeln und das Ergebnis der Prüfung im Code
 * und gibt den überarbeiteten Brief zurück. Systemprompt beginnt gleich wie beim Schreiben (Cache).
 */
export function lektoratAnfrage(a: Auftrag, entwurf: BriefAntwort, check: { woerter: number; floskeln: string[] }): Anthropic.MessageCreateParamsNonStreaming {
  const basis = briefAnfrage(a);
  const cc = { type: "ephemeral" as const, ttl: TTL };
  const [schreiben, unterlagen] = basis.system as Anthropic.TextBlockParam[];
  const pruefung = `PRÜFUNG IM CODE: ${check.woerter} Wörter (Ziel 150 bis 230). Floskeln: ${check.floskeln.length ? check.floskeln.join(", ") : "keine"}.`;
  return {
    ...basis,
    system: [schreiben, { type: "text", text: promptDatei("pruefen.md"), cache_control: cc }, unterlagen],
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: `PROFIL DES SCHÜLERS: ${JSON.stringify(profilFuerBrief(a.profil))}` },
          {
            type: "text",
            text:
              `${a.wunsch ? `NACHRICHT DES SCHÜLERS: ${a.wunsch}\n\n` : ""}ENTWURF: ${JSON.stringify(entwurf)}\n\n${pruefung}\n\n` +
              `Prüfe und überarbeite den Entwurf. Antworte ausschliesslich mit einem Aufruf des Werkzeugs «${WERKZEUG}», ohne Text davor oder danach.`,
          },
        ],
      },
    ],
  };
}

type Zaehler = { input: number; cacheWrite: number; cacheRead: number; output: number };
const addieren = (a: Zaehler, b: Zaehler) => {
  for (const k of Object.keys(a) as (keyof Zaehler)[]) a[k] += b[k];
};

/** Redaktion: der Brief als Text, ein kurzer Prompt ohne Regelwerk, Antwort als freier Text. */
export function redaktionAnfrage(absaetze: string[]): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model: BRIEF_MODELL,
    max_tokens: 16000,
    output_config: { effort: "high" },
    system: mitGeschmack("redaktion.md"),
    messages: [{ role: "user", content: absaetze.join("\n\n") }],
  } as Anthropic.MessageCreateParamsNonStreaming;
}

/** Abgleich nach der Redaktion: welche Belege gehören zu welchem neuen Absatz, welche Aussagen bestätigt der Schüler. */
const Abgleich = z.object({
  belege: z.array(z.array(z.string().max(60)).max(8)).describe("pro neuem Absatz, in derselben Reihenfolge, die Beleg-IDs aus dem Entwurf"),
  umformuliert: z
    .array(z.object({ schueler: z.string().max(300), brief: z.string().max(400) }))
    .max(6)
    .describe("Aussagen über den Schüler: was er gesagt hat (aus dem Entwurf) und wie es jetzt im neuen Brief steht"),
});

function abgleichAnfrage(entwurf: BriefInhalt, neu: string[]): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model: MODELL,
    max_tokens: 4000,
    tools: [
      {
        name: "abgleich",
        description: "Ordnet die überarbeiteten Absätze den Belegen zu und listet die Aussagen über den Schüler.",
        input_schema: z.toJSONSchema(Abgleich) as Anthropic.Tool.InputSchema,
      },
    ],
    tool_choice: { type: "auto" },
    messages: [
      {
        role: "user",
        content:
          `ENTWURF (Absätze mit Beleg-IDs): ${JSON.stringify(entwurf.absaetze)}\n\n` +
          `BISHERIGE LISTE «umformuliert»: ${JSON.stringify(entwurf.umformuliert)}\n\n` +
          `ÜBERARBEITETE ABSÄTZE: ${JSON.stringify(neu)}\n\n` +
          "Ordne jedem überarbeiteten Absatz die Beleg-IDs der Entwurfsabsätze zu, deren Inhalt er enthält. " +
          "Pass die Liste «umformuliert» an den neuen Text an: Feld «brief» = der Satz, wie er jetzt dasteht. " +
          "Antworte nur mit einem Aufruf des Werkzeugs «abgleich».",
      },
    ],
  };
}

export const zaehlen = (u: Anthropic.Usage): Zaehler => ({
  input: u.input_tokens,
  cacheWrite: u.cache_creation_input_tokens ?? 0,
  cacheRead: u.cache_read_input_tokens ?? 0,
  output: u.output_tokens,
});

/** Schritt 2 und 3 im Ablauf «redaktion». Wirft nichts: Bei Problemen bleibt der Entwurf. */
async function redigieren(
  entwurf: BriefAntwort,
  client: Anthropic,
): Promise<{ antwort: BriefAntwort; opus: Zaehler; sonnet: Zaehler; hinweis?: string }> {
  const opus: Zaehler = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  const sonnet: Zaehler = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  try {
    const r = await senden(client, redaktionAnfrage(entwurf.brief.absaetze.map((x) => x.text)));
    addieren(opus, zaehlen(r.usage));
    const text = r.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    const neu = text
      .split(/\n\s*\n/)
      .map((t) => t.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    if (neu.length < 3 || neu.length > 6) return { antwort: entwurf, opus, sonnet, hinweis: "(Redaktion unbrauchbar, Entwurf ohne Redaktion.)" };

    // Belege und Aussagen neu zuordnen; gleiche Anzahl Absätze ist der einfache Fall.
    let belege = neu.length === entwurf.brief.absaetze.length ? entwurf.brief.absaetze.map((x) => x.belege) : null;
    let umformuliert = entwurf.brief.umformuliert;
    try {
      const g = await senden(client, abgleichAnfrage(entwurf.brief, neu));
      addieren(sonnet, zaehlen(g.usage));
      const block = g.content.find((b) => b.type === "tool_use");
      const ok = Abgleich.safeParse(block && "input" in block ? block.input : null);
      if (ok.success) {
        if (ok.data.belege.length === neu.length) belege = ok.data.belege;
        umformuliert = ok.data.umformuliert;
      }
    } catch {
      // Abgleich ist nur eine Hilfe; ohne ihn bleiben die Belege nach Reihenfolge.
    }
    const absaetze = neu.map((t, i) => ({ text: t, belege: belege?.[i] ?? [] }));
    return { antwort: { ...entwurf, brief: { ...entwurf.brief, absaetze, umformuliert } }, opus, sonnet };
  } catch (err) {
    if (err instanceof Anthropic.APIError) return { antwort: entwurf, opus, sonnet, hinweis: "(Redaktion fehlgeschlagen, Entwurf ohne Redaktion.)" };
    throw err;
  }
}

/* ---------- Ablauf «schlank» ---------- */

/** Setzt einen Zusatzpunkt ans Ende der Liste «So wählst du aus»; fehlt die Stelle, ans Ende des Auftrags. */
function mitZusatz(text: string, zusatz: string): string {
  if (!zusatz) return text;
  const i = text.indexOf("\n\nSo baust du auf:");
  return i < 0 ? `${text.trimEnd()}\n\n${zusatz}\n` : `${text.slice(0, i)}\n${zusatz}${text.slice(i)}`;
}

/** Ein kurzer Auftrag plus unser Massstab mit Vorher-Nachher-Beispielen (prompts/geschmack.md). */
const mitGeschmack = (datei: string, zusatz = "") => `${mitZusatz(promptDatei(datei), zusatz).trim()}\n\n${promptDatei("geschmack.md").trim()}\n`;

/**
 * Kurzer Schreibauftrag, unser Massstab und die Musterbriefe als Bild davon, wie ein fertiger Brief aussieht.
 * Nach Rückfragen des Coachs kommt ein Punkt dazu (prompts/nachgefragt.md): Nachgereichtes auswählen, nicht aufzählen.
 */
function schlankPrompt(nachgefragt = false): string {
  const auftrag = mitGeschmack("schlank.md", nachgefragt ? promptDatei("nachgefragt.md").trim() : "");
  const muster = musterbriefe();
  if (!muster.length) return auftrag;
  return (
    `${auftrag}\n## Musterbriefe\n\n` +
    "Die folgenden Briefe erfundener Schüler zeigen Niveau, Aufbau und Länge, die wir meinen. Übernimm daraus keine Sätze und keine Inhalte.\n\n" +
    `${muster.join("\n\n---\n\n")}\n`
  );
}

/** Ein Opus-Aufruf: kurzer Auftrag, Unterlagen, Story-Plan und Profil, Antwort als freier Text. */
export function schlankAnfrage(a: Auftrag): Anthropic.MessageCreateParamsNonStreaming {
  const cc = { type: "ephemeral" as const, ttl: TTL };
  const unterlagen = `LEBENSLAUF:\n${a.schueler.lebenslauf}\n\nZEUGNIS:\n${a.schueler.zeugnis}\n\nINSERAT:\n${a.inserat || "(kein Inserat)"}`;
  const bisher = a.brief
    ? `\n\nBISHERIGER BRIEF:\nBetreff: ${a.brief.betreff}\nAnrede: ${a.brief.anrede}\n\n${a.brief.absaetze.map((x) => x.text).join("\n\n")}` +
      `\n\nNACHRICHT DES SCHÜLERS (Änderungswunsch oder neue Information): ${a.wunsch ?? ""}\n\nPass den Brief entsprechend an und lass den Rest, wie er ist.`
    : "\n\nSchreib jetzt das Bewerbungsschreiben.";
  return {
    model: BRIEF_MODELL,
    max_tokens: 16000,
    output_config: { effort: BRIEF_EFFORT },
    system: [
      { type: "text", text: schlankPrompt(!!a.nachgefragt), cache_control: cc },
      { type: "text", text: unterlagen, cache_control: cc },
    ],
    messages: [
      {
        role: "user",
        content:
          (a.msgs?.length
            ? `GESPRÄCH MIT DEM SCHÜLER (deine Hauptquelle):\n${chatFuerBrief(a.msgs)}\n\n` +
              "Wähl selbst aus dem Gespräch die Szenen, die am besten zu dem passen, was der Betrieb laut Inserat am meisten sucht. " +
              "Fakten über den Schüler sind nur seine eigenen Aussagen, nicht die des Coachs. Verwende nichts Heikles (Familie, Gesundheit, Herkunft) " +
              "und nichts, was der Schüler zurückgenommen oder korrigiert hat. Story-Plan und Profil unten sind nur Notizen des Coachs.\n\n"
            : "") +
          `STORY-PLAN AUS DEM GESPRÄCH: ${a.story ? JSON.stringify(a.story) : "(keiner)"}\n\n` +
          `FAKTEN AUS DEM GESPRÄCH (Profil): ${JSON.stringify(profilFuerBrief(a.profil))}` +
          `\n\nHEUTIGES DATUM: ${datumZeile("")}` +
          (a.fehlt?.length ? `\n\nLAUT COACH FEHLT NOCH ODER IST ZU DÜNN: ${a.fehlt.join(" · ")}` : "") +
          bisher +
          (a.plan ? `\n\n${promptDatei("plan.md").trim()}` : ""),
      },
    ],
  } as Anthropic.MessageCreateParamsNonStreaming;
}

/** Liest «Betreff:», «Anrede:» und die Absätze aus dem freien Text. */
export function schlankLesen(text: string): { betreff: string; anrede: string; absaetze: string[] } {
  let betreff = "";
  let anrede = "";
  const rest: string[] = [];
  for (const zeile of text.replace(/\r/g, "").split("\n")) {
    const b = zeile.match(/^\s*\**betreff\**\s*:\s*(.+)$/i);
    const r = zeile.match(/^\s*\**anrede\**\s*:\s*(.+)$/i);
    if (b && !betreff) betreff = b[1].replace(/\*/g, "").trim();
    else if (r && !anrede) anrede = r[1].replace(/\*/g, "").trim();
    else rest.push(zeile);
  }
  const absaetze = rest
    .join("\n")
    .split(/\n\s*\n/)
    .map((t) => t.replace(/\s+/g, " ").trim())
    .filter((t) => t && !/^(freundliche grüsse|mit freundlichen grüssen)/i.test(t));
  return { betreff, anrede, absaetze };
}

const ANGABEN = "angaben";

/**
 * Was Sonnet um den fertigen Text herum liefert: flach und ohne den Brieftext. So bleibt die Antwort kurz,
 * und das Modell kann weder den Brief ändern noch ein verschachteltes Schema mittendrin abbrechen.
 */
export const Struktur = z.object({
  nachricht: BriefAntwort.shape.nachricht,
  empfaenger: BriefInhalt.shape.empfaenger,
  auswahl: BriefInhalt.shape.auswahl,
  belege: z
    .array(z.array(z.string().max(40)).max(8))
    .max(8)
    .describe("pro Absatz des Briefs, in derselben Reihenfolge: die Profil-IDs, auf die er sich stützt; leere Liste, wenn keiner passt"),
  beilagen: BriefInhalt.shape.beilagen,
  hinweise: BriefInhalt.shape.hinweise,
  umformuliert: BriefInhalt.shape.umformuliert,
});
export type Struktur = z.infer<typeof Struktur>;

/** Sonnet liefert die Angaben um den fertigen Text herum: Empfänger, Belege, Auswahl, Bestätigung, Nachricht. */
export function strukturAnfrage(a: Auftrag, brief: { betreff: string; anrede: string; absaetze: string[] }): Anthropic.MessageCreateParamsNonStreaming {
  const schema = z.toJSONSchema(Struktur, { target: "draft-7" }) as Record<string, unknown>;
  delete schema.$schema;
  return {
    model: MODELL,
    max_tokens: 6000,
    tools: [{ name: ANGABEN, description: "Die Angaben rund um den fertigen Brief.", input_schema: schema as Anthropic.Tool.InputSchema }],
    tool_choice: { type: "auto" },
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: `LEBENSLAUF:\n${a.schueler.lebenslauf}\n\nZEUGNIS:\n${a.schueler.zeugnis}\n\nINSERAT:\n${a.inserat}` },
          { type: "text", text: `PROFIL MIT IDS: ${JSON.stringify(profilFuerBrief(a.profil))}\n\nSTORY-PLAN: ${a.story ? JSON.stringify(a.story) : "(keiner)"}` },
          // Hat Opus den Chat mitgelesen, braucht ihn auch dieser Schritt, sonst meldet er Aussagen des Schülers als unbelegt.
          ...(a.msgs?.length ? [{ type: "text" as const, text: `GESPRÄCH MIT DEM SCHÜLER:\n${chatFuerBrief(a.msgs)}` }] : []),
          {
            type: "text",
            text:
              `${a.wunsch ? `LETZTE NACHRICHT DES SCHÜLERS: ${a.wunsch}\n\n` : ""}FERTIGER BRIEF\nBetreff: ${brief.betreff}\nAnrede: ${brief.anrede}\n` +
              `${brief.absaetze.map((t, i) => `Absatz ${i + 1}: ${t}`).join("\n")}\n\n` +
              "Der Brief ist fertig und wird nicht mehr geändert. Liefere nur die Angaben darum herum: " +
              "«empfaenger» aus Inserat oder Profil (Unbekanntes leer lassen); «belege»: pro Absatz, in derselben Reihenfolge, die Profil-IDs, auf die er sich stützt " +
              "(«chat» für Information aus der letzten Nachricht des Schülers, leere Liste für Absätze ohne Beleg); «auswahl» mit den 1 bis 3 wichtigsten Belegen und der passenden Anforderung; " +
              "«beilagen» (Lebenslauf, Zeugnisse und was es laut Profil gibt); «hinweise» für den Schüler (z. B. was eine Lücke in eckigen Klammern braucht); " +
              "«umformuliert» mit bis zu 6 Aussagen über den Schüler: was er gesagt hat und wie es jetzt im Brief steht; " +
              "«nachricht» auf Hochdeutsch in Du-Form: Bitte, diese Aussagen zu prüfen («Stimmt das so, wie du es gemeint hast?»), und bei Lücken eine Frage dazu " +
              "mit Ideen aus dem, was im Profil über ihn steht. " +
              "Was im Lebenslauf oder im Zeugnis steht (Noten, Arbeits- und Lernverhalten, Absenzen, Schnupperlehren) oder was der Schüler im Gespräch selbst gesagt hat, gilt als belegt: Frag nicht danach und schreib dazu keinen Hinweis. " +
              `Antworte ausschliesslich mit einem Aufruf des Werkzeugs «${ANGABEN}».`,
          },
        ],
      },
    ],
  };
}

/** Lebenslauf und Zeugnis gehören immer zu den Beilagen, auch wenn das Modell sie vergisst. */
export function beilagenErgaenzen(beilagen: string[]): string[] {
  const liste = [...beilagen];
  if (!liste.some((x) => /lebenslauf/i.test(x))) liste.unshift("Lebenslauf");
  if (!liste.some((x) => /zeugnis/i.test(x))) liste.splice(1, 0, "Zeugnisse");
  return liste.slice(0, 6);
}

/** Sonnet liefert die Angaben um den Text von Opus; den Text setzt der Code unverändert ein. */
async function umTextStrukturieren(
  a: Auftrag,
  brief: { betreff: string; anrede: string; absaetze: string[] },
  opus: Zaehler,
  client: Anthropic,
): Promise<{ antwort: BriefAntwort; verbrauch: Verbrauch }> {
  const s = await rufen(strukturAnfrage(a, brief), client, Struktur, ANGABEN);
  const beruf = a.profil.bewerbung.beruf;
  const antwort: BriefAntwort = {
    nachricht: s.antwort.nachricht,
    vorschlaege: [],
    brief: {
      empfaenger: s.antwort.empfaenger,
      auswahl: s.antwort.auswahl,
      betreff: brief.betreff || `Bewerbung um eine Lehrstelle${beruf ? ` als ${beruf}` : ""}`,
      anrede: brief.anrede || "Sehr geehrte Damen und Herren",
      absaetze: brief.absaetze.map((t, i) => ({ text: t, belege: s.antwort.belege[i] ?? [] })),
      gruss: "Freundliche Grüsse",
      beilagen: beilagenErgaenzen(s.antwort.beilagen),
      hinweise: s.antwort.hinweise,
      umformuliert: s.antwort.umformuliert,
    },
  };
  return {
    antwort,
    verbrauch: {
      input: opus.input + s.u.input,
      cacheWrite: opus.cacheWrite + s.u.cacheWrite,
      cacheRead: opus.cacheRead + s.u.cacheRead,
      output: opus.output + s.u.output,
      kostenUsd: kosten(opus, BRIEF_MODELL) + kosten(s.u, MODELL),
      versuche: 1 + s.versuche,
    },
  };
}

export const textAus = (r: Anthropic.Message) =>
  r.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();

/** Ablauf «schlank»: Opus schreibt frei, Sonnet füllt das Schema, der Code übernimmt den Text von Opus unverändert. */
/**
 * Trennt <plan>, <pruefung> und <brief>; der <entwurf> dazwischen wird nicht gebraucht. Die Prüfung hängt
 * am Plan, damit die Testansicht beides zeigt. Ohne Tags gilt der ganze Text als Brief.
 */
export function planLesen(text: string): { plan: string; brief: ReturnType<typeof schlankLesen> } {
  const teil = (name: string) => text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "i"))?.[1].trim() ?? "";
  const pruefung = teil("pruefung");
  const plan = [teil("plan"), pruefung && `Prüfung des Entwurfs:\n${pruefung}`].filter(Boolean).join("\n\n");
  const b = text.match(/<brief>([\s\S]*?)(<\/brief>|$)/i)?.[1] ?? text.replace(/<(plan|entwurf|pruefung)>[\s\S]*?<\/\1>/gi, "");
  const brief = schlankLesen(b);
  // Fehlt der fertige Brief (oder steht dort nur ein Verweis), gilt der Entwurf.
  return { plan, brief: brief.absaetze.length < 2 && teil("entwurf") ? schlankLesen(teil("entwurf")) : brief };
}

/** Letzter Schliff ist an, ausser mit BRIEF_SCHLIFF=aus. */
const mitSchliff = () => process.env.BRIEF_SCHLIFF !== "aus";

/**
 * Letzter Schliff: Opus liest den fertigen Brief mit frischem Blick (prompts/feilen.md) und behebt nur,
 * was stört. Wirft nichts: Scheitert der Schritt, bleibt der erste Brief.
 */
async function schleifen(a: Auftrag, brief: Gelesen, opus: Zaehler, client: Anthropic, grenze = GRENZE_SCHLIFF, marke = ""): Promise<{ brief: Gelesen; notiz?: string }> {
  try {
    const r = await senden(client, nachbessernAnfrage({ ...a, brief: { ...brief, absaetze: brief.absaetze.map((text) => ({ text })) } }, "feilen.md"), `Opus gibt den letzten Schliff${marke}`, grenze);
    addieren(opus, zaehlen(r.usage));
    const text = textAus(r);
    const neu = beurteilungLesen(text);
    const ok = /<brief>/i.test(text) && neu.brief.absaetze.length >= 3 && neu.brief.absaetze.length <= 6 && !neu.brief.absaetze.some((t) => /<\/?\w+>/.test(t));
    if (!ok) return { brief };
    // Der Schliff soll straffen: Wird der Brief zu lang und länger als vorher, bleibt der erste.
    const woerter = (b: { absaetze: string[] }) => b.absaetze.join(" ").split(/\s+/).filter(Boolean).length;
    if (woerter(neu.brief) > MAX_WOERTER && woerter(neu.brief) > woerter(brief)) return { brief };
    return { brief: { betreff: neu.brief.betreff || brief.betreff, anrede: neu.brief.anrede || brief.anrede, absaetze: neu.brief.absaetze }, notiz: neu.beurteilung };
  } catch (e) {
    console.error("Brief: Schliff gescheitert, der erste Brief bleibt.", e instanceof Error ? e.message : e);
    return { brief };
  }
}

type Gelesen = ReturnType<typeof schlankLesen>;
/** Eine Fassung des Briefs: der Text nach dem Schliff, der Text davor, Plan und Notiz des Schliffs, Verbrauch von Opus. */
type Fassung = { brief: Gelesen; erster: Gelesen; plan: string; notiz?: string; opus: Zaehler };

/** Eine Fassung: Opus schreibt, danach (nur beim ersten Schreiben) der letzte Schliff. */
async function fassungSchreiben(a: Auftrag, client: Anthropic, grenzen = { schreiben: GRENZE_SCHREIBEN, schliff: GRENZE_SCHLIFF }, marke = ""): Promise<Fassung> {
  const r = await senden(client, schlankAnfrage(a), `Opus schreibt den Brief${marke}`, grenzen.schreiben);
  const roh = textAus(r);
  const { plan, brief } = planLesen(roh);
  if (brief.absaetze.length < 2 || brief.absaetze.some((t) => /<\/?(plan|brief|entwurf|pruefung)>/i.test(t))) {
    console.error(`Brief: Antwort von Opus nicht lesbar (Ende: ${r.stop_reason}, ${roh.length} Zeichen). Anfang: ${roh.slice(0, 300)} … Schluss: ${roh.slice(-500)}`);
    throw new UngueltigeAntwort("Der Brief von Opus hatte keine lesbaren Absätze.");
  }
  const opus = zaehlen(r.usage);
  // Nur beim ersten Schreiben: Einen Änderungswunsch des Schülers soll der Schliff nicht wieder umstellen.
  const s = mitSchliff() && !a.brief ? await schleifen(a, brief, opus, client, grenzen.schliff, marke) : { brief, notiz: undefined };
  return { brief: s.brief, erster: brief, plan, notiz: s.notiz, opus };
}

/* ---------- Testschalter «Zwei Fassungen»: zweimal schreiben, die bessere wählen ---------- */

/** Ein Aufruf in der Rolle des Lehrbetriebs (prompts/auswahl.md): Inserat und zwei Fassungen, er wählt A oder B. */
export function auswahlAnfrage(inserat: string, a: Gelesen, b: Gelesen): Anthropic.MessageCreateParamsNonStreaming {
  const text = (x: Gelesen) => `Betreff: ${x.betreff}\n\n${x.anrede}\n\n${x.absaetze.join("\n\n")}\n\nFreundliche Grüsse`;
  return {
    model: BRIEF_MODELL,
    max_tokens: 4000,
    output_config: { effort: "medium" },
    system: promptDatei("auswahl.md").trim(),
    messages: [{ role: "user", content: `INSERAT:\n${inserat.trim()}\n\n----- BRIEF A -----\n${text(a)}\n\n----- BRIEF B -----\n${text(b)}` }],
  } as Anthropic.MessageCreateParamsNonStreaming;
}

/** Liest <wahl> und <grund>. Ohne lesbare Wahl gilt die erste Fassung (index 0). */
export function auswahlLesen(text: string): { index: 0 | 1; grund: string; lesbar: boolean } {
  const w = text.match(/<wahl>\s*([AB])\s*<\/wahl>/i)?.[1].toUpperCase();
  const grund = (text.match(/<grund>([\s\S]*?)(<\/grund>|$)/i)?.[1] ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
  return { index: w === "B" ? 1 : 0, grund, lesbar: w === "A" || w === "B" };
}

/** Wählt zwischen zwei Fassungen. Wirft nichts: Scheitert die Auswahl, gilt die erste Fassung. */
async function waehlen(a: Auftrag, eins: Gelesen, zwei: Gelesen, opus: Zaehler, client: Anthropic): Promise<{ index: 0 | 1; grund: string }> {
  try {
    const r = await senden(client, auswahlAnfrage(a.inserat, eins, zwei), "Opus wählt die bessere Fassung", GRENZE_WAHL);
    addieren(opus, zaehlen(r.usage));
    const w = auswahlLesen(textAus(r));
    return w.lesbar ? w : { index: 0, grund: "Die Auswahl war nicht lesbar, die erste Fassung gilt." };
  } catch (e) {
    console.error("Brief: Auswahl gescheitert, die erste Fassung gilt.", e instanceof Error ? e.message : e);
    return { index: 0, grund: "Die Auswahl ist gescheitert, die erste Fassung gilt." };
  }
}

async function schlankSchreiben(
  a: Auftrag,
  client: Anthropic,
): Promise<{ antwort: BriefAntwort; entwurf: string[]; verbrauch: Verbrauch; plan?: string; beurteilung?: string; zweite?: ZweiteFassung }> {
  let f: Fassung;
  let zweite: ZweiteFassung | undefined;
  // Zwei Fassungen nur beim ersten Schreiben; ein Änderungswunsch ändert den einen Brief, den der Schüler kennt.
  if (a.zwei && !a.brief) {
    const lauf = await Promise.allSettled([fassungSchreiben(a, client, GRENZEN_ZWEI, " (Fassung 1)"), fassungSchreiben(a, client, GRENZEN_ZWEI, " (Fassung 2)")]);
    const gut = lauf.flatMap((x, i) => (x.status === "fulfilled" ? [{ nr: (i + 1) as 1 | 2, f: x.value }] : []));
    // Scheitert eine Fassung, gilt die andere; scheitern beide, zählt der erste Fehler.
    if (!gut.length) throw (lauf[0] as PromiseRejectedResult).reason;
    const opus = { ...gut[0].f.opus };
    if (gut.length === 2) {
      addieren(opus, gut[1].f.opus);
      const w = await waehlen(a, gut[0].f.brief, gut[1].f.brief, opus, client);
      f = { ...gut[w.index].f, opus };
      zweite = { gewaehlt: gut[w.index].nr, grund: w.grund, absaetze: gut[1 - w.index].f.brief.absaetze };
    } else {
      f = { ...gut[0].f, opus };
      zweite = { gewaehlt: gut[0].nr, grund: "Die andere Fassung ist gescheitert, darum gab es keine Auswahl.", absaetze: [] };
    }
  } else {
    f = await fassungSchreiben(a, client);
  }
  const { antwort, verbrauch } = await umTextStrukturieren(a, f.brief, f.opus, client);
  return { antwort, entwurf: f.brief === f.erster ? [] : f.erster.absaetze, verbrauch, plan: f.plan || undefined, beurteilung: f.notiz || undefined, zweite };
}

/* ---------- Nachbessern (Knopf in der Testansicht) ---------- */

/** Opus bekommt den fertigen Brief und die Frage «Wie findest du dieses Schreiben?», beurteilt und schreibt neu. */
export function nachbessernAnfrage(a: Omit<Auftrag, "brief"> & { brief: Pick<BriefInhalt, "betreff" | "anrede"> & { absaetze: { text: string }[] } }, datei = "beurteilen.md"): Anthropic.MessageCreateParamsNonStreaming {
  const brieftext = `Betreff: ${a.brief.betreff}\nAnrede: ${a.brief.anrede}\n\n${a.brief.absaetze.map((x) => x.text).join("\n\n")}`;
  return {
    model: BRIEF_MODELL,
    max_tokens: 16000,
    output_config: { effort: BRIEF_EFFORT },
    system: mitGeschmack(datei),
    messages: [
      {
        role: "user",
        content:
          `INSERAT:\n${a.inserat}\n\nLEBENSLAUF:\n${a.schueler.lebenslauf}\n\nZEUGNIS:\n${a.schueler.zeugnis}\n\n` +
          `FAKTEN AUS DEM GESPRÄCH: ${JSON.stringify({ story: a.story ?? null, profil: profilFuerBrief(a.profil) })}\n\n` +
          (a.msgs?.length ? `GESPRÄCH MIT DEM SCHÜLER (nur seine eigenen Aussagen sind Fakten):\n${chatFuerBrief(a.msgs)}\n\n` : "") +
          (a.fehlt?.length ? `LAUT COACH FEHLT NOCH ODER IST ZU DÜNN: ${a.fehlt.join(" · ")}\n\n` : "") +
          `BEWERBUNGSSCHREIBEN:\n${brieftext}\n\n${datei === "beurteilen.md" ? "Wie findest du dieses Schreiben?" : "Gib dem Brief jetzt den letzten Schliff."}`,
      },
    ],
  } as Anthropic.MessageCreateParamsNonStreaming;
}

/**
 * Trennt Beurteilung und Brief. Erwartet <beurteilung> und <brief>; versteht zur Sicherheit auch
 * Überschriften wie «BEURTEILUNG:» und «**BRIEF:**» (mit oder ohne Fettschrift).
 */
export function beurteilungLesen(text: string): { beurteilung: string; brief: ReturnType<typeof schlankLesen> } {
  const tagB = text.match(/<beurteilung>([\s\S]*?)<\/beurteilung>/i);
  const tagF = text.match(/<brief>([\s\S]*?)(<\/brief>|$)/i);
  if (tagF) return { beurteilung: (tagB?.[1] ?? "").trim(), brief: schlankLesen(tagF[1]) };
  const ohneFett = text.replace(/\*\*/g, "");
  const kopf = /^[ \t]*#*[ \t]*BRIEF[ \t]*:?[ \t]*$/im;
  const inline = /(^|\n)[ \t]*#*[ \t]*BRIEF[ \t]*:[ \t]*/i;
  const m = ohneFett.match(kopf) ?? ohneFett.match(inline);
  const vor = m ? ohneFett.slice(0, m.index) : "";
  const nach = m ? ohneFett.slice((m.index ?? 0) + m[0].length) : ohneFett;
  const beurteilung = vor.replace(/^[\s\S]*?BEURTEILUNG[ \t]*:?/i, "").trim();
  return { beurteilung, brief: schlankLesen(nach) };
}

export async function briefNachbessern(
  a: Auftrag & { brief: BriefInhalt },
  client = briefClient(),
): Promise<{ antwort: BriefAntwort; beurteilung: string; verbrauch: Verbrauch }> {
  const r = await senden(client, nachbessernAnfrage(a), "Opus beurteilt und schreibt neu");
  const { beurteilung, brief } = beurteilungLesen(textAus(r));
  if (brief.absaetze.length < 2 || brief.absaetze.some((t) => /BEURTEILUNG|<\/?brief>|^BRIEF\s*:/i.test(t)))
    throw new UngueltigeAntwort("Die Überarbeitung von Opus liess sich nicht sauber vom Kommentar trennen.");
  const { antwort, verbrauch } = await umTextStrukturieren({ ...a, wunsch: undefined }, brief, zaehlen(r.usage), client);
  return { antwort, beurteilung, verbrauch };
}

/** Schreibt (oder ändert) den Brief, danach Redaktion (Standard) oder Lektorat (BRIEF_ABLAUF=lektorat). */
export async function briefSchreiben(
  a: Auftrag,
  client = briefClient(),
): Promise<{ antwort: BriefAntwort; entwurf: string[]; verbrauch: Verbrauch; plan?: string; beurteilung?: string; zweite?: ZweiteFassung }> {
  if (briefAblauf() === "schlank") return schlankSchreiben(a, client);
  const e = await rufen(briefAnfrage(a), client);
  const opus = { ...e.u };
  const sonnet: Zaehler = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  let versuche = e.versuche;
  let antwort = e.antwort;
  let hinweis: string | undefined;
  if (briefAblauf() === "redaktion") {
    const r = await redigieren(e.antwort, client);
    addieren(opus, r.opus);
    addieren(sonnet, r.sonnet);
    antwort = r.antwort;
    hinweis = r.hinweis;
  } else {
    try {
      const check = briefPruefen(e.antwort.brief, a.profil, {});
      const l = await rufen(lektoratAnfrage(a, e.antwort, check), client);
      addieren(opus, l.u);
      versuche += l.versuche;
      antwort = l.antwort;
    } catch (err) {
      if (!(err instanceof UngueltigeAntwort)) throw err;
      hinweis = "(Zweite Prüfung fehlgeschlagen, Entwurf ungeprüft.)";
    }
  }
  if (hinweis) antwort = { ...antwort, brief: { ...antwort.brief, hinweise: [...antwort.brief.hinweise, hinweis].slice(0, 6) } };
  const summe: Zaehler = { ...opus };
  addieren(summe, sonnet);
  return {
    antwort,
    entwurf: e.antwort.brief.absaetze.map((x) => x.text),
    verbrauch: { ...summe, kostenUsd: kosten(opus, BRIEF_MODELL) + kosten(sonnet, MODELL), versuche },
  };
}

/** Kopf des Briefs: Absender aus dem Lebenslauf, Ort und Datum. Die Strasse fehlt in den Testdaten. */
export function briefZusammensetzen(inhalt: BriefInhalt, schueler: Testschueler, version: number, heute = new Date()): Brief {
  const ort = wohnort(schueler.lebenslauf);
  return {
    ...inhalt,
    absender: { name: schueler.name, strasse: "", ort },
    datumZeile: datumZeile(ort, heute),
    version,
  };
}

/* ---------- Prüfung des Briefs ---------- */

export type AbsatzPruefung = {
  status: "belegt" | "aus dem Chat" | "ohne Beleg" | "Beleg fehlt im Profil" | "stützt sich auf Ungeprüftes";
  fehlend: string[];
};

/** Beleg-ID für etwas, das der Schüler erst beim Schreiben im Chat ergänzt hat. */
export const CHAT_BELEG = "chat";

export type BriefPruefung = {
  absaetze: AbsatzPruefung[];
  woerter: number;
  floskeln: string[];
  vermuteteStaerken: string[];
  /** Belege, die im Brief stehen, aber nicht in der Auswahl. Ziel: keine. */
  ausserhalbAuswahl: string[];
};

const FLOSKELN = [
  "hiermit bewerbe ich mich",
  "mit grossem interesse",
  "teamfähig, motiviert",
  "motiviert und belastbar",
  "ich bin teamfähig",
  "würde ich mich sehr freuen",
  "über eine positive antwort",
  "zuverlässig, schnell",
  "motiviert, zuverlässig",
  "gefällt mir, und ich mache gerne",
  "dieser beruf interessiert mich",
  "bei jedem wetter",
  "schwierig war, dass",
  "das hat mir gezeigt, dass",
  ", zeigt mein",
  "danach habe ich",
  "fällt mir leicht",
  "schön aussah",
  "schön aussieht",
  "schön aussehen",
  "wie schön",
  "wie ihr inserat beschreibt",
  "trotz moderner",
];

/**
 * Prüft im Code: Gibt es jeden zitierten Profileintrag? Ist sein Beleg geprüft?
 * Verwendet der Brief vermutete Stärken? Wie lang ist er, und stehen Floskeln drin?
 */
export function briefPruefen(brief: BriefInhalt, profil: Profil, pruefung: Record<string, Pruefung>): BriefPruefung {
  const ids = new Set<string>();
  for (const [k, v] of Object.entries(profil)) if (Array.isArray(v)) for (const e of v as { id: string }[]) ids.add(`${k}:${e.id}`);
  const vermutet = new Set(profil.staerken.filter((s) => s.stand !== "bestätigt").map((s) => `staerken:${s.id}`));

  const absaetze = brief.absaetze.map((a): AbsatzPruefung => {
    if (!a.belege.length) return { status: "ohne Beleg", fehlend: [] };
    const fehlend = a.belege.filter((b) => b !== CHAT_BELEG && !ids.has(b));
    if (fehlend.length) return { status: "Beleg fehlt im Profil", fehlend };
    if (a.belege.some((b) => pruefung[b] === "ungeprüft")) return { status: "stützt sich auf Ungeprüftes", fehlend: [] };
    if (a.belege.includes(CHAT_BELEG)) return { status: "aus dem Chat", fehlend: [] };
    return { status: "belegt", fehlend: [] };
  });
  const text = brief.absaetze.map((a) => a.text).join(" ");
  const klein = text.toLowerCase();
  return {
    absaetze,
    woerter: text.split(/\s+/).filter(Boolean).length,
    floskeln: FLOSKELN.filter((f) => klein.includes(f)),
    vermuteteStaerken: [...new Set(brief.absaetze.flatMap((a) => a.belege).filter((b) => vermutet.has(b)))],
    ausserhalbAuswahl: [...new Set(brief.absaetze.flatMap((a) => a.belege))].filter(
      (b) =>
        b !== CHAT_BELEG && !brief.auswahl.some((x) => x.beleg === b) && !b.startsWith("schnuppern:") && !b.startsWith("bewerbung"),
    ),
  };
}
