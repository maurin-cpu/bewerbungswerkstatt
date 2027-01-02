import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { briefAnfrage, lektoratAnfrage, nachbessernAnfrage, schlankAnfrage, strukturAnfrage, type BriefInhalt } from "./brief";
import { anfrageBauen } from "./coach";
import { TESTSCHUELER } from "./daten";
import { lueckenAnfrage } from "./luecken";
import { Antwort, leeresProfil } from "./schema";

const profil = leeresProfil();
const msgs = [{ r: "s" as const, t: "hoi", n: 1 }];
const inserat = "Muster AG sucht Lernende";
const brief: BriefInhalt = {
  empfaenger: { firma: "Muster AG", kontakt: "", strasse: "", ort: "" },
  auswahl: [], betreff: "B", anrede: "A", absaetze: [{ text: "Eins.", belege: [] }], gruss: "Freundliche Grüsse", beilagen: [], hinweise: [], umformuliert: [],
};
const auftrag = { profil, inserat, msgs };

/** Jede Anfrage an die KI von Coach und Brief. Neue Anfragen hier ergänzen. */
const anfragen = {
  coach: anfrageBauen({ msgs, profil, check: {}, phase: "A", inserat }),
  luecken: lueckenAnfrage({ inserat, msgs }),
  brief: briefAnfrage(auftrag),
  lektorat: lektoratAnfrage(auftrag, { nachricht: "x", brief, vorschlaege: [] }, { woerter: 1, floskeln: [] }),
  schlank: schlankAnfrage({ ...auftrag, plan: true }),
  struktur: strukturAnfrage(auftrag, { betreff: "B", anrede: "A", absaetze: ["Eins."] }),
  nachbessern: nachbessernAnfrage({ ...auftrag, brief }),
  schliff: nachbessernAnfrage({ ...auftrag, brief }, "feilen.md"),
};

test("Keine Anfrage an die KI enthält Lebenslauf oder Zeugnis", () => {
  for (const [name, a] of Object.entries(anfragen)) {
    const text = JSON.stringify(a);
    assert.ok(!/LEBENSLAUF( \(hinterlegt\))?:|ZEUGNIS( \(hinterlegt\))?:/.test(text), `${name}: Block mit Unterlagen`);
    for (const s of TESTSCHUELER) assert.ok(!text.includes(s.name) && !text.includes(s.lebenslauf.split("\n")[1]), `${name}: Daten von ${s.name}`);
  }
});

test("Coach und Brief greifen im Code nirgends auf Lebenslauf oder Zeugnis zu, ausser für Ort und Absender", () => {
  for (const f of ["lib/coach.ts", "lib/luecken.ts", "lib/profil.ts", "lib/brief.ts"]) {
    const stellen = readFileSync(f, "utf8").split("\n").filter((z) => /schueler\.(lebenslauf|zeugnis)/.test(z));
    assert.deepEqual(stellen.map((z) => z.trim()), f === "lib/brief.ts" ? ["const ort = wohnort(schueler.lebenslauf);"] : [], f);
  }
});

test("Schnupperlehre: «wann» ist neu und freiwillig, ältere Profile bleiben gültig", () => {
  const e = { beruf: "Koch EFZ", betrieb: "Altersheim", gemacht: "gerüstet", gefallen: "Saucen", quelle: "2" };
  const antwort = (eintrag: object) => ({ nachricht: "Hallo", vorschlaege: [], mehrfach: false, phase: "A", checkliste: [], aenderungen: [{ bereich: "schnuppern", id: "p1", eintrag }], verlauf: "" });
  assert.ok(Antwort.safeParse(antwort(e)).success);
  assert.ok(Antwort.safeParse(antwort({ ...e, wann: "Oktober, 3 Tage" })).success);
});

test("Schülersicht und Testansicht zeigen Lebenslauf und Zeugnis nicht mehr", () => {
  for (const f of ["app/page.tsx", "components/Testansicht.tsx", "lib/lauf.ts"]) {
    assert.ok(!/lebenslauf|zeugnis/i.test(readFileSync(f, "utf8")), f);
  }
});
