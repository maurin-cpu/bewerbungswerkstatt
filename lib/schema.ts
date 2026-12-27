import { z } from "zod";

/** Die 13 Themen der Lehrbetriebe (Merkblatt Vorstellungsgespräch, Berufsberatung St. Gallen). */
export const THEMEN = [
  ["hobby", "Hobby, was dich fasziniert"],
  ["fremdbild", "Wie dich andere beschreiben"],
  ["auszeichnet", "Was dich auszeichnet"],
  ["staerken_schwaechen", "Stärken und Schwächen"],
  ["faecher", "Lieblingsfach, Fach verbessern"],
  ["team", "Allein oder im Team"],
  ["schnuppern", "Schnupperlehren"],
  ["gefaellt_beruf", "Was dir am Beruf gefällt"],
  ["warum_beruf", "Warum dieser Beruf"],
  ["wissen_betrieb", "Was du über den Betrieb weisst"],
  ["warum_betrieb", "Warum dieser Betrieb"],
  ["andere_berufe", "Andere Berufe (später)"],
  ["fragen_betrieb", "Fragen an den Betrieb (später)"],
] as const;

export type ThemaId = (typeof THEMEN)[number][0];
export const THEMA_IDS = THEMEN.map(([id]) => id) as [ThemaId, ...ThemaId[]];

export const Phase = z.enum(["A", "inserat", "B", "fertig"]);
export type Phase = z.infer<typeof Phase>;

export const Status = z.enum(["offen", "teilweise", "belegt"]);
export type Status = z.infer<typeof Status>;

const quelle = z.string().max(40).describe('Nummer der Schülernachricht, z. B. "3"');
const kurz = z.string().max(300);

/* ---------- Einträge des Profils ---------- */

export const Aktivitaet = z.object({ was: kurz, details: kurz, quelle });
export const FachGern = z.object({ fach: kurz, grund: kurz, quelle });
export const FachSchwierig = z.object({ fach: kurz, massnahme: kurz, quelle });
export const Fremdbild = z.object({ aussage: kurz, quelle });
export const Staerke = z.object({
  eigenschaft: kurz,
  beleg: kurz.describe("möglichst wörtlich, was der Schüler gesagt hat"),
  quelle,
  stand: z.enum(["vermutet", "bestätigt"]),
});
export const Schwaeche = z.object({ was: kurz, massnahme: kurz, quelle });
export const Arbeitsstil = z.object({
  links: z.string().max(40),
  rechts: z.string().max(40),
  wert: z.number().min(0).max(100).describe("0 = ganz links, 100 = ganz rechts"),
  grund: kurz,
});
export const Schnuppern = z.object({
  beruf: kurz,
  betrieb: kurz.describe("Betrieb und Ort, so weit der Schüler sie genannt hat"),
  wann: kurz.optional().describe("wann und wie lange, z. B. «Oktober 2026, 3 Tage»"),
  gemacht: kurz,
  gefallen: kurz,
  quelle,
});
export const Anforderung = z.object({
  anforderung: kurz,
  beleg: kurz.describe("leer lassen, wenn noch kein Beleg da ist"),
  quelle,
  luecke: z.boolean(),
});

export const LISTEN = {
  aktivitaeten: Aktivitaet,
  faecher_gern: FachGern,
  faecher_schwierig: FachSchwierig,
  fremdbild: Fremdbild,
  staerken: Staerke,
  schwaechen: Schwaeche,
  arbeitsstil: Arbeitsstil,
  schnuppern: Schnuppern,
  anforderungen: Anforderung,
} as const;
export type ListenName = keyof typeof LISTEN;
export const LISTEN_NAMEN = Object.keys(LISTEN) as [ListenName, ...ListenName[]];

type Mit<T> = T & { id: string };
export type Profil = {
  basis: { vorname?: string; klasse?: string; wunschberuf?: string };
  bewerbung: {
    betrieb?: string;
    beruf?: string;
    adresse_betrieb?: string;
    kontaktperson?: string;
    fundort?: string;
    bisheriger_kontakt?: string;
    lehrbeginn?: string;
    motivation_beruf?: string;
    bezug_betrieb?: string;
  };
} & { [K in ListenName]: Mit<z.infer<(typeof LISTEN)[K]>>[] };

export function leeresProfil(): Profil {
  return {
    basis: {},
    bewerbung: {},
    aktivitaeten: [],
    faecher_gern: [],
    faecher_schwierig: [],
    fremdbild: [],
    staerken: [],
    schwaechen: [],
    arbeitsstil: [],
    schnuppern: [],
    anforderungen: [],
  };
}

/* ---------- Änderungen, die die KI meldet (Hebel 2: nur Änderungen) ---------- */

const id = z.string().min(1).max(12).describe('kurze ID des Eintrags, z. B. "s1"');
const listenAenderung = <N extends ListenName>(name: N) =>
  z.object({
    bereich: z.literal(name),
    id,
    loeschen: z.boolean().optional(),
    eintrag: LISTEN[name].optional().describe("fehlt nur beim Löschen"),
  });

export const Aenderung = z.discriminatedUnion("bereich", [
  z.object({
    bereich: z.literal("basis"),
    felder: z.object({ vorname: kurz.optional(), klasse: kurz.optional().describe("Klasse, Stufe und Schulort, z. B. «3. Sek B, Beringen»"), wunschberuf: kurz.optional() }),
  }),
  z.object({
    bereich: z.literal("bewerbung"),
    felder: z.object({
      betrieb: kurz.optional(),
      beruf: kurz.optional(),
      adresse_betrieb: kurz.optional().describe("Strasse, PLZ und Ort des Betriebs, aus dem Inserat oder vom Schüler"),
      kontaktperson: kurz.optional().describe("Name der Kontaktperson, aus dem Inserat oder vom Schüler"),
      fundort: kurz.optional().describe("wo der Schüler die Lehrstelle gefunden hat, z. B. Yousty"),
      bisheriger_kontakt: kurz.optional().describe("bisheriger Kontakt mit dem Betrieb, z. B. Schnupperlehre, Telefonat"),
      lehrbeginn: kurz.optional().describe("Lehrbeginn laut Inserat, z. B. August 2027"),
      motivation_beruf: kurz.optional(),
      bezug_betrieb: kurz.optional(),
    }),
  }),
  listenAenderung("aktivitaeten"),
  listenAenderung("faecher_gern"),
  listenAenderung("faecher_schwierig"),
  listenAenderung("fremdbild"),
  listenAenderung("staerken"),
  listenAenderung("schwaechen"),
  listenAenderung("arbeitsstil"),
  listenAenderung("schnuppern"),
  listenAenderung("anforderungen"),
]);
export type Aenderung = z.infer<typeof Aenderung>;

/** Das feste Schema der Antwort. Die KI muss es über das Werkzeug «antworten» ausfüllen. */
/* ---------- Story-Plan: das Material für den Brief ---------- */

const kurz2 = z.string().max(300);
/** Eine Szene braucht vier Teile, sonst ist sie für den Brief zu dünn. */
export const Szene = z.object({
  titel: z.string().max(80).describe("Stichwort, z. B. «Zopf flechten in der Schnupperlehre»"),
  situation: kurz2.optional().describe("Was war die Situation? (wo, wann)"),
  handlung: kurz2.optional().describe("Was hat der Schüler selbst gemacht?"),
  ergebnis: kurz2.optional().describe("Was ist passiert, wie hat jemand reagiert?"),
  bezug: kurz2.optional().describe("Warum zählt das für diesen Beruf oder Betrieb?"),
  quellen: z.array(z.string().max(30)).max(6).describe("Nummern der Schülernachrichten oder Profil-IDs, z. B. «N12», «staerken:s1»"),
});
export type Szene = z.infer<typeof Szene>;

export const Story = z.object({
  leitgedanke: z.string().max(160).optional().describe("roter Faden, z. B. «arbeitet gern genau mit den Händen»"),
  betrieb: Szene.optional().describe("Bezug zu genau diesem Betrieb"),
  motivation: Szene.optional().describe("Moment, der zeigt, warum dieser Beruf (Schnupperlehre, Hobby, Bekannte im Beruf, Berufsmesse …)"),
  belege: z.array(Szene).max(3).describe("2 bis 3 Szenen zu den Anforderungen im Inserat"),
});
export type Story = z.infer<typeof Story>;

/** Ist eine Szene vollständig (alle vier Teile)? */
export const szeneVollstaendig = (s?: Szene) => !!(s && s.situation && s.handlung && s.ergebnis && s.bezug);

export const Antwort = z.object({
  nachricht: z.string().min(1).max(1200).describe("deine nächste Nachricht an den Schüler, auf Hochdeutsch"),
  vorschlaege: z.array(z.string().min(1).max(80)).max(12).describe("Antippvorschläge nur für Fakten, Bestätigungen und Themenwahl, nie als Antwort auf persönliche Fragen; meist leer"),
  mehrfach: z.boolean().describe("true nur bei den Alltagskarten (mehrere antippbar)"),
  phase: Phase,
  checkliste: z
    .array(z.object({ thema: z.enum(THEMA_IDS), status: Status }))
    .describe("nur Themen, deren Status sich in dieser Runde geändert hat"),
  aenderungen: z.array(Aenderung).describe("nur neue, geänderte oder gelöschte Einträge des Profils"),
  verlauf: z.string().max(200).describe("ein kurzer Satz, was du in dieser Runde am Profil geändert hast"),
  fuer_brief_fehlt: z
    .array(z.string().max(120))
    .max(6)
    .default([])
    .describe("ab Phase B: vollständige Liste, was für einen guten Brief noch fehlt oder zu dünn ist; leer, wenn alles da ist"),
  story: Story.optional().describe("der ganze Story-Plan, nur wenn er sich in dieser Runde geändert hat"),
});
export type Antwort = z.infer<typeof Antwort>;

/** JSON-Schema für den Tool-Aufruf (aus dem Zod-Schema erzeugt, damit beides immer gleich ist). */
export function antwortJsonSchema(): Record<string, unknown> {
  const s = z.toJSONSchema(Antwort, { target: "draft-7" }) as Record<string, unknown>;
  delete s.$schema;
  return s;
}

/* ---------- Was der Browser schickt ---------- */

export const Nachricht = z.object({
  r: z.enum(["c", "s"]), // c = Coach, s = Schüler
  t: z.string().max(20000),
  n: z.number().int().positive().optional(), // Nummer der Schülernachricht
  b: z.number().int().positive().optional(), // Version des Briefs, den diese Coach-Nachricht zeigt
});
export type Nachricht = z.infer<typeof Nachricht>;

export const Checkliste = z.record(z.string(), Status);
export type Checkliste = Record<string, Status>;

export const Anfrage = z.object({
  pid: z.string().max(40),
  msgs: z.array(Nachricht).max(1000),
  profil: z.unknown(),
  check: Checkliste,
  phase: Phase,
  inserat: z.string().max(20000),
  hinweis: z.string().max(300).optional(),
  story: Story.nullish(),
  /** Testschalter «Rückfragen vor dem Brief»: die Lücken von Opus, solange der Coach sie abfragt. Der Server baut daraus den Hinweis. */
  rueckfragen: z.string().max(3000).optional(),
});
export type Anfrage = z.infer<typeof Anfrage>;
