import { test } from "node:test";
import assert from "node:assert/strict";
import { findeSchueler, mitBeruf } from "./daten";

test("mitBeruf ersetzt den Wunschberuf im Lebenslauf, ohne Angabe bleibt alles gleich", () => {
  const luca = findeSchueler("luca")!;
  assert.equal(mitBeruf(luca, ""), luca);
  const m = mitBeruf(luca, "Mediamatiker EFZ");
  assert.match(m.lebenslauf, /^Wunschberuf: Mediamatiker EFZ$/m);
  assert.ok(!/^Wunschberuf: Bäcker/m.test(m.lebenslauf), "alter Wunschberuf ersetzt, Schnupperlehre bleibt");
});
