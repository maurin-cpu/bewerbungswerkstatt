import {
  LISTEN,
  LISTEN_NAMEN,
  leeresProfil,
  type Aenderung,
  type Checkliste,
  type ListenName,
  type Nachricht,
  type Profil,
} from "./schema";

/** Profil aus dem Browser übernehmen, Unbekanntes verwerfen. */
export function profilBereinigen(roh: unknown): Profil {
  const p = leeresProfil();
  if (!roh || typeof roh !== "object") return p;
  const r = roh as Record<string, unknown>;
  if (r.basis && typeof r.basis === "object") p.basis = { ...(r.basis as Profil["basis"]) };
  if (r.bewerbung && typeof r.bewerbung === "object") p.bewerbung = { ...(r.bewerbung as Profil["bewerbung"]) };
  for (const name of LISTEN_NAMEN) {
    const liste = r[name];
    if (!Array.isArray(liste)) continue;
    for (const e of liste) {
      const ok = LISTEN[name].safeParse(e);
      const eid = (e as { id?: unknown })?.id;
      if (ok.success && typeof eid === "string") (p[name] as unknown[]).push({ ...ok.data, id: eid });
    }
  }
  return p;
}

/** Änderungen der KI auf das Profil anwenden (Hebel 2: die KI meldet nur Änderungen). */
export function aenderungenAnwenden(profil: Profil, aenderungen: Aenderung[]): { profil: Profil; neu: string[] } {
  const p: Profil = structuredClone(profil);
  const neu: string[] = [];
  for (const a of aenderungen) {
    if (a.bereich === "basis") {
      p.basis = { ...p.basis, ...stripUndef(a.felder) };
      continue;
    }
    if (a.bereich === "bewerbung") {
      p.bewerbung = { ...p.bewerbung, ...stripUndef(a.felder) };
      continue;
    }
    const name = a.bereich as ListenName;
    const liste = p[name] as Array<{ id: string }>;
    const i = liste.findIndex((e) => e.id === a.id);
    if (a.loeschen) {
      if (i >= 0) liste.splice(i, 1);
      continue;
    }
    if (!a.eintrag) continue;
    const eintrag = { ...a.eintrag, id: a.id };
    if (i >= 0) liste[i] = eintrag;
    else {
      liste.push(eintrag);
      neu.push(`${name}:${a.id}`);
    }
  }
  return { profil: p, neu };
}

export function checklisteAnwenden(check: Checkliste, liste: { thema: string; status: Checkliste[string] }[]): Checkliste {
  const c = { ...check };
  for (const { thema, status } of liste) c[thema] = status;
  return c;
}

function stripUndef<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as Partial<T>;
}

/* ---------- Belegprüfung im Code ---------- */

export type Pruefung = "geprüft" | "ungeprüft" | "ohne Beleg";

const STOPP = new Set(
  "und oder aber der die das den dem des ein eine einen einem einer ich du er sie es wir ihr mir mich dir dich mit bei von zu zum zur im in am an auf aus für ist sind war bin hab habe hat haben noch schon auch nicht nur so wie was wann dann denn weil dass mal ja nein eh halt".split(
    " ",
  ),
);

function woerter(t: string): string[] {
  return t
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOPP.has(w));
}

/** Ein Wort gilt als gefunden, wenn es (oder sein Anfang, für Beugungen) im Text vorkommt. */
function enthalten(wort: string, text: Set<string>): boolean {
  if (text.has(wort)) return true;
  const stamm = wort.slice(0, Math.max(4, wort.length - 2));
  for (const t of text) if (t.startsWith(stamm) || wort.startsWith(t.slice(0, Math.max(4, t.length - 2)))) return true;
  return false;
}

/**
 * Prüft, ob der Beleg wirklich in der genannten Quelle steht.
 * Mindestens 60 % der inhaltlichen Wörter des Belegs müssen in der Quelle vorkommen.
 */
export function belegPruefen(
  beleg: string | undefined,
  quelle: string | undefined,
  msgs: Nachricht[],
  unterlagen: { lebenslauf: string; zeugnis: string },
): Pruefung {
  const b = woerter(beleg ?? "");
  if (!b.length) return "ohne Beleg";
  const q = (quelle ?? "").trim().toLowerCase();
  let text = "";
  if (/^\d+$/.test(q)) text = msgs.find((m) => m.r === "s" && m.n === Number(q))?.t ?? "";
  else if (q.startsWith("zeugnis")) text = unterlagen.zeugnis;
  else if (q.startsWith("lebenslauf")) text = unterlagen.lebenslauf;
  if (!text) return "ungeprüft";
  const t = new Set(woerter(text));
  const treffer = b.filter((w) => enthalten(w, t)).length;
  return treffer / b.length >= 0.6 ? "geprüft" : "ungeprüft";
}

/**
 * Welches Feld eines Eintrags in der Quelle stehen muss. Begründungen und Zusammenfassungen
 * formuliert die KI selbst, die werden nicht geprüft.
 */
const BELEGFELD: Partial<Record<ListenName, string>> = {
  staerken: "beleg",
  fremdbild: "aussage",
  anforderungen: "beleg",
  aktivitaeten: "was",
  faecher_gern: "fach",
  faecher_schwierig: "fach",
  schwaechen: "was",
  schnuppern: "betrieb",
};

/** Prüft alle Einträge mit Beleg oder Quelle und gibt pro Eintrag das Ergebnis zurück. */
export function profilPruefen(
  profil: Profil,
  msgs: Nachricht[],
  unterlagen: { lebenslauf: string; zeugnis: string },
): Record<string, Pruefung> {
  const r: Record<string, Pruefung> = {};
  for (const name of LISTEN_NAMEN) {
    for (const e of profil[name] as Array<Record<string, unknown> & { id: string }>) {
      if (!("quelle" in e)) continue;
      if (name === "anforderungen" && (e.luecke || !e.beleg)) continue;
      const feld = BELEGFELD[name];
      if (!feld) continue;
      r[`${name}:${e.id}`] = belegPruefen(e[feld] as string, e.quelle as string, msgs, unterlagen);
    }
  }
  return r;
}
