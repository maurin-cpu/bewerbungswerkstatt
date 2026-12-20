import type { Brief } from "./brief";

/** Der ganze Brief als Text, zum Kopieren. Läuft auch im Browser. */
export function briefAlsText(b: Brief): string {
  const zeilen: (string | null)[] = [
    b.absender.name,
    b.absender.strasse || "[Strasse und Hausnummer]",
    b.absender.ort,
    "",
    b.empfaenger.firma,
    b.empfaenger.kontakt || null,
    b.empfaenger.strasse || "[Strasse des Betriebs]",
    b.empfaenger.ort || "[PLZ und Ort des Betriebs]",
    "",
    b.datumZeile,
    "",
    b.betreff,
    "",
    b.anrede,
    "",
    ...b.absaetze.flatMap((a) => [a.text, ""]),
    b.gruss,
    "",
    b.absender.name,
    ...(b.beilagen?.length ? ["", "Beilagen", ...b.beilagen.map((x) => `- ${x}`)] : []),
  ];
  return zeilen.filter((z): z is string => z !== null).join("\n");
}
