import { test } from "node:test";
import assert from "node:assert/strict";
import { briefAnfrage, briefPruefen, briefSchreiben, lektoratAnfrage, planLesen, schlankAnfrage, nachbessernAnfrage, schlankLesen, beilagenErgaenzen, beurteilungLesen, briefNachbessern, briefZusammensetzen, datumZeile, profilFuerBrief, wohnort, BriefAntwort, type BriefInhalt } from "./brief";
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

test("Lektorat-Anfrage enthält Entwurf und Code-Prüfung; Redaktion ersetzt den Entwurf", async () => {
  const entwurf = { nachricht: "x", brief: inhalt, vorschlaege: [] };
  const a = lektoratAnfrage({ schueler: luca, profil, inserat: "Bäckerei Keller" }, entwurf, { woerter: 242, floskeln: ["fällt mir leicht"] });
  const sys = a.system as Array<{ text: string }>;
  assert.equal(sys.length, 3);
  assert.ok(sys[1].text.includes("Lektor") && sys[2].text.includes("INSERAT"));
  const t = (a.messages[0].content as Array<{ text: string }>).at(-1)!.text;
  assert.ok(t.includes("ENTWURF") && t.includes("242 Wörter") && t.includes("fällt mir leicht"));

  const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const neu = ["Erster neuer Absatz.", "Zweiter neuer Absatz.", "Dritter neuer Absatz."];
  const antworten = [
    { content: [{ type: "tool_use", id: "t", name: "bewerbung", input: { nachricht: "ok", brief: inhalt } }], usage },
    { content: [{ type: "text", text: neu.join("\n\n") }], usage },
    {
      content: [{ type: "tool_use", id: "g", name: "abgleich", input: { belege: [["staerken:s1"], [], []], umformuliert: [{ schueler: "mega fein", brief: "sehr gut" }] } }],
      usage,
    },
  ];
  const anfragen: Array<Record<string, unknown>> = [];
  const client = { messages: { create: async (req: Record<string, unknown>) => (anfragen.push(req), antworten[anfragen.length - 1]) } };
  process.env.BRIEF_ABLAUF = "redaktion";
  const r = await briefSchreiben({ schueler: luca, profil, inserat: "Bäckerei Keller" }, client as never);
  delete process.env.BRIEF_ABLAUF;
  assert.equal(anfragen.length, 3);
  assert.equal(typeof anfragen[1].system, "string", "Redaktion mit kurzem Prompt ohne Regelwerk");
  assert.ok(!("tools" in anfragen[1]), "Redaktion schreibt freien Text");
  assert.deepEqual(r.antwort.brief.absaetze.map((x) => x.text), neu);
  assert.deepEqual(r.antwort.brief.absaetze[0].belege, ["staerken:s1"]);
  assert.equal(r.antwort.brief.umformuliert[0].brief, "sehr gut");
  assert.equal(r.entwurf[0], inhalt.absaetze[0].text);
  assert.equal(r.verbrauch.input, 30);
});

test("Musterbriefe werden an den Schreib-Prompt angehängt, LIESMICH nicht", () => {
  const a = briefAnfrage({ schueler: luca, profil, inserat: "x" });
  const sys = (a.system as Array<{ text: string }>)[0].text;
  assert.ok(sys.includes("## Musterbriefe") && sys.includes("Lea Muster") && sys.includes("Jonas Beispiel") && sys.includes("Lara Beispiel"));
  assert.ok(!sys.includes("wird automatisch hinten"));
});

test("Ablauf schlank: Opus schreibt, Opus schleift, Sonnet füllt das Schema; ohne brauchbaren Schliff bleibt der erste Brief", async () => {
  const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const erster = "Betreff: B\nAnrede: Sehr geehrter Herr Hügli\n\nErster Absatz.\n\nZweiter Absatz.\n\nSchluss.";
  const angaben = { content: [{ type: "tool_use", id: "s", name: "angaben", input: { nachricht: "Stimmt das so?", empfaenger: inhalt.empfaenger, auswahl: inhalt.auswahl, belege: [[], [], []], beilagen: [], hinweise: [], umformuliert: [] } }], usage };
  const lauf = async (schliff: unknown) => {
    const anfragen: Array<Record<string, unknown>> = [];
    const antworten = [{ content: [{ type: "text", text: erster }], usage }, schliff, angaben];
    const client = { messages: { create: async (req: Record<string, unknown>) => {
      anfragen.push(req);
      const a = antworten[anfragen.length - 1];
      if (a instanceof Error) throw a;
      return a;
    } } };
    return { anfragen, r: await briefSchreiben({ schueler: luca, profil, inserat: "x" }, client as never) };
  };
  const gut = await lauf({ content: [{ type: "text", text: "<beurteilung>\n- Füllsatz weg\n</beurteilung>\n<brief>\nBetreff: B\nAnrede: Sehr geehrter Herr Hügli\n\nErster Absatz, besser.\n\nZweiter Absatz.\n\nSchluss.\n</brief>" }], usage });
  assert.equal(gut.anfragen.length, 3);
  assert.ok(String(gut.anfragen[1].system).includes("letzte Schliff"));
  assert.equal(gut.r.antwort.brief.absaetze[0].text, "Erster Absatz, besser.");
  assert.equal(gut.r.entwurf[0], "Erster Absatz.");
  assert.equal(gut.r.beurteilung, "- Füllsatz weg");
  assert.equal(gut.r.verbrauch.input, 30);
  const zuLang = `<brief>\nBetreff: B\nAnrede: A\n\n${"Wort ".repeat(240)}\n\nZweiter Absatz.\n\nSchluss.\n</brief>`;
  for (const kaputt of [new Error("Netz"), { content: [{ type: "text", text: "Der Brief ist gut." }], usage }, { content: [{ type: "text", text: zuLang }], usage }]) {
    const k = await lauf(kaputt);
    assert.equal(k.r.antwort.brief.absaetze[0].text, "Erster Absatz.");
    assert.deepEqual(k.r.entwurf, []);
  }
});

test("Ablauf schlank ohne Schliff: ein Opus-Aufruf mit freiem Text, Sonnet füllt das Schema, Text bleibt wörtlich", async (t) => {
  process.env.BRIEF_SCHLIFF = "aus";
  t.after(() => delete process.env.BRIEF_SCHLIFF);
  const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const opusText = "Betreff: Bewerbung um die Lehrstelle als Bäcker-Konditor-Confiseur EBA\nAnrede: Sehr geehrter Herr Hügli\n\nErster Absatz.\n\nZweiter Absatz.\n\nGerne zeige ich Ihnen, wie ich arbeite.";
  const antworten = [
    { content: [{ type: "text", text: opusText }], usage },
    { content: [{ type: "tool_use", id: "s", name: "angaben", input: { nachricht: "Stimmt das so?", empfaenger: inhalt.empfaenger, auswahl: inhalt.auswahl, belege: [["staerken:s1"], [], []], beilagen: [], hinweise: [], umformuliert: [] } }], usage },
  ];
  const anfragen: Array<Record<string, unknown>> = [];
  const client = { messages: { create: async (req: Record<string, unknown>) => (anfragen.push(req), antworten[anfragen.length - 1]) } };
  const r = await briefSchreiben({ schueler: luca, profil, inserat: "Bäckerei Hügli", story: { leitgedanke: "genau mit den Händen", belege: [] } }, client as never);
  assert.equal(anfragen.length, 2);
  assert.ok(!("tools" in anfragen[0]), "Opus schreibt freien Text");
  assert.ok(JSON.stringify(anfragen[0].messages).includes("genau mit den Händen"), "Story-Plan geht an Opus");
  const sonnet = JSON.stringify(anfragen[1]);
  assert.ok(sonnet.includes("ZEUGNIS:") && sonnet.includes("Absatz 1: Erster Absatz."), "Sonnet sieht Zeugnis und Brief");
  assert.ok(!sonnet.includes('"absaetze"'), "Sonnet schreibt den Brief nicht ab");
  assert.equal(r.antwort.brief.gruss, "Freundliche Grüsse");
  assert.deepEqual(r.antwort.brief.absaetze.map((x) => x.text), ["Erster Absatz.", "Zweiter Absatz.", "Gerne zeige ich Ihnen, wie ich arbeite."]);
  assert.deepEqual(r.antwort.brief.absaetze[0].belege, ["staerken:s1"]);
  assert.equal(r.antwort.brief.anrede, "Sehr geehrter Herr Hügli");
  assert.equal(r.verbrauch.input, 20);
});

test("schlankLesen erkennt Betreff, Anrede und Absätze, auch mit Fettschrift und Gruss", () => {
  const l = schlankLesen("**Betreff:** Bewerbung\n**Anrede:** Sehr geehrte Frau Rossi\n\nA eins.\nnoch A.\n\nB zwei.\n\nFreundliche Grüsse");
  assert.equal(l.betreff, "Bewerbung");
  assert.equal(l.anrede, "Sehr geehrte Frau Rossi");
  assert.deepEqual(l.absaetze, ["A eins. noch A.", "B zwei."]);
});

test("Beilagen: Lebenslauf und Zeugnisse werden immer ergänzt", () => {
  assert.deepEqual(beilagenErgaenzen(["Lebenslauf"]), ["Lebenslauf", "Zeugnisse"]);
  assert.deepEqual(beilagenErgaenzen([]), ["Lebenslauf", "Zeugnisse"]);
  assert.deepEqual(beilagenErgaenzen(["Lebenslauf", "Zeugnis 2. Sek", "Multicheck"]), ["Lebenslauf", "Zeugnis 2. Sek", "Multicheck"]);
});

test("Nachbessern: Opus beurteilt und schreibt neu, Beurteilung und Brief werden getrennt", async () => {
  const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const opusText = "BEURTEILUNG:\n- Bezug zum Betrieb gut\n- dritter Absatz überladen\n\nBRIEF:\nBetreff: Bewerbung\nAnrede: Sehr geehrte Damen und Herren\n\nNeu eins.\n\nNeu zwei.\n\nNeu drei.";
  const l = beurteilungLesen(opusText);
  assert.ok(l.beurteilung.startsWith("- Bezug zum Betrieb gut") && !l.beurteilung.includes("BRIEF"));
  assert.deepEqual(l.brief.absaetze, ["Neu eins.", "Neu zwei.", "Neu drei."]);
  const antworten = [
    { content: [{ type: "text", text: opusText }], usage },
    { content: [{ type: "tool_use", id: "s", name: "angaben", input: { nachricht: "Stimmt das so?", empfaenger: inhalt.empfaenger, auswahl: inhalt.auswahl, belege: [[], [], []], beilagen: [], hinweise: [], umformuliert: [] } }], usage },
  ];
  const anfragen: Array<Record<string, unknown>> = [];
  const client = { messages: { create: async (req: Record<string, unknown>) => (anfragen.push(req), antworten[anfragen.length - 1]) } };
  const r = await briefNachbessern({ schueler: luca, profil, inserat: "Inserat", brief: inhalt }, client as never);
  assert.ok(JSON.stringify(anfragen[0].messages).includes("Wie findest du dieses Schreiben?"));
  assert.deepEqual(r.antwort.brief.absaetze.map((x) => x.text), ["Neu eins.", "Neu zwei.", "Neu drei."]);
  assert.ok(r.beurteilung.includes("überladen"));
});

test("beurteilungLesen versteht Tags und fette Überschriften wie im echten Lauf", () => {
  const mitTags = beurteilungLesen("<beurteilung>\n- gut\n</beurteilung>\n<brief>\nBetreff: B\nAnrede: A\n\nEins.\n\nZwei.\n</brief>");
  assert.equal(mitTags.beurteilung, "- gut");
  assert.deepEqual(mitTags.brief.absaetze, ["Eins.", "Zwei."]);
  assert.equal(mitTags.brief.betreff, "B");
  const fett = beurteilungLesen("**BEURTEILUNG:** - **Gut:** Bezug echt. - **Schief:** Satz.\n**BRIEF:**\nBetreff: Bewerbung\nAnrede: Sehr geehrte Damen und Herren\n\nAuf Yousty …\n\nMit Videos …\n\nIch würde mich freuen.");
  assert.ok(fett.beurteilung.startsWith("- Gut: Bezug echt."));
  assert.equal(fett.brief.anrede, "Sehr geehrte Damen und Herren");
  assert.deepEqual(fett.brief.absaetze, ["Auf Yousty …", "Mit Videos …", "Ich würde mich freuen."]);
});

test("Unser Massstab (geschmack.md) geht beim Schreiben und beim Nachbessern mit", () => {
  const sys = (schlankAnfrage({ schueler: luca, profil, inserat: "x" }).system as Array<{ text: string }>)[0].text;
  assert.ok(sys.includes("eine Stufe gehobener") && sys.includes("So wird ein Satz besser"));
  const n = nachbessernAnfrage({ schueler: luca, profil, inserat: "x", brief: inhalt }).system as string;
  assert.ok(n.includes("Formuliere jeden Satz neu") && n.includes("Streichen statt schönreden"));
});

test("Schalter «Opus liest den Chat mit»: Chatverlauf als Hauptquelle, sonst nicht", () => {
  const msgs = [{ r: "c" as const, t: "Was machst du gern?" }, { r: "s" as const, t: "fifa und so" }, { r: "s" as const, t: "(Inserat eingefügt)" }];
  const inhalt2 = (a: ReturnType<typeof schlankAnfrage>) => a.messages[0].content as string;
  const mit = inhalt2(schlankAnfrage({ schueler: luca, profil, inserat: "x", msgs }));
  assert.ok(mit.includes("Schüler (N1): fifa und so") && mit.includes("Hauptquelle") && !mit.includes("Inserat eingefügt"));
  assert.ok(!inhalt2(schlankAnfrage({ schueler: luca, profil, inserat: "x" })).includes("Hauptquelle"));
});

test("Schalter «Opus plant zuerst»: Gerüst im Auftrag, Plan und Brief werden getrennt", () => {
  const inh = (a: ReturnType<typeof schlankAnfrage>) => a.messages[0].content as string;
  assert.ok(inh(schlankAnfrage({ schueler: luca, profil, inserat: "x", plan: true })).includes("<plan>"));
  assert.ok(!inh(schlankAnfrage({ schueler: luca, profil, inserat: "x" })).includes("<plan>"));
  const l = planLesen("<plan>\nBetrieb sucht: 1. Beratung\nZu 1: Neuer im Training (N13)\n</plan>\n<brief>\nBetreff: B\nAnrede: A\n\nEins.\n\nZwei.\n</brief>");
  assert.ok(l.plan.startsWith("Betrieb sucht") && l.plan.includes("N13"));
  assert.deepEqual(l.brief.absaetze, ["Eins.", "Zwei."]);
  assert.equal(planLesen("Betreff: B\nAnrede: A\n\nEins.\n\nZwei.").plan, "");
});

test("Was laut Coach fehlt, geht an Opus mit", () => {
  const inh = (a: ReturnType<typeof schlankAnfrage>) => a.messages[0].content as string;
  assert.ok(inh(schlankAnfrage({ schueler: luca, profil, inserat: "x", fehlt: ["Betrieb: kein Grund"] })).includes("LAUT COACH FEHLT NOCH ODER IST ZU DÜNN: Betrieb: kein Grund"));
  assert.ok(!inh(schlankAnfrage({ schueler: luca, profil, inserat: "x", fehlt: [] })).includes("LAUT COACH"));
});

test("planLesen: Entwurf wird übergangen, die Prüfung hängt am Plan, der fertige Brief zählt", () => {
  const l = planLesen("<plan>\nBetrieb sucht: 1. Beratung\n</plan>\n<entwurf>\nBetreff: B\nAnrede: A\n\nAlt eins.\n\nAlt zwei.\n</entwurf>\n<pruefung>\nWahrheit: alles belegt\n</pruefung>\n<brief>\nBetreff: B\nAnrede: A\n\nNeu eins.\n\nNeu zwei.\n</brief>");
  assert.deepEqual(l.brief.absaetze, ["Neu eins.", "Neu zwei."]);
  assert.ok(l.plan.startsWith("Betrieb sucht") && l.plan.includes("Prüfung des Entwurfs:\nWahrheit: alles belegt"));
  const ohne = planLesen("<plan>\nP\n</plan>\n<entwurf>\nBetreff: B\nAnrede: A\n\nAlt eins.\n\nAlt zwei.\n</entwurf>\n<pruefung>\nWahrheit: alles belegt\n</pruefung>\n<brief>\n(wie Entwurf)\n</brief>");
  assert.deepEqual(ohne.brief.absaetze, ["Alt eins.", "Alt zwei."], "ohne fertigen Brief gilt der Entwurf");
});
