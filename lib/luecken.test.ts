import { test } from "node:test";
import assert from "node:assert/strict";
import { anfrageBauen } from "./coach";
import { TESTSCHUELER } from "./daten";
import { lueckenAnfrage, lueckenFinden, lueckenLesen, rueckfragenHinweis } from "./luecken";
import { Anfrage, leeresProfil } from "./schema";

const luca = TESTSCHUELER[0];
const msgs = [
  { r: "c" as const, t: "Was hast du beim Schnuppern gemacht?" },
  { r: "s" as const, t: "zöpf gflochte", n: 1 },
  { r: "c" as const, t: "Dein Profil ist bereit." },
];
const fund = "1. Fehlt: Ausgang der Zopf-Szene | Frage: Was hat der Bäcker zu deinen Zöpfen gesagt?\n2. Fehlt: seit wann | Frage: Seit wann trägst du Zeitungen aus?";

test("lueckenLesen: Text zwischen den Tags; «keine» und Unlesbares ergeben nichts", () => {
  assert.equal(lueckenLesen(`<luecken>\n${fund}\n</luecken>`), fund);
  assert.equal(lueckenLesen("<luecken>keine</luecken>"), "");
  assert.equal(lueckenLesen("<LUECKEN> Keine Lücken </LUECKEN>"), "");
  assert.equal(lueckenLesen("Mir fällt nichts ein."), "");
  assert.equal(lueckenLesen(`<luecken>${"x".repeat(5000)}</luecken>`).length, 2500, "höchstens so lang, wie die Anfrage an den Coach erlaubt");
});

test("lueckenAnfrage: Auftrag als Systemprompt, Unterlagen mit Inserat, Gespräch, Story-Plan und «fehlt»", () => {
  const a = lueckenAnfrage({ schueler: luca, inserat: "Bäckerei Keller sucht", msgs, story: { leitgedanke: "genau mit den Händen", belege: [] }, fehlt: ["Betrieb: kein Grund"] });
  assert.ok(String(a.system).includes("höchstens drei Fragen") && String(a.system).includes("<luecken>"));
  const text = a.messages[0].content as string;
  assert.ok(text.includes("INSERAT:\nBäckerei Keller sucht") && text.includes("Schüler (N1): zöpf gflochte") && text.includes("Coach: Dein Profil ist bereit."));
  assert.ok(text.includes("genau mit den Händen") && text.includes("LAUT COACH FEHLT NOCH: Betrieb: kein Grund"));
  assert.ok(!(lueckenAnfrage({ schueler: luca, inserat: "x", msgs }).messages[0].content as string).includes("LAUT COACH"));
  if (!process.env.BRIEF_MODEL) assert.equal(a.model, "claude-opus-5-5");
});

test("lueckenFinden: ein Aufruf, Lücken als Text, Verbrauch mit Kosten", async () => {
  const usage = { input_tokens: 1000, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const anfragen: unknown[] = [];
  const client = { messages: { create: async (req: unknown) => (anfragen.push(req), { content: [{ type: "text", text: `<luecken>\n${fund}\n</luecken>` }], usage }) } };
  const r = await lueckenFinden({ schueler: luca, inserat: "x", msgs }, client as never);
  assert.equal(anfragen.length, 1);
  assert.equal(r.luecken, fund);
  assert.equal(r.verbrauch.input, 1000);
  assert.ok(r.verbrauch.kostenUsd > 0 && r.verbrauch.versuche === 1);
  const keine = { messages: { create: async () => ({ content: [{ type: "text", text: "<luecken>keine</luecken>" }], usage }) } };
  assert.equal((await lueckenFinden({ schueler: luca, inserat: "x", msgs }, keine as never)).luecken, "");
});

test("Rückfragen gehen als Hinweis an den Coach, im letzten Block und ohne die Reihenfolge der Anfrage zu ändern", () => {
  const hinweis = rueckfragenHinweis(fund);
  assert.ok(hinweis.includes(fund) && hinweis.includes("eine pro Nachricht") && hinweis.includes("«fertig»"));
  const runde = { schueler: luca, msgs: msgs.slice(0, 2), profil: leeresProfil(), check: {}, phase: "B" as const, inserat: "x" };
  const ohne = anfrageBauen(runde);
  const mit = anfrageBauen({ ...runde, hinweis });
  assert.deepEqual(mit.system, ohne.system);
  const bloecke = (a: typeof mit) => a.messages[0].content as Array<{ text: string }>;
  assert.deepEqual(bloecke(mit).slice(0, -1), bloecke(ohne).slice(0, -1), "alles vor dem aktuellen Stand bleibt gleich (Caching)");
  assert.ok(bloecke(mit).at(-1)!.text.includes(`HINWEIS: ${hinweis}`));
});

test("Anfrage an den Coach: «rueckfragen» ist erlaubt, aber begrenzt", () => {
  const basis = { pid: "luca", msgs, profil: {}, check: {}, phase: "B", inserat: "x" };
  assert.ok(Anfrage.safeParse({ ...basis, rueckfragen: fund }).success);
  assert.ok(Anfrage.safeParse(basis).success);
  assert.ok(!Anfrage.safeParse({ ...basis, rueckfragen: "x".repeat(3001) }).success);
});
