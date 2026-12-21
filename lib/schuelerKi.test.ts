import { test } from "node:test";
import assert from "node:assert/strict";
import { findeSchueler } from "./daten";
import { schuelerAnfrage, schuelerAntworten } from "./schuelerKi";

test("KI-Schüler: Rolle mittelmässiger Realschüler mit Unterlagen, Verlauf und Vorschlägen", async () => {
  const sara = findeSchueler("sara")!;
  const a = schuelerAnfrage(sara, [{ r: "c", t: "Was machst du gern?" }], ["Sport", "Gamen"]);
  const sys = a.system as string;
  assert.ok(sys.includes("mittelmässiger Realschüler") && sys.includes(sara.lebenslauf.slice(0, 20)));
  const inhalt = (a.messages[0].content as string);
  assert.ok(inhalt.includes("Coach: Was machst du gern?") && inhalt.includes("Sport | Gamen"));
  const client = {
    messages: { create: async () => ({ content: [{ type: "text", text: "«weiss nid so»" }], usage: { input_tokens: 5, output_tokens: 3 } }) },
  };
  const r = await schuelerAntworten(sara, [], [], client as never);
  assert.equal(r.text, "weiss nid so");
});
