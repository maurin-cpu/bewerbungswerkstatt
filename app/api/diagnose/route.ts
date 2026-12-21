import Anthropic from "@anthropic-ai/sdk";
import { angemeldet } from "@/lib/auth";
import { BRIEF_MODELL } from "@/lib/brief";
import { MODELL } from "@/lib/coach";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

/**
 * Diagnose fürs Team: im Browser /api/diagnose öffnen. Zeigt Zeile für Zeile, ob der Server antwortet,
 * ob Antworten laufend ankommen und wie lange kleine Aufrufe an Sonnet und Opus dauern. Keine Schülerdaten.
 */
export async function GET(req: Request) {
  if (!angemeldet(req)) return new Response("Nicht angemeldet. Zuerst die App öffnen und anmelden.\n", { status: 401 });
  const enc = new TextEncoder();
  const start = Date.now();
  const stream = new ReadableStream<Uint8Array>({
    async start(c) {
      const zeile = (t: string) => c.enqueue(enc.encode(`[${((Date.now() - start) / 1000).toFixed(1)} s] ${t}\n`));
      // Füllzeichen, damit der Browser sofort anzeigt statt zu sammeln.
      c.enqueue(enc.encode(" ".repeat(2048) + "\n"));
      zeile("1 Server erreicht.");
      zeile(`  Schlüssel vorhanden: ${process.env.ANTHROPIC_API_KEY ? "ja" : "NEIN"} | Chat-Modell: ${MODELL} | Brief-Modell: ${BRIEF_MODELL}`);
      zeile(`  BRIEF_ABLAUF: ${process.env.BRIEF_ABLAUF ?? "(Standard)"} | BRIEF_EFFORT: ${process.env.BRIEF_EFFORT ?? "(Standard)"} | Region: ${process.env.VERCEL_REGION ?? "?"} | Stand: ${process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "?"}`);
      await new Promise((r) => setTimeout(r, 3000));
      zeile("2 Drei Sekunden später. (Erscheint diese Zeile erst am Schluss zusammen mit allen anderen, kommen Antworten nicht laufend an.)");

      const client = new Anthropic({ timeout: 40_000, maxRetries: 0 });
      const probe = async (name: string, anfrage: Record<string, unknown>, grenze: number) => {
        const t0 = Date.now();
        const sek = () => ((Date.now() - t0) / 1000).toFixed(1);
        let erstes = "";
        let zeichen = 0;
        try {
          const s = client.messages.stream(anfrage as unknown as Anthropic.MessageCreateParamsNonStreaming);
          const wecker = setTimeout(() => s.abort(), grenze * 1000);
          s.on("streamEvent", (e) => {
            if (!erstes) erstes = sek();
            if (e.type === "content_block_delta") {
              const d = e.delta as { text?: string; thinking?: string };
              zeichen += (d.text ?? d.thinking ?? "").length;
            }
          });
          const m = await s.finalMessage().finally(() => clearTimeout(wecker));
          zeile(`${name}: OK nach ${sek()} s (erstes Zeichen nach ${erstes} s, ${zeichen} Zeichen, ${m.usage.output_tokens} Tokens, Ende: ${m.stop_reason})`);
        } catch (e) {
          const status = e instanceof Anthropic.APIError ? ` HTTP ${e.status}` : "";
          zeile(`${name}: FEHLER nach ${sek()} s (erstes Zeichen: ${erstes || "keines"}, ${zeichen} Zeichen)${status}: ${e instanceof Error ? `${e.name}: ${e.message.slice(0, 300)}` : "unbekannt"}`);
        }
      };
      const frage = [{ role: "user", content: "Antworte nur mit dem Wort OK." }];
      await probe(`3 Sonnet klein (${MODELL})`, { model: MODELL, max_tokens: 50, messages: frage }, 30);
      await probe(`4 Opus klein (${BRIEF_MODELL})`, { model: BRIEF_MODELL, max_tokens: 50, messages: frage }, 30);
      await probe(
        `5 Opus wie beim Brief (Denktiefe ${process.env.BRIEF_EFFORT || "medium"}, max. 16000 Tokens)`,
        { model: BRIEF_MODELL, max_tokens: 16000, output_config: { effort: process.env.BRIEF_EFFORT || "medium" }, messages: [{ role: "user", content: "Schreib drei Sätze darüber, warum Pünktlichkeit in einer Lehre wichtig ist." }] },
        45,
      );
      zeile("Fertig.");
      c.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}
