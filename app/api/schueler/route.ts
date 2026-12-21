import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { angemeldet } from "@/lib/auth";
import { findeSchueler, mitBeruf } from "@/lib/daten";
import { Nachricht } from "@/lib/schema";
import { schuelerAntworten } from "@/lib/schuelerKi";

export const runtime = "nodejs";
export const maxDuration = 60;

const Anfrage = z.object({
  pid: z.string().max(40),
  msgs: z.array(Nachricht).max(1000),
  vorschlaege: z.array(z.string().max(80)).max(12).default([]),
  beruf: z.string().max(120).nullish(),
});

/** Testmodus: Die KI spielt den Schüler und schreibt seine nächste Antwort. */
export async function POST(req: Request) {
  if (!angemeldet(req)) return Response.json({ fehler: "nicht_angemeldet" }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ fehler: "kein_schluessel" }, { status: 500 });
  const a = Anfrage.safeParse(await req.json().catch(() => null));
  if (!a.success) return Response.json({ fehler: "ungueltige_anfrage" }, { status: 400 });
  const gefunden = findeSchueler(a.data.pid);
  const schueler = gefunden && mitBeruf(gefunden, a.data.beruf);
  if (!schueler) return Response.json({ fehler: "unbekannter_schueler" }, { status: 400 });
  try {
    const { text, verbrauch } = await schuelerAntworten(schueler, a.data.msgs, a.data.vorschlaege);
    return Response.json({ text, verbrauch });
  } catch (e) {
    if (e instanceof Anthropic.APIError) return Response.json({ fehler: "ki_fehler", status: e.status ?? null, detail: e.message.slice(0, 300) }, { status: 502 });
    return Response.json({ fehler: "unbekannt" }, { status: 500 });
  }
}
