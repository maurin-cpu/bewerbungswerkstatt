import testschueler from "@/data/testschueler.json";

/**
 * «lebenslauf» und «zeugnis» sind nur das Wissen, mit dem der KI-Schüler seine Rolle spielt (und der Wohnort für den
 * Absender). Coach und Brief bekommen sie nicht, und die App zeigt sie nirgends an.
 */
export type Testschueler = { id: string; name: string; rolle: string; lebenslauf: string; zeugnis: string };

export const TESTSCHUELER = testschueler as Testschueler[];

export function findeSchueler(id: string): Testschueler | undefined {
  return TESTSCHUELER.find((s) => s.id === id);
}

/** Testschüler mit einem anderen Wunschberuf (in der Testansicht gesetzt). Ohne Angabe bleibt alles gleich. */
export function mitBeruf(s: Testschueler, beruf?: string | null): Testschueler {
  const b = beruf?.trim();
  if (!b) return s;
  const lebenslauf = /^Wunschberuf:.*$/m.test(s.lebenslauf)
    ? s.lebenslauf.replace(/^Wunschberuf:.*$/m, `Wunschberuf: ${b}`)
    : `${s.lebenslauf}\nWunschberuf: ${b}`;
  return { ...s, lebenslauf };
}
