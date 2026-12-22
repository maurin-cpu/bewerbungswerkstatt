import Anthropic from "@anthropic-ai/sdk";
import { kosten, promptDatei, type Verbrauch } from "./coach";
import { BRIEF_EFFORT, BRIEF_MODELL, chatFuerBrief, senden, textAus, zaehlen } from "./brief";
import type { Testschueler } from "./daten";
import type { Nachricht, Story } from "./schema";

/**
 * Testschalter «Rückfragen vor dem Brief» (standardmässig aus): Ist das Profil bereit, liest Opus Gespräch und
 * Inserat und nennt höchstens drei Lücken mit je einer Frage (prompts/luecken.md). Der Coach stellt die Fragen,
 * erst danach kommt der Brief. Gemessen im Optimierungs-Loop (scripts/loop/ergebnisse-schritt1-3.md).
 */
export type LueckenAuftrag = { schueler: Testschueler; inserat: string; msgs: Nachricht[]; story?: Story | null; fehlt?: string[] };

/** Was Opus für die Rückfragen liest: Unterlagen, Inserat, Gespräch, Story-Plan und die Liste «fehlt» des Coachs. */
export function lueckenUnterlagen(a: LueckenAuftrag): string {
  return (
    `LEBENSLAUF:\n${a.schueler.lebenslauf}\n\nZEUGNIS:\n${a.schueler.zeugnis}\n\nINSERAT:\n${a.inserat}\n\n` +
    `GESPRÄCH MIT DEM SCHÜLER:\n${chatFuerBrief(a.msgs)}\n\nSTORY-PLAN DES COACHS: ${JSON.stringify(a.story ?? null)}\n` +
    (a.fehlt?.length ? `\nLAUT COACH FEHLT NOCH: ${a.fehlt.join(" · ")}\n` : "")
  );
}

export function lueckenAnfrage(a: LueckenAuftrag): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model: BRIEF_MODELL,
    max_tokens: 8000,
    output_config: { effort: BRIEF_EFFORT },
    system: promptDatei("luecken.md").trim(),
    messages: [{ role: "user", content: lueckenUnterlagen(a) }],
  } as Anthropic.MessageCreateParamsNonStreaming;
}

/** Der Text zwischen <luecken> und </luecken>. Leer, wenn nichts fehlt oder die Antwort nicht lesbar ist. */
export function lueckenLesen(text: string): string {
  const m = text.match(/<luecken>([\s\S]*?)<\/luecken>/i)?.[1].trim() ?? "";
  return !m || /^keine/i.test(m) ? "" : m.slice(0, 2500);
}

/** Der Hinweis an den Coach, solange er die Rückfragen stellt. Geht bei jeder Runde mit, bis er die Phase auf «fertig» setzt. */
export function rueckfragenHinweis(luecken: string): string {
  return (
    `Der Briefschreiber hat das Gespräch gelesen. Für einen sehr guten Brief fehlt ihm noch:\n${luecken}\n` +
    "Stell diese Fragen jetzt der Reihe nach, eine pro Nachricht, in deinen Worten und mit einem halben Satz, warum du fragst. " +
    "Fehlt in einer Antwort der Ausgang oder das Wichtigste, frag einmal nach. Danach bedankst du dich kurz und setzt die Phase auf «fertig», ohne nochmals zusammenzufassen."
  );
}

/** Ein Opus-Aufruf, höchstens 100 Sekunden. Gibt die Lücken als Text zurück (leer = keine Rückfragen nötig). */
export async function lueckenFinden(a: LueckenAuftrag, client = new Anthropic({ timeout: 110_000, maxRetries: 0 })): Promise<{ luecken: string; verbrauch: Verbrauch }> {
  const r = await senden(client, lueckenAnfrage(a), "Opus sucht Lücken für Rückfragen", 100);
  const u = zaehlen(r.usage);
  return { luecken: lueckenLesen(textAus(r)), verbrauch: { ...u, kostenUsd: kosten(u, BRIEF_MODELL), versuche: 1 } };
}
