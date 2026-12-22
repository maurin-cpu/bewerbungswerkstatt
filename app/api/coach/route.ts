import Anthropic from "@anthropic-ai/sdk";
import { angemeldet } from "@/lib/auth";
import { runde, UngueltigeAntwort } from "@/lib/coach";
import { findeSchueler, mitBeruf } from "@/lib/daten";
import { rueckfragenHinweis } from "@/lib/luecken";
import { aenderungenAnwenden, checklisteAnwenden, profilBereinigen, profilPruefen } from "@/lib/profil";
import { Anfrage } from "@/lib/schema";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!angemeldet(req)) return Response.json({ fehler: "nicht_angemeldet" }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ fehler: "kein_schluessel" }, { status: 500 });

  const roh = await req.json().catch(() => null);
  const a = Anfrage.safeParse(roh);
  if (!a.success) return Response.json({ fehler: "ungueltige_anfrage" }, { status: 400 });
  const gefunden = findeSchueler(a.data.pid);
  const schueler = gefunden && mitBeruf(gefunden, a.data.beruf);
  if (!schueler) return Response.json({ fehler: "unbekannter_schueler" }, { status: 400 });

  const profil = profilBereinigen(a.data.profil);
  try {
    // Testschalter «Rückfragen vor dem Brief»: Solange der Coach die Lücken abfragt, ersetzt dieser Hinweis den des Browsers.
    const { rueckfragen, ...daten } = a.data;
    const hinweis = rueckfragen?.trim() ? rueckfragenHinweis(rueckfragen.trim()) : daten.hinweis;
    const { antwort, verbrauch } = await runde({ ...daten, hinweis, schueler, profil });
    const { profil: neuesProfil, neu } = aenderungenAnwenden(profil, antwort.aenderungen);
    const check = checklisteAnwenden(a.data.check, antwort.checkliste);
    const pruefung = profilPruefen(neuesProfil, a.data.msgs, schueler);
    return Response.json({
      nachricht: antwort.nachricht,
      vorschlaege: antwort.vorschlaege,
      mehrfach: antwort.mehrfach,
      phase: antwort.phase,
      verlauf: antwort.verlauf,
      fehlt: antwort.fuer_brief_fehlt,
      story: antwort.story ?? a.data.story ?? null,
      profil: neuesProfil,
      check,
      neu,
      pruefung,
      verbrauch,
    });
  } catch (e) {
    if (e instanceof UngueltigeAntwort) return Response.json({ fehler: "antwort_ungueltig" }, { status: 502 });
    if (e instanceof Anthropic.RateLimitError) return Response.json({ fehler: "zu_viele_anfragen" }, { status: 429 });
    if (e instanceof Anthropic.APIError) {
      console.error("Anthropic API", e.status, e.message);
      return Response.json({ fehler: "ki_fehler", status: e.status ?? null, detail: e.message.slice(0, 300) }, { status: 502 });
    }
    console.error(e);
    return Response.json({ fehler: "unbekannt", detail: e instanceof Error ? e.message.slice(0, 300) : null }, { status: 500 });
  }
}
