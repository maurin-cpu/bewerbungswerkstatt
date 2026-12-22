import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { angemeldet } from "@/lib/auth";
import { BriefInhalt, briefPruefen, briefSchreiben, briefNachbessern, briefZusammensetzen, mitFortschritt, ZuLangsam, type ZweiteFassung } from "@/lib/brief";
import { UngueltigeAntwort } from "@/lib/coach";
import { findeSchueler, mitBeruf } from "@/lib/daten";
import { profilBereinigen, profilPruefen } from "@/lib/profil";
import { Nachricht , Story } from "@/lib/schema";

export const runtime = "nodejs";
// Zwei Aufrufe (Schreiben, Prüfen) mit Opus brauchen mehr Zeit.
export const maxDuration = 300;

const Anfrage = z.object({
  pid: z.string().max(40),
  msgs: z.array(Nachricht).max(1000),
  profil: z.unknown(),
  inserat: z.string().max(20000),
  brief: BriefInhalt.optional(),
  version: z.number().int().min(0).max(1000).optional(),
  wunsch: z.string().max(1000).optional(),
  story: Story.nullish(),
  /** Was laut Coach für einen guten Brief noch fehlt («fuer_brief_fehlt»). */
  fehlt: z.array(z.string().max(200)).max(10).optional(),
  beruf: z.string().max(120).nullish(),
  /** «nachbessern»: Opus beurteilt den Brief und schreibt ihn neu (Knopf in der Testansicht). */
  modus: z.enum(["schreiben", "nachbessern"]).optional(),
  /** Testschalter: Opus bekommt beim Schreiben den Chatverlauf als Hauptquelle. */
  mitChat: z.boolean().optional(),
  /** Testschalter: Opus füllt vor dem Brief ein festes Gerüst (Plan) aus. */
  mitPlan: z.boolean().optional(),
  /** Testschalter: Opus schreibt zwei Fassungen, ein weiterer Aufruf wählt die bessere. */
  zweiFassungen: z.boolean().optional(),
  /** Der Coach hat vor dem Brief Rückfragen gestellt (Testschalter «Rückfragen vor dem Brief»). */
  nachgefragt: z.boolean().optional(),
});

/** Schreibt das Bewerbungsschreiben aus dem Profil, oder ändert es nach dem Wunsch des Schülers. */
export async function POST(req: Request) {
  if (!angemeldet(req)) return Response.json({ fehler: "nicht_angemeldet" }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return Response.json({ fehler: "kein_schluessel" }, { status: 500 });

  const a = Anfrage.safeParse(await req.json().catch(() => null));
  if (!a.success) {
    const detail = a.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    console.error("Brief: ungültige Anfrage", detail);
    return Response.json({ fehler: "ungueltige_anfrage", detail }, { status: 400 });
  }
  if (!a.data.inserat.trim()) return Response.json({ fehler: "kein_inserat" }, { status: 400 });
  const gefunden = findeSchueler(a.data.pid);
  const schueler = gefunden && mitBeruf(gefunden, a.data.beruf);
  if (!schueler) return Response.json({ fehler: "unbekannter_schueler" }, { status: 400 });
  if (a.data.modus === "nachbessern" && !a.data.brief) return Response.json({ fehler: "ungueltige_anfrage", detail: "Kein Brief zum Nachbessern" }, { status: 400 });
  if (a.data.modus !== "nachbessern" && a.data.brief && !a.data.wunsch?.trim()) return Response.json({ fehler: "ungueltige_anfrage", detail: "Änderungswunsch fehlt" }, { status: 400 });

  const profil = profilBereinigen(a.data.profil);
  const daten = a.data;
  const arbeiten = async (): Promise<Record<string, unknown>> => {
  try {
    const auftrag = { schueler, profil, inserat: daten.inserat, brief: daten.brief, wunsch: daten.wunsch, story: daten.story ?? null, fehlt: daten.fehlt, msgs: daten.mitChat ? daten.msgs : undefined, plan: !!daten.mitPlan, zwei: !!daten.zweiFassungen, nachgefragt: !!daten.nachgefragt };
    let antwort, verbrauch, entwurf: string[] = [], beurteilung: string | undefined, plan: string | undefined, zweite: ZweiteFassung | undefined;
    if (daten.modus === "nachbessern" && daten.brief) {
      ({ antwort, verbrauch, beurteilung } = await briefNachbessern({ ...auftrag, brief: daten.brief }));
      entwurf = daten.brief.absaetze.map((x) => x.text);
    } else {
      ({ antwort, entwurf, verbrauch, plan, beurteilung, zweite } = await briefSchreiben(auftrag));
    }
    const brief = { ...briefZusammensetzen(antwort.brief, schueler, (daten.version ?? 0) + 1), entwurf, beurteilung, plan, zweite };
    const pruefung = briefPruefen(antwort.brief, profil, profilPruefen(profil, daten.msgs, schueler));
    return { nachricht: antwort.nachricht, vorschlaege: antwort.vorschlaege, brief, pruefung, verbrauch };
  } catch (e) {
    if (e instanceof UngueltigeAntwort) return { fehler: "antwort_ungueltig", http: 502 };
    if (e instanceof ZuLangsam) return { fehler: "schritt_zu_langsam", stand: e.stand, http: 504 };
    if (e instanceof Anthropic.APIConnectionTimeoutError) return { fehler: "ki_zu_langsam", http: 504 };
    if (e instanceof Anthropic.RateLimitError) return { fehler: "zu_viele_anfragen", http: 429 };
    if (e instanceof Anthropic.APIError) {
      console.error("Anthropic API", e.status, e.message);
      return { ...{ fehler: "ki_fehler", status: e.status ?? null, detail: e.message.slice(0, 300) }, http: 502 };
    }
    console.error(e);
    return { ...{ fehler: "unbekannt", detail: e instanceof Error ? e.message.slice(0, 300) : null }, http: 500 };
  }
  };

  // Der Brief braucht oft über eine Minute. Der Server schickt deshalb Zeile für Zeile JSON: alle paar
  // Sekunden den Zwischenstand ({"status": …}), in der letzten Zeile das Ergebnis. So bleibt die Verbindung
  // offen und die App zeigt, bei welchem Schritt die KI steht. Fehler stehen im Feld «fehler» (HTTP 200).
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(c) {
      let offen = true;
      const zeile = (o: unknown) => {
        if (!offen) return;
        try {
          c.enqueue(enc.encode(JSON.stringify(o) + "\n"));
        } catch {
          offen = false;
        }
      };
      zeile({ status: { schritt: "Anfrage angekommen", sek: 0, zeichen: 0 } });
      try {
        zeile(await mitFortschritt((f) => zeile({ status: f }), arbeiten));
      } catch (e) {
        console.error(e);
        zeile({ fehler: "unbekannt", http: 500 });
      } finally {
        offen = false;
        c.close();
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}
