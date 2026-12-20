import { test } from "node:test";
import assert from "node:assert/strict";
import { briefAnfrage, briefPruefen, briefZusammensetzen, datumZeile, profilFuerBrief, wohnort, BriefAntwort, type BriefInhalt } from "./brief";
import { briefAlsText } from "./briefText";
import { TESTSCHUELER } from "./daten";
import { aenderungenAnwenden } from "./profil";
import { leeresProfil } from "./schema";

const luca = TESTSCHUELER[0];
const { profil } = aenderungenAnwenden(leeresProfil(), [
  { bereich: "staerken", id: "s1", eintrag: { eigenschaft: "zuverlässig", beleg: "Zeitungen ab 6 Uhr", quelle: "2", stand: "bestätigt" } },
  { bereich: "staerken", id: "s2", eintrag: { eigenschaft: "kreativ", beleg: "zeichnet gern", quelle: "3", stand: "vermutet" } },
]);
const inhalt: BriefInhalt = {
  empfaenger: { firma: "Bäckerei Keller AG", kontakt: "", strasse: "", ort: "8212 Neuhausen am Rheinfall" },
  auswahl: [{ beleg: "staerken:s1", anforderung: "früh aufstehen", warum: "jeden Samstag ab 6 Uhr" }],
  betreff: "Bewerbung als Bäcker-Konditor-Confiseur EFZ",
  anrede: "Sehr geehrte Damen und Herren",
  absaetze: [
    { text: "Beim Schnuppern in Ihrer Backstube durfte ich Zöpfe flechten.", belege: [] },
    { text: "Seit einem Jahr trage ich jeden Samstag ab 6 Uhr Zeitungen aus.", belege: ["staerken:s1"] },
    { text: "Ich bin kreativ und mit grossem Interesse dabei.", belege: ["staerken:s2", "staerken:s9"] },
  ],
  gruss: "Freundliche Grüsse",
  beilagen: ["Lebenslauf", "Zeugnisse"],
  umformuliert: [],
  hinweise: [],
};

test("Ort aus dem Lebenslauf und Datumszeile", () => {
  assert.equal(wohnort(luca.lebenslauf), "Neuhausen am Rheinfall");
  assert.equal(datumZeile("Neuhausen am Rheinfall", new Date("2026-12-20T12:00:00Z")), "Neuhausen am Rheinfall, 20. Dezember 2026");
});

test("Briefprüfung: Belege, fehlende IDs, vermutete Stärken, Floskeln", () => {
  const p = briefPruefen(inhalt, profil, { "staerken:s1": "geprüft", "staerken:s2": "geprüft" });
  assert.equal(p.absaetze[0].status, "ohne Beleg");
  assert.equal(p.absaetze[1].status, "belegt");
  assert.equal(p.absaetze[2].status, "Beleg fehlt im Profil");
  assert.deepEqual(p.absaetze[2].fehlend, ["staerken:s9"]);
  assert.deepEqual(p.vermuteteStaerken, ["staerken:s2"]);
  assert.deepEqual(p.floskeln, ["mit grossem interesse"]);
  assert.deepEqual(p.ausserhalbAuswahl, ["staerken:s2", "staerken:s9"]);
  const q = briefPruefen(inhalt, profil, { "staerken:s1": "ungeprüft" });
  assert.equal(q.absaetze[1].status, "stützt sich auf Ungeprüftes");
});

test("Anfrage: Schreib-Guideline zuerst, Caching, Werkzeug erzwungen, Wunsch am Schluss", () => {
  const a = briefAnfrage({ schueler: luca, profil, inserat: "Bäckerei Keller", brief: inhalt, wunsch: "kürzer" });
  const sys = a.system as Array<{ text: string; cache_control?: unknown }>;
  assert.ok(sys[0].text.includes("Bewerbungsschreiben") && sys[0].cache_control);
  assert.ok(sys[1].text.includes("INSERAT") && sys[1].cache_control);
  assert.deepEqual(a.tool_choice, { type: "auto" });
  if (!process.env.BRIEF_MODEL) assert.equal(a.model, "claude-opus-5-5");
  const blocks = a.messages[0].content as Array<{ text: string }>;
  assert.ok(blocks.at(-1)!.text.includes("(Änderungswunsch oder neue Information): kürzer"));
  assert.ok(JSON.stringify(profilFuerBrief(profil)).includes('"staerken:s1"'));
});

test("Zusammensetzen und Text: Absender aus dem Lebenslauf, fehlende Strasse markiert", () => {
  const b = briefZusammensetzen(inhalt, luca, 1, new Date("2026-12-20T12:00:00Z"));
  assert.equal(b.absender.ort, "Neuhausen am Rheinfall");
  const t = briefAlsText(b);
  assert.ok(t.startsWith("Luca Meier\n[Strasse und Hausnummer]\nNeuhausen am Rheinfall"));
  assert.ok(t.includes("Freundliche Grüsse"));
  assert.ok(t.includes("Bäckerei Keller AG\n[Strasse des Betriebs]\n8212 Neuhausen am Rheinfall"), "fehlende Strasse des Betriebs ist markiert");
  assert.ok(!t.includes("\n\n\n"));
  assert.ok(t.endsWith("Beilagen\n- Lebenslauf\n- Zeugnisse"));
});

test("Schema lehnt Brief mit zu wenig Absätzen ab", () => {
  assert.equal(BriefAntwort.safeParse({ nachricht: "x", brief: { ...inhalt, absaetze: inhalt.absaetze.slice(0, 2) } }).success, false);
  assert.equal(BriefAntwort.safeParse({ nachricht: "x", brief: inhalt }).success, true);
});

test("Beleg «chat» zählt als aus dem Chat, nicht als fehlend", () => {
  const b = { ...inhalt, absaetze: inhalt.absaetze.map((a, i) => (i === 1 ? { ...a, belege: ["chat"] } : a)) };
  const p = briefPruefen(b, profil, {});
  assert.equal(p.absaetze[1].status, "aus dem Chat");
  assert.ok(!p.ausserhalbAuswahl.includes("chat"));
});
