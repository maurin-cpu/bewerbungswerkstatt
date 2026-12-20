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
    return z && typeof z.pid === "string" && Array.isArray(z.msgs) ? { ...neuerZustand(z.pid), ...z } : null;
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
