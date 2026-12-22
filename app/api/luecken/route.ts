import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { angemeldet } from "@/lib/auth";
import { ZuLangsam } from "@/lib/brief";
import { findeSchueler, mitBeruf } from "@/lib/daten";
import { lueckenFinden } from "@/lib/luecken";
import { Nachricht, Story } from "@/lib/schema";

export const runtime = "nodejs";
// Ein Opus-Aufruf, der das ganze Gespräch liest (Grenze im Code: 100 Sekunden).
export const maxDuration = 120;

const Anfrage = z.object({
  pid: z.string().max(40),
  msgs: z.array(Nachricht).max(1000),
  inserat: z.string().max(20000),
  story: Story.nullish(),
  fehlt: z.array(z.string().max(200)).max(10).optional(),
  beruf: z.string().max(120).nullish(),
});

/** Testschalter «Rückfragen vor dem Brief»: Opus nennt höchstens drei Lücken mit je einer Frage an den Schüler. */
export async function POST(req: Request) {
  if (!angemeldet(req)) return Response.json({ fehler: "nicht_angemeldet" }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ fehler: "kein_schluessel" }, { status: 500 });

  const a = Anfrage.safeParse(await req.json().catch(() => null));
  if (!a.success) return Response.json({ fehler: "ungueltige_anfrage" }, { status: 400 });
  if (!a.data.inserat.trim()) return Response.json({ fehler: "kein_inserat" }, { status: 400 });
  const gefunden = findeSchueler(a.data.pid);
  const schueler = gefunden && mitBeruf(gefunden, a.data.beruf);
  if (!schueler) return Response.json({ fehler: "unbekannter_schueler" }, { status: 400 });

  try {
    const { luecken, verbrauch } = await lueckenFinden({ schueler, inserat: a.data.inserat, msgs: a.data.msgs, story: a.data.story ?? null, fehlt: a.data.fehlt });
    return Response.json({ luecken, verbrauch });
  } catch (e) {
    if (e instanceof ZuLangsam) return Response.json({ fehler: "schritt_zu_langsam", stand: e.stand }, { status: 504 });
    if (e instanceof Anthropic.RateLimitError) return Response.json({ fehler: "zu_viele_anfragen" }, { status: 429 });
    if (e instanceof Anthropic.APIError) {
      console.error("Anthropic API", e.status, e.message);
      return Response.json({ fehler: "ki_fehler", status: e.status ?? null, detail: e.message.slice(0, 300) }, { status: 502 });
    }
    console.error(e);
    return Response.json({ fehler: "unbekannt", detail: e instanceof Error ? e.message.slice(0, 300) : null }, { status: 500 });
  }
}
