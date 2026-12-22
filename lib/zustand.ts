import type { Story } from "./schema";
import { leeresProfil, type Checkliste, type Nachricht, type Phase, type Profil } from "./schema";
import type { Pruefung } from "./profil";
import type { Brief, BriefPruefung } from "./brief";

export type Verbrauch = {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
  kostenUsd: number;
  versuche: number;
};

/** Alles, was im Browser des Schülers liegt. Der Server merkt sich nichts. */
export type Zustand = {
  pid: string;
  started: boolean;
  msgs: Nachricht[];
  profil: Profil;
  check: Checkliste;
  phase: Phase;
  inserat: string;
  insDraft: string;
  sugg: string[];
  multi: boolean;
  log: string[];
  neu: string[];
  pruefung: Record<string, Pruefung>;
  verbrauch: Verbrauch[];
  /** Das Bewerbungsschreiben, sobald es geschrieben ist. Dann gehen Nachrichten an /api/brief. */
  brief: Brief | null;
  briefPruefung: BriefPruefung | null;
  /** Was laut Coach für einen guten Brief noch fehlt (ab Phase B). */
  fehlt?: string[];
  /** Story-Plan des Coachs: Leitgedanke, Betrieb, Motivation, Belegszenen. */
  story?: Story | null;
  /**
   * Testschalter «Rückfragen vor dem Brief»: die Lücken von Opus und wie weit der Coach damit ist.
   * «laufend» = der Coach stellt die Fragen, «fertig» = gestellt, «keine» = Opus hatte keine (oder der Aufruf ist gescheitert).
   */
  rueck?: { text: string; stand: "laufend" | "fertig" | "keine" };
};

export function neuerZustand(pid: string): Zustand {
  return {
    pid,
    started: false,
    msgs: [],
    profil: leeresProfil(),
    check: {},
    phase: "A",
    inserat: "",
    insDraft: "",
    sugg: [],
    multi: false,
    log: [],
    neu: [],
    pruefung: {},
    verbrauch: [],
    brief: null,
    briefPruefung: null,
  };
}

const KEY = "bewerbungswerkstatt:p1";

export function laden(): Zustand | null {
  try {
    const roh = localStorage.getItem(KEY);
    if (!roh) return null;
    const z = JSON.parse(roh) as Zustand;
    if (!(z && typeof z.pid === "string" && Array.isArray(z.msgs))) return null;
    const stand = { ...neuerZustand(z.pid), ...z };
    // Gespeicherter Stand ohne Inserat, aber schon in Phase B oder fertig: zurück zum Feld fürs Inserat.
    if ((stand.phase === "B" || stand.phase === "fertig") && !stand.inserat?.trim() && !stand.brief) stand.phase = "inserat";
    return stand;
  } catch {
    return null;
  }
}

export function speichern(z: Zustand): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(z));
  } catch {
    /* Speicher voll oder gesperrt: dann eben ohne */
  }
}
