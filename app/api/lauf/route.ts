import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { angemeldet } from "@/lib/auth";
import { findeSchueler } from "@/lib/daten";
import { LAUF_ORDNER } from "@/lib/lauf";

export const runtime = "nodejs";

const Anfrage = z.object({
  pid: z.string().max(40),
  /** Nur Kleinbuchstaben, Ziffern, Binde- und Unterstrich: kein Pfad ausserhalb des Ordners möglich. */
  datei: z.string().regex(/^[a-z0-9_-]{1,80}\.json$/),
  daten: z.record(z.string(), z.unknown()),
});

/**
 * Speichert einen Testlauf als Datei unter data/laeufe/<Testschüler>/. Nur auf Knopfdruck in der Testansicht.
 * Geht nur lokal (npm run dev): Auf Vercel lässt sich im Projekt nichts schreiben, dann lädt der Browser die Datei herunter.
 */
export async function POST(req: Request) {
  if (!angemeldet(req)) return Response.json({ fehler: "nicht_angemeldet" }, { status: 401 });
  const a = Anfrage.safeParse(await req.json().catch(() => null));
  if (!a.success) return Response.json({ fehler: "ungueltige_anfrage" }, { status: 400 });
  if (!findeSchueler(a.data.pid)) return Response.json({ fehler: "unbekannter_schueler" }, { status: 400 });
  if (process.env.VERCEL) return Response.json({ fehler: "nur_lokal" }, { status: 501 });
  try {
    const ordner = join(process.cwd(), ...LAUF_ORDNER.split("/"), a.data.pid);
    await mkdir(ordner, { recursive: true });
    await writeFile(join(ordner, a.data.datei), JSON.stringify(a.data.daten, null, 2), "utf8");
    return Response.json({ pfad: `${LAUF_ORDNER}/${a.data.pid}/${a.data.datei}` });
  } catch (e) {
    console.error("Lauf speichern", e);
    return Response.json({ fehler: "schreiben_fehlgeschlagen" }, { status: 500 });
  }
}
