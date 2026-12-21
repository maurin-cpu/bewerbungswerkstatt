/** Testdaten pro Testschüler, nur im Browser: Beruf und Inserat. Bleiben auch nach «Neu starten». */
export type TestDaten = { beruf: string; inserat: string };

const KEY = "bewerbungswerkstatt:testdaten";

function alle(): Record<string, TestDaten> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
}

export function testDaten(pid: string): TestDaten {
  const d: Partial<TestDaten> = alle()[pid] ?? {};
  return { beruf: d.beruf ?? "", inserat: d.inserat ?? "" };
}

export function testDatenSpeichern(pid: string, d: TestDaten): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...alle(), [pid]: d }));
  } catch {
    // Speichern ist nur eine Hilfe fürs Testen.
  }
}
