import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { angemeldet } from "@/lib/auth";
import { BriefInhalt, briefPruefen, briefSchreiben, briefNachbessern, briefZusammensetzen } from "@/lib/brief";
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
  beruf: z.string().max(120).nullish(),
  /** «nachbessern»: Opus beurteilt den Brief und schreibt ihn neu (Knopf in der Testansicht). */
  modus: z.enum(["schreiben", "nachbessern"]).optional(),
  /** Testschalter: Opus bekommt beim Schreiben den Chatverlauf als Hauptquelle. */
  mitChat: z.boolean().optional(),
  /** Testschalter: Opus füllt vor dem Brief ein festes Gerüst (Plan) aus. */
  mitPlan: z.boolean().optional(),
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
  try {
    const auftrag = { schueler, profil, inserat: a.data.inserat, brief: a.data.brief, wunsch: a.data.wunsch, story: a.data.story ?? null, msgs: a.data.mitChat ? a.data.msgs : undefined, plan: !!a.data.mitPlan };
    let antwort, verbrauch, entwurf: string[] = [], beurteilung: string | undefined, plan: string | undefined;
    if (a.data.modus === "nachbessern" && a.data.brief) {
      ({ antwort, verbrauch, beurteilung } = await briefNachbessern({ ...auftrag, brief: a.data.brief }));
      entwurf = a.data.brief.absaetze.map((x) => x.text);
    } else {
      ({ antwort, entwurf, verbrauch, plan } = await briefSchreiben(auftrag));
    }
    const brief = { ...briefZusammensetzen(antwort.brief, schueler, (a.data.version ?? 0) + 1), entwurf, beurteilung, plan };
    const pruefung = briefPruefen(antwort.brief, profil, profilPruefen(profil, a.data.msgs, schueler));
    return Response.json({ nachricht: antwort.nachricht, vorschlaege: antwort.vorschlaege, brief, pruefung, verbrauch });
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
