import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Antwort, antwortJsonSchema, type Checkliste, type Nachricht, type Phase, type Profil, type Story } from "./schema";
import type { Testschueler } from "./daten";

export const MODELL = process.env.COACH_MODEL || "claude-sonnet-5-5";
export const TTL: "5m" | "1h" = process.env.CACHE_TTL === "1h" ? "1h" : "5m";

/** Preise in USD pro Million Tokens (Stand Dezember 2026, platform.claude.com/docs/en/about-claude/pricing). Nur für die Schätzung in der Testansicht. */
type Preis = { input: number; cacheWrite5m: number; cacheWrite1h: number; cacheRead: number; output: number };
const PREISE: Record<string, Preis> = {
  "claude-sonnet-5-5": { input: 2, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.2, output: 10 },
  "claude-opus-5-5": { input: 4, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2, output: 20 },
};

const promptCache = new Map<string, string>();
/** Liest eine Datei aus prompts/ (einmal pro Serverstart). */
export function promptDatei(name: string): string {
  let t = promptCache.get(name);
  if (!t) {
    t = readFileSync(join(process.cwd(), "prompts", name), "utf8");
    promptCache.set(name, t);
  }
  return t;
}
export const guideline = () => promptDatei("guideline.md");

export type Runde = {
  schueler: Testschueler;
  msgs: Nachricht[];
  profil: Profil;
  check: Checkliste;
  phase: Phase;
  inserat: string;
  hinweis?: string;
  story?: Story | null;
};

export type Verbrauch = {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
  kostenUsd: number;
  versuche: number;
};

const WERKZEUG = "antworten";

/**
 * Baut die Anfrage so, dass Prompt-Caching greift (Hebel 1):
 * zuerst die festen Teile (Guideline, Unterlagen, Inserat), dann der Verlauf
 * (eine Nachricht pro Block, damit der Anfang gleich bleibt), zuletzt der aktuelle Stand.
 */
export function anfrageBauen(r: Runde): Anthropic.MessageCreateParamsNonStreaming {
  const cc = { type: "ephemeral" as const, ttl: TTL };
  const unterlagen =
    `LEBENSLAUF (hinterlegt):\n${r.schueler.lebenslauf}\n\n` +
    `ZEUGNIS (hinterlegt):\n${r.schueler.zeugnis}\n\n` +
    `INSERAT: ${r.inserat || "(noch keines eingefügt)"}`;

  const verlauf: Anthropic.TextBlockParam[] = [{ type: "text", text: "GESPRÄCH BISHER:" }];
  if (!r.msgs.length) {
    verlauf.push({ type: "text", text: "(noch kein Gespräch: Begrüsse kurz mit Vornamen und beginne mit A1: Wunschberuf klären)" });
  }
  for (const m of r.msgs) {
    verlauf.push({ type: "text", text: m.r === "c" ? `Coach: ${m.t}` : `Schüler (Nachricht ${m.n}): ${m.t}` });
  }
  verlauf[verlauf.length - 1] = { ...verlauf[verlauf.length - 1], cache_control: cc };

  const stand =
    `AKTUELLE PHASE: ${r.phase}\n` +
    `AKTUELLES PROFIL: ${JSON.stringify(r.profil)}\n` +
    `AKTUELLE CHECKLISTE: ${JSON.stringify(r.check)}\n` +
    `AKTUELLER STORY-PLAN: ${r.story ? JSON.stringify(r.story) : "(noch leer)"}\n` +
    (r.hinweis ? `HINWEIS: ${r.hinweis}\n` : "") +
    `Antworte jetzt ausschliesslich mit einem Aufruf des Werkzeugs «${WERKZEUG}», ohne Text davor oder danach. Melde nur Änderungen am Profil und an der Checkliste.`;

  return {
    model: MODELL,
    max_tokens: 6000,
    // Neuere Modelle denken immer mit. «low» reicht für ein Gespräch und hält Kosten und Wartezeit tief.
    output_config: { effort: "low" },
    system: [
      { type: "text", text: guideline(), cache_control: cc },
      { type: "text", text: unterlagen, cache_control: cc },
    ],
    tools: [
      {
        name: WERKZEUG,
        description: "Deine Antwort an den Schüler und die Änderungen am Profil, im festen Schema.",
        input_schema: antwortJsonSchema() as Anthropic.Tool.InputSchema,
      },
    ],
    // Neuere Modelle (z. B. claude-sonnet-5-5) lehnen ein erzwungenes Werkzeug ab. Der Prompt verlangt das
    // Werkzeug, Zod prüft die Antwort, und bei einer Antwort ohne Werkzeug fragt der Server einmal nach.
    tool_choice: { type: "auto" },
    messages: [{ role: "user", content: [...verlauf, { type: "text", text: stand }] }],
  };
}

/** Unbekannte Modelle werden mit den Preisen von Sonnet 5.5 geschätzt. */
export function kosten(u: Omit<Verbrauch, "kostenUsd" | "versuche">, modell: string = MODELL): number {
  const PREIS = PREISE[modell] ?? PREISE["claude-sonnet-5-5"];
  const w = TTL === "1h" ? PREIS.cacheWrite1h : PREIS.cacheWrite5m;
  return (u.input * PREIS.input + u.cacheWrite * w + u.cacheRead * PREIS.cacheRead + u.output * PREIS.output) / 1e6;
}

/** Fragt Claude, prüft die Antwort mit Zod und fragt bei einer kaputten Antwort einmal nach. */
export async function runde(r: Runde, client = new Anthropic()): Promise<{ antwort: Antwort; verbrauch: Verbrauch }> {
  const anfrage = anfrageBauen(r);
  const u = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  let fehler = "";
  for (let versuch = 1; versuch <= 2; versuch++) {
    const a: Anthropic.MessageCreateParamsNonStreaming = fehler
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
    const res = await client.messages.create(a);
    u.input += res.usage.input_tokens;
    u.cacheWrite += res.usage.cache_creation_input_tokens ?? 0;
    u.cacheRead += res.usage.cache_read_input_tokens ?? 0;
    u.output += res.usage.output_tokens;
    const block = res.content.find((b) => b.type === "tool_use");
    const ok = Antwort.safeParse(block && "input" in block ? block.input : null);
    if (ok.success) return { antwort: ok.data, verbrauch: { ...u, kostenUsd: kosten(u), versuche: versuch } };
    fehler = !block
      ? `Du hast das Werkzeug «${WERKZEUG}» nicht benutzt. Antworte nur mit dem Werkzeug`
      : ok.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; ");
  }
  throw new UngueltigeAntwort(fehler);
}

export class UngueltigeAntwort extends Error {}
