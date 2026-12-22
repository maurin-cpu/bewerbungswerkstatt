import { briefAlsText } from "./briefText";
import { mitBeruf, type Testschueler } from "./daten";
import type { Zustand } from "./zustand";

/** Schalter der Testansicht, wie sie beim Speichern stehen. */
export type LaufSchalter = { kiSchueler: boolean; mitChat: boolean; mitPlan: boolean; rueckfragen?: boolean; zweiFassungen?: boolean };

/** Alles zu einem Testlauf: Unterlagen, Inserat, Chat, Profil, Story-Plan, Brief und Prüfungen. */
export function laufDaten(z: Zustand, schueler: Testschueler, beruf: string, schalter: LaufSchalter, jetzt = new Date()) {
  const s = mitBeruf(schueler, beruf);
  return {
    gespeichert: jetzt.toISOString(),
    testschueler: { id: s.id, name: s.name, rolle: s.rolle },
    beruf: beruf.trim() || null,
    schalter,
    lebenslauf: s.lebenslauf,
    zeugnis: s.zeugnis,
    inserat: z.inserat,
    phase: z.phase,
    msgs: z.msgs,
    story: z.story ?? null,
    fehlt: z.fehlt ?? [],
    rueckfragen: z.rueck ?? null,
    profil: z.profil,
    pruefung: z.pruefung,
    check: z.check,
    brief: z.brief,
    briefText: z.brief ? briefAlsText(z.brief) : "",
    briefPruefung: z.briefPruefung,
    log: z.log,
    verbrauch: z.verbrauch,
  };
}

/** Dateiname mit Datum, Uhrzeit und Beruf, z. B. «2026-12-21_19-40-05_baupraktiker-eba.json». */
export function laufDateiname(z: Zustand, beruf: string, jetzt = new Date()): string {
  const zwei = (n: number) => String(n).padStart(2, "0");
  const zeit =
    `${jetzt.getFullYear()}-${zwei(jetzt.getMonth() + 1)}-${zwei(jetzt.getDate())}` +
    `_${zwei(jetzt.getHours())}-${zwei(jetzt.getMinutes())}-${zwei(jetzt.getSeconds())}`;
  const name = (z.profil.bewerbung.beruf || beruf || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `${zeit}${name ? `_${name}` : ""}.json`;
}

/** Fester Ordner im Projekt. Darin liegt pro Testschüler ein Unterordner. */
export const LAUF_ORDNER = "data/laeufe";

/**
 * Speichert einen Lauf als JSON-Datei unter data/laeufe/<Testschüler>/ (über /api/lauf). Das geht nur,
 * wenn die App lokal läuft. Sonst (z. B. auf Vercel) lädt der Browser die Datei herunter.
 * Gibt die Meldung für die Testansicht zurück.
 */
export async function laufSpeichern(pid: string, datei: string, daten: unknown): Promise<string> {
  try {
    const r = await fetch("/api/lauf", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pid, datei, daten }) });
    const d = (await r.json().catch(() => null)) as { pfad?: string } | null;
    if (r.ok && d?.pfad) return `Gespeichert: ${d.pfad}`;
  } catch {
    // Server nicht erreichbar: unten herunterladen.
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(daten, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${pid}_${datei}`;
  a.click();
  URL.revokeObjectURL(url);
  return `Im Projektordner speichern geht nur, wenn die App lokal läuft (npm run dev). Die Datei ${pid}_${datei} liegt bei den Downloads; leg sie von Hand unter ${LAUF_ORDNER}/${pid}/ ab.`;
}
