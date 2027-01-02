import { test } from "node:test";
import assert from "node:assert/strict";
import { findeSchueler } from "./daten";
import { laufDateiname, laufDaten } from "./lauf";
import { neuerZustand } from "./zustand";

const jetzt = new Date(2026, 11, 21, 19, 40, 5);
const schalter = { kiSchueler: true, mitChat: false, mitPlan: false };

test("laufDateiname: Datum, Uhrzeit und Beruf ohne Umlaute und Sonderzeichen", () => {
  const z = neuerZustand("noah");
  assert.equal(laufDateiname(z, "", jetzt), "2026-12-21_19-40-05.json");
  assert.equal(laufDateiname(z, "Bäcker-Konditor EFZ", jetzt), "2026-12-21_19-40-05_backer-konditor-efz.json");
  z.profil.bewerbung.beruf = "Baupraktiker EBA";
  assert.equal(laufDateiname(z, "Logistiker EFZ", jetzt), "2026-12-21_19-40-05_baupraktiker-eba.json", "Beruf aus dem Profil geht vor");
});

test("laufDaten: enthält Chat, Inserat, Beruf und die Schalter, aber weder Lebenslauf noch Zeugnis", () => {
  const z = { ...neuerZustand("noah"), inserat: "Baupraktiker EBA bei Muster AG", msgs: [{ r: "s" as const, t: "hoi", n: 1 }] };
  const d = laufDaten(z, findeSchueler("noah")!, "Baupraktiker EBA", schalter, jetzt);
  assert.equal(d.testschueler.id, "noah");
  assert.equal(d.beruf, "Baupraktiker EBA");
  assert.ok(!("lebenslauf" in d) && !("zeugnis" in d));
  assert.equal(d.inserat, z.inserat);
  assert.deepEqual(d.msgs, z.msgs);
  assert.deepEqual(d.schalter, schalter);
  assert.equal(d.briefText, "", "ohne Brief kein Brieftext");
  assert.equal(d.story, null);
});
