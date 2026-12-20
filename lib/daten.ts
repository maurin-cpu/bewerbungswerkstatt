import testschueler from "@/data/testschueler.json";

export type Testschueler = { id: string; name: string; rolle: string; lebenslauf: string; zeugnis: string };

export const TESTSCHUELER = testschueler as Testschueler[];

export function findeSchueler(id: string): Testschueler | undefined {
  return TESTSCHUELER.find((s) => s.id === id);
}
