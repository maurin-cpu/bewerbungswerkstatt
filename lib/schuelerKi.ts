import Anthropic from "@anthropic-ai/sdk";
import { kosten, MODELL, promptDatei, type Verbrauch } from "./coach";
import type { Testschueler } from "./daten";
import type { Nachricht } from "./schema";

/** Modell für den KI-Schüler im Testmodus. Standard: dasselbe wie der Coach. */
export const SCHUELER_MODELL = process.env.SCHUELER_MODEL || MODELL;

/** Anfrage für die nächste Antwort des KI-Schülers (Rolle: mittelmässiger Realschüler). */
export function schuelerAnfrage(s: Testschueler, msgs: Nachricht[], vorschlaege: string[]): Anthropic.MessageCreateParamsNonStreaming {
  const verlauf = msgs.map((m) => (m.r === "c" ? `Coach: ${m.t}` : `Du: ${m.t}`)).join("\n");
  return {
    model: SCHUELER_MODELL,
    max_tokens: 300,
    system:
      `${promptDatei("schueler.md").trim()}\n\nDEINE ROLLE: ${s.name}. ${s.rolle}\n\n` +
      `DEIN LEBENSLAUF:\n${s.lebenslauf}\n\nDEIN ZEUGNIS:\n${s.zeugnis}`,
    messages: [
      {
        role: "user",
        content: `${verlauf || "(Der Chat hat noch nicht begonnen.)"}\n\n${vorschlaege.length ? `Antippvorschläge: ${vorschlaege.join(" | ")}\n` : ""}Deine nächste Nachricht:`,
      },
    ],
  };
}

export async function schuelerAntworten(
  s: Testschueler,
  msgs: Nachricht[],
  vorschlaege: string[],
  client = new Anthropic(),
): Promise<{ text: string; verbrauch: Verbrauch }> {
  const res = await client.messages.create(schuelerAnfrage(s, msgs, vorschlaege));
  const b = res.content.find((x) => x.type === "text");
  const text = (b && "text" in b ? b.text : "").trim().replace(/^["«„]|["»“]$/g, "") || "weiss nicht";
  const u = {
    input: res.usage.input_tokens,
    cacheWrite: res.usage.cache_creation_input_tokens ?? 0,
    cacheRead: res.usage.cache_read_input_tokens ?? 0,
    output: res.usage.output_tokens,
  };
  return { text: text.slice(0, 1000), verbrauch: { ...u, kostenUsd: kosten(u, SCHUELER_MODELL), versuche: 1 } };
}
