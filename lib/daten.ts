import testschueler from "@/data/testschueler.json";
import inserate from "@/data/inserate.json";

export type Testschueler = { id: string; name: string; rolle: string; lebenslauf: string; zeugnis: string };
export type Inserat = { id: string; label: string; text: string };

export const TESTSCHUELER = testschueler as Testschueler[];
export const INSERATE = inserate as Inserat[];

export function findeSchueler(id: string): Testschueler | undefined {
  return TESTSCHUELER.find((s) => s.id === id);
}
