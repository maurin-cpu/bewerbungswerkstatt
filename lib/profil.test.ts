import { test } from "node:test";
import assert from "node:assert/strict";
import { aenderungenAnwenden, belegPruefen, checklisteAnwenden, profilBereinigen, profilPruefen } from "./profil";
import { Antwort, antwortJsonSchema, leeresProfil, type Nachricht } from "./schema";
import { anfrageBauen } from "./coach";
import { TESTSCHUELER } from "./daten";

const msgs: Nachricht[] = [
  { r: "c", t: "Du hast eine 5.5 in Werken. Was hast du zuletzt gebaut?" },
  { r: "s", t: "Ein Vogelhaus für meine Oma, das Dach hab ich dreimal neu gemacht", n: 1 },
  { r: "c", t: "Stark! Und am Wochenende?" },
  { r: "s", t: "Ich trage am Samstag ab 6 Uhr Zeitungen aus", n: 2 },
];
const luca = TESTSCHUELER[0];

test("Änderungen werden angewendet: neu, ersetzen, löschen", () => {
  let { profil, neu } = aenderungenAnwenden(leeresProfil(), [
    { bereich: "basis", felder: { vorname: "Luca", klasse: "2. Sek B" } },
    { bereich: "staerken", id: "s1", eintrag: { eigenschaft: "ausdauernd", beleg: "Dach dreimal neu gemacht", quelle: "1", stand: "vermutet" } },
  ]);
  assert.equal(profil.basis.vorname, "Luca");
  assert.equal(profil.staerken.length, 1);
  assert.deepEqual(neu, ["staerken:s1"]);

  ({ profil, neu } = aenderungenAnwenden(profil, [
    { bereich: "staerken", id: "s1", eintrag: { eigenschaft: "ausdauernd", beleg: "Dach dreimal neu gemacht", quelle: "1", stand: "bestätigt" } },
  ]));
  assert.equal(profil.staerken[0].stand, "bestätigt");
  assert.deepEqual(neu, []);

  ({ profil } = aenderungenAnwenden(profil, [{ bereich: "staerken", id: "s1", loeschen: true }]));
  assert.equal(profil.staerken.length, 0);
});

test("Belegprüfung erkennt echte und erfundene Belege", () => {
  assert.equal(belegPruefen("Dach dreimal neu gemacht", "1", msgs, luca), "geprüft");
  assert.equal(belegPruefen("Zeitungen am Samstag ab 6 Uhr", "2", msgs, luca), "geprüft");
  assert.equal(belegPruefen("Ist Captain im Fussballclub", "2", msgs, luca), "ungeprüft");
  assert.equal(belegPruefen("Werken 5.5", "Zeugnis", msgs, luca), "geprüft");
  assert.equal(belegPruefen("Dach dreimal neu gemacht", "9", msgs, luca), "ungeprüft");
  assert.equal(belegPruefen("", "1", msgs, luca), "ohne Beleg");
});

test("profilPruefen markiert pro Eintrag", () => {
  const { profil } = aenderungenAnwenden(leeresProfil(), [
    { bereich: "staerken", id: "s1", eintrag: { eigenschaft: "ausdauernd", beleg: "Dach dreimal neu gemacht", quelle: "1", stand: "vermutet" } },
    { bereich: "staerken", id: "s2", eintrag: { eigenschaft: "Teamplayer", beleg: "spielt im Orchester", quelle: "2", stand: "vermutet" } },
  ]);
  const p = profilPruefen(profil, msgs, luca);
  assert.equal(p["staerken:s1"], "geprüft");
  assert.equal(p["staerken:s2"], "ungeprüft");
});

test("Checkliste: nur gemeldete Themen ändern sich", () => {
  const c = checklisteAnwenden({ hobby: "teilweise", faecher: "belegt" }, [{ thema: "hobby", status: "belegt" }]);
  assert.deepEqual(c, { hobby: "belegt", faecher: "belegt" });
});

test("Profil aus dem Browser wird bereinigt", () => {
  const p = profilBereinigen({ staerken: [{ id: "s1", eigenschaft: "x", beleg: "y", quelle: "1", stand: "vermutet" }, { kaputt: true }], hack: 1 });
  assert.equal(p.staerken.length, 1);
  assert.ok(!("hack" in p));
});

test("Zod lehnt ungültige Antworten ab", () => {
  assert.equal(Antwort.safeParse({ nachricht: "", vorschlaege: [], mehrfach: false, phase: "A", checkliste: [], aenderungen: [], verlauf: "" }).success, false);
  assert.equal(Antwort.safeParse({ nachricht: "Hallo", vorschlaege: [], mehrfach: false, phase: "Z", checkliste: [], aenderungen: [], verlauf: "" }).success, false);
  assert.equal(Antwort.safeParse({ nachricht: "Hallo", vorschlaege: [], mehrfach: false, phase: "A", checkliste: [], aenderungen: [], verlauf: "" }).success, true);
});

test("Anfrage: feste Teile zuerst, Caching gesetzt, Werkzeug erzwungen", () => {
  const a = anfrageBauen({ schueler: luca, msgs, profil: leeresProfil(), check: {}, phase: "A", inserat: "" });
  const sys = a.system as Array<{ text: string; cache_control?: unknown }>;
  assert.ok(sys[0].text.includes("Coach der Bewerbungswerkstatt"));
  assert.ok(sys[0].cache_control && sys[1].cache_control);
  assert.ok(sys[1].text.includes("LEBENSLAUF") && sys[1].text.includes("ZEUGNIS"));
  assert.deepEqual(a.tool_choice, { type: "tool", name: "antworten" });
  const blocks = a.messages[0].content as Array<{ text: string; cache_control?: unknown }>;
  assert.ok(blocks.at(-2)?.cache_control, "letzter Verlaufsblock wird zwischengespeichert");
  assert.ok(blocks.at(-1)?.text.startsWith("AKTUELLE PHASE"), "der Stand kommt zuletzt");
  const schema = antwortJsonSchema();
  assert.equal(schema.type, "object");
});

test("Fach aus dem Zeugnis gilt als geprüft, Begründung der KI zählt nicht", () => {
  const { profil } = aenderungenAnwenden(leeresProfil(), [
    { bereich: "faecher_gern", id: "f1", eintrag: { fach: "Werken", grund: "Note 5.5, baut gern", quelle: "Zeugnis" } },
    { bereich: "faecher_gern", id: "f2", eintrag: { fach: "Chemie", grund: "mag Experimente", quelle: "Zeugnis" } },
  ]);
  const p = profilPruefen(profil, msgs, luca);
  assert.equal(p["faecher_gern:f1"], "geprüft");
  assert.equal(p["faecher_gern:f2"], "ungeprüft");
});
