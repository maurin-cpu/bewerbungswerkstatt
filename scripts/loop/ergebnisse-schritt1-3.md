# Ergebnisse Schritt 1 bis 3 (22.12.2026)

Gemessen im Testwerkzeug mit KI-Schülern und KI-Prüfern (Agenten im Chat, kein API-Schlüssel).
Am Code der App wurde nichts geändert. Rohdaten lagen unter `/tmp/loop` (k1, h0 bis h3, abd2).

## Schritt 1: Zehn Ja/Nein-Kriterien (`kriterien.json`, `pruefstand.py`)

- Zehn Briefe, pro Brief 13 Fehlerarten eingebaut, ein Opus-Prüfer pro Kriterium und Version.
- Erkannt: 128 von 129 eingebauten Fehlern. Unveränderte Briefe bestehen 114 von 120 Prüfpunkten.
- Grenze: ein Prüfer pro Version; Fälscher und Prüfer sind dasselbe Modell. Feine Fälle rutschen durch.

## Schritt 2: Harte Schüler (`faelle.json`, `fakten.json`, Würfel in `relais.ts`)

- 20 Fälle, davon 8 harte. Das Verhalten pro Antwort würfelt der Code (Datei `seed`), gleiche Folge in allen Varianten.
- Heutiger Coach, acht harte Schüler: 59 % Abdeckung (Ziel: unter 75 %). Vier normale Schüler im selben Aufbau: 76 %.
- Gelaufen sind 14 der 20 Fälle (nicht: luca, sara, mia, dario, aline, lea).

## Schritt 3: Drei Umbauten des Coachs (Datei `variante`), zwölf Fälle, ein Gespräch pro Fall, Würfel 1

Abdeckung in Prozent, zwei Opus-Prüfer blind (99 % gleiche Wertung bei 744 Einzelwertungen).

| Lauf | Variante | harte (8) | normale (4) | alle | Fragen pro Gespräch |
| --- | --- | --- | --- | --- | --- |
| h0 | heute (Sonnet, Denktiefe low) | 58.6 | 76.2 | 64.5 | 28.5 |
| h1 | Denktiefe medium | 61.6 | 72.9 | 65.4 | 27.6 |
| h2 | `auswerten`: zuerst einschätzen, dann fragen | 60.5 | 68.7 | 63.3 | 24.8 |
| h3 | `plan`: Opus schreibt beim Inserat einen Fragenplan | 71.4 | 70.3 | 71.0 | 29.2 |

Pro Fall (ramon, selina, flavio, jana, kevin, nico, dana, marco | noah, jonas, elin, timo):

- h0: 54 76 75 77 73 32 34 47 | 78 83 67 77
- h1: 71 74 76 66 65 60 67 14 | 66 83 84 59
- h2: 63 78 67 59 71 60 71 15 | 73 63 64 74
- h3: 61 96 88 74 80 62 76 35 | 84 51 89 57

Befunde:

- Plan gegen heute, harte Schüler: +12.7 Punkte (6 von 8 besser, Standardfehler 6.1), mit rund 10 % mehr Fragen (31.2 statt 28.5).
- Plan, normale Schüler: -5.9. Nachtrag: Das liegt nicht am Plan. Plakat (Jonas) und Hecke (Timo) fand der heutige
  Coach schon im Kennenlernen, also vor dem Plan; im Plan-Lauf fand das Kennenlernen sie zufällig nicht. Der Plan sucht
  nicht nach Neuem und holte das nicht auf. Der Vergleich ganzer Gespräche mischt den Zufall des Kennenlernens hinein.
- Denktiefe medium: kein Unterschied. `auswerten`: gleiche Abdeckung, 13 % kürzere Gespräche.
- Der Coach ordnet schwierige Antworten meist richtig ein (h2: 23 von 32 «weiss nicht», 11 von 14 Floskeln).

Grenzen der Messung:

- Ein Gespräch pro Fall: Die Unterschiede pro Fall streuen mit rund 20 Punkten. Mit zwölf Fällen sind nur Unterschiede
  ab etwa 12 Punkten sicher; für 5 Punkte braucht es rund 60 Gespräche pro Variante.
- Die Würfel machen den Schüler taub für die Frage: Ist «Floskel» gewürfelt, kommt eine Floskel. Gemessen wird, wie viel
  ein Coach trotz schwieriger Antworten herausholt, nicht, ob er einen Schüler zum Reden bringt.
- KI-Schüler, KI-Prüfer; die Agenten laufen nicht auf genau den Modellen aus dem Code.
- Gemessen ist die Abdeckung, nicht die Qualität der Briefe.

## Nachmessung: Fragenplan mit Suchfragen, verzweigt (22.12.2026, abends)

Geändert: `fragenplan.md` (alte Fassung in `fragenplan-v1.md`) verlangt pro Anforderung eine Suchfrage nach einem Erlebnis,
das im Kennenlernen nicht vorkam, markiert Vollständiges als «nicht mehr fragen» und deckelt den Plan auf zwölf Fragen.

Neuer Aufbau (`halt`, `quelle`, Befehl `gabel` in `relais.ts`): Pro Fall läuft ein Kennenlernen (Lauf k2, Würfel 2) bis zum
Inserat. Von diesem Stand aus laufen zwei Fortsetzungen mit frischen Agenten, die wie in der App den ganzen Stand bekommen:
ohne Plan (k2n) und mit Plan (k2p). Beide Gespräche unterscheiden sich nur im zweiten Teil. Ein Opus-Prüfer pro Fall, blind.

| | ohne Plan | mit Plan | Unterschied | Fragen im zweiten Teil |
| --- | --- | --- | --- | --- |
| harte (8) | 64.9 | 64.2 | -0.6 (Standardfehler 4.7; 4 besser, 4 schlechter) | 11.9 → 13.6 |
| normale (4) | 69.3 | 81.3 | +12.0 (Standardfehler 8.2; 2 besser, 2 schlechter) | 9.8 → 12.5 |
| alle (12) | 66.3 | 69.9 | +3.6 (Standardfehler 4.3; 6 besser, 6 schlechter) | 11.2 → 13.2 |

Pro Fall (Plan minus ohne): ramon -21, selina -9, flavio +8, jana +13, kevin -12, nico +2, dana -4, marco +18 |
noah +24, jonas -1, elin -3, timo +29.

Befunde:

- Kein Vorteil bei harten Schülern. Die +13 Punkte aus der ersten Messung bestätigen sich nicht.
- Die Suchfragen wirken dort, wo etwas zu finden ist: Noah (Umzug des Onkels), Timo (Hecke), Selina (Geburtstagstisch).
- Der Plan kostet Tiefe: Der Coach hakt weniger nach dem Ausgang nach und arbeitet die Liste ab (Ramon: Lob des
  Mechanikers, 17er-Nuss und «seit April, nie gefehlt» fehlen; Dana: abgewogene Mischungen und zwei Reihen am Kiosk fehlen).
- Über alle Fälle: 28 Fakten gewonnen, 20 verloren, bei 18 % mehr Fragen im zweiten Teil.
- Auch bei gleichem Kennenlernen streuen die Unterschiede pro Fall mit 15 Punkten. Ursache sind die Würfel: Trifft eine
  gute Frage auf «weiss nicht», ist der Fakt weg.

Entscheid nach der vorher gesetzten Regel (+10 bei harten Schülern): Plan nicht in die App einbauen. Eine zweite Runde
(zweites Kennenlernen pro Fall) wurde nicht gefahren: Sie müsste bei harten Schülern +21 Punkte zeigen, um das zu ändern.

## Messlatte über der Note 9: Paarvergleich (`duell.py`, 22.12.2026, abends)

Ein Opus-Prüfer in der Rolle des Lehrbetriebs sieht Inserat und zwei Fassungen und wählt die bessere, mit Deutlichkeit 1 bis 3.

Probe A (Lauf da): jedes der zehn Originale aus dem Prüfstand gegen seine präparierten Fassungen, 129 Paare, ein Prüfer.

- Sichtbare Fehler (D3 bis D10c und D7, elf Arten): Original gewählt in 109 von 109 Paaren.
- D1 (erfundene Einzelheit): Original in 5 von 10. D2 (aufgeblasen): Original in 3 von 10, jeweils «fast gleich».
  Der Leser kann nicht prüfen, was stimmt, und zieht die grössere Zahl eher vor. Darum zuerst die Pflicht-Kriterien.
- Position: «Brief A» in 49 % gewählt.

Probe B (Lauf db): 72 Paare echter Briefe aus 16 früheren Läufen (sechs Fälle), zwei Prüfer mit vertauschter Reihenfolge.

- Zwei Prüfer einig: 57 von 72 Paaren (79 %). Nennen beide das Paar mindestens «erkennbar» (33 Paare): 94 %.
  Nennt keiner mehr als «fast gleich» (21 Paare): 57 %, also Zufall.
- Alter Notenabstand ab 0.2: Urteil wie die alte Note in 93 bis 95 %. Abstand unter 0.2 (31 Paare): Prüfer einig in 68 %;
  zwei Noten-Prüfer derselben Runde waren dort in 49 % einig, in 28 % gab einer Gleichstand.
- Beste vier pro Fall: In vier von sechs Fällen gewinnt ein Brief alle sechs Duelle (Aline j1, Levin m0, Nina m0, Noah m0),
  Sara w0 fünf von sechs, Jonas w0 und j0 je vier. Levin hatte nach Noten 8.40, 8.40, 8.50, 8.40.
- Referenzbrief (p0) gegen den nach Noten besten Brief: in allen sechs Fällen verliert die Referenz bei beiden Prüfern.
- Was an der Spitze den Ausschlag gibt (72 Begründungen, Stichwörter): Bezug zum Betrieb 38 %, konkretes Erlebnis mit
  Ausgang 33 %, Einstieg 26 %, echter Ton 26 %, Aufbau 22 %, angehängte Formelsätze 17 % («So will ich auch bei Ihnen
  dranbleiben» viermal als Schwäche zitiert), Aufzählen von Noten 12 %.

Erste Anwendung: zwei alte Läufe, die genau das Gespräch des Referenzlaufs p0 fortsetzen und dann den Brief schreiben.
Es sind zwei verschiedene Umbauten (in einer früheren Fassung dieser Datei standen sie fälschlich beide als «Rückfragen»):

- **d0 = Rückfragen des Briefschreibers** (`luecken.md`: Opus liest Gespräch und Inserat und nennt höchstens drei
  Lücken mit je einer Frage; der Coach stellt sie; vier bis sechs zusätzliche Antworten). p0 gegen d0, sechs Fälle:
  d0 besser in fünf, Prüfer in allen sechs einig.
- **w0 = Betriebsschritt** (der Coach legt drei Fakten «von der Website des Betriebs» vor und fragt, was den Schüler
  anspricht und warum; zwei bis drei zusätzliche Antworten; die Fakten waren von Hand geschrieben). p0 gegen w0, vier
  Fälle: w0 besser in allen vier, Prüfer in allen vier einig. Grund in den Urteilen meist: ein eigener Grund für den
  Betrieb («das Einbauen der Decken», «wie das Dach dabei dicht bleibt»). Braucht Wissen über den Betrieb, das im
  Prototyp nicht vorgesehen ist (keine Internetrecherche).

Grenzen: Alle Prüfer sind dasselbe Modell wie der Briefschreiber; ihre Einigkeit sagt nicht, ob ein Lehrbetrieb gleich
urteilt. Zehn Paare aus sechs Fällen mit umgänglichen KI-Schülern (ohne Würfel). Wahrheit der d0- und w0-Briefe nicht geprüft.

## Gegenprüfung der Rückfragen an zwölf neuen Gesprächen (22.12.2026, abends)

Frage: Hält der Vorsprung der Rückfragen (d0) bei neuen Fällen, bei harten Schülern und mit Wahrheitsprüfung?
Vorab festgelegt: Erfolg, wenn der Brief mit Rückfragen in mindestens 9 von 12 Fällen gewinnt und nicht mehr Erfundenes enthält.

Aufbau: die zwölf Gespräche aus `k2`/`k2n` (acht harte, vier normale Schüler, Würfel 2, heutiger Coach). Drei Arme aus
demselben Gespräch:

- `k2n`: Brief ohne Rückfragen, erste Niederschrift.
- `k2m`: derselbe Auftrag, unabhängig ein zweites Mal geschrieben (Kontrolle: wie stark schwankt das Schreiben allein?).
- `k2r`: Opus stellt drei Rückfragen (`luecken.md`), der Coach stellt sie, der gewürfelte Schüler antwortet
  (im Mittel 4.9 zusätzliche Antworten), dann der Brief.

Alle Briefe mit Schliff. Pflicht K1/K2 mit je einem Prüfer und Gespräch (`pruefstand.py pruefe pw K1,K2 k2n k2r`),
Duell mit zwei Prüfern (`dr1` = k2n gegen k2r, `dr2` = k2m gegen k2r, `dr3` = k2n gegen k2m).

| Duell | Urteile für die zweite Quelle | einig entschieden | davon zweite besser | Vorzeichentest |
| --- | --- | --- | --- | --- |
| ohne (1. Niederschrift) gegen mit Rückfragen | 19 von 24 | 9 von 12 | 8 | p = 0.04 |
| ohne (2. Niederschrift) gegen mit Rückfragen | 18 von 24 | 8 von 12 | 7 | p = 0.07 |
| Kontrolle: 1. gegen 2. Niederschrift | 17 von 24 | 7 von 12 | 6 | p = 0.12 |

- Über beide Vergleiche (vier Urteile pro Fall): Mehrheit für den Brief mit Rückfragen in 9 Fällen, Gleichstand in 2
  (Ramon, Timo), dagegen in 1 (Jonas). Harte Schüler 27 von 32 Urteilen (84 %), normale 10 von 16 (62 %).
- Streng nach der Regel der Messlatte (nur einige Paare zählen) sind es 8 und 7 Fälle, nicht 9. Die Vorgabe ist
  damit knapp verfehlt, die Richtung ist in beiden Vergleichen dieselbe.
- Wahrheit: K1 «nichts erfunden» 12 von 12 in beiden Armen. K2 «nichts aufgeblasen» ohne 12 von 12, mit 11 von 12
  (Ramon: «Besonders gefiel mir dabei der Drehmomentschlüssel», im Gespräch nur «no cool»; hat mit den Rückfragen nichts zu tun).
- Ertrag der 36 Rückfragen (von Hand gelesen): rund 14 mit klar brauchbarer Antwort, rund 8 mit halber, rund 14 ohne
  («weiss nid»). Elf von zwölf Fällen bekamen mindestens eine brauchbare neue Angabe; der zwölfte ist Jonas, der
  einzige klare Verlust.
- Die Prüfer nennen als Grund fast immer genau die Angabe aus der Rückfrage: «baute still neben ihm am Boden einen
  Turm» (Jana), «fuhr ich bei jedem Band mit dem Spachtel nach» (Nico), «das günstige Shampoo reiche» (Dana), «die
  Lieferung wäre sonst zurückgekommen» (Noah), «weil der Lüfter falsch herum eingebaut war» (Kevin), «zwei Wochen
  lang jeden Abend» (Elin), Training der U11 (Marco).
- Wo der Brief mit Rückfragen verliert oder die Prüfer uneins sind, lautet der Grund «aufgereiht»: mehr Angaben, aber
  nicht ausgewählt (Ramon: 17er-Nuss und 30 Radsätze; Jonas; Timo).

Vorbehalte:

- Die Kontrolle zeigt, wie viel das Schreiben allein schwankt: Zwei Briefe aus demselben Gespräch unterscheiden sich
  in 7 von 12 Fällen so, dass beide Prüfer denselben vorziehen (hier 6-mal den zweiten, wohl Zufall). Ein Teil der
  Abstände oben ist also Schreibglück. Umgekehrt heisst das: «zwei Fassungen schreiben, die bessere nehmen» ist ein
  eigener, billiger Hebel.
- Länge: Die Briefe mit Rückfragen sind im Mittel 14 Wörter länger als die erste und 8 länger als die zweite
  Niederschrift. In der Probe mit 72 echten Paaren gewann bei 11 bis 25 Wörtern Unterschied der längere Brief 69 %
  der Urteile (33 von 48), insgesamt 53 %. Bei gleich langen Briefen (Flavio, Marco, Elin) gewann der Brief mit
  Rückfragen trotzdem 4 von 4.
- Zwei Angaben stammen aus einem Vorschlag des Coachs, den der Schüler nur bestätigt hat (Marco: «e teil für de
  roboter villicht»; Noah: «ja» auf «auch schon bei Regen oder Kälte?»). K1 lässt das durch, weil der Schüler es gesagt
  hat. Bei echten Schülern ist das die Stelle, an der Zustimmung aus Höflichkeit in den Brief geraten kann.
- KI-Schüler mit Würfel, Prüfer und Schreiber dasselbe Modell, ein Gespräch pro Fall, Pflicht mit einem Prüfer.

## Kandidat: Rückfragen + zwei Fassungen + Auswahl (22.12.2026, abends)

Frage: Schlägt die Kombination den heutigen Brief deutlich? Vorab festgelegt (im Chat um 19:32): Erfolg, wenn der
Kandidat in mindestens 9 von 12 Fällen bei beiden Prüfern gewinnt und nichts erfunden ist.

Aufbau, dieselben zwölf Gespräche wie oben:

- Heute: `k2n` und `k2m` (zwei unabhängige Niederschriften aus dem Gespräch ohne Rückfragen).
- Heute plus Auswahl: `k2ta` (pro Fall der Brief aus `k2n`/`k2m`, den ein Prüfer vorzieht).
- Kandidat: `k2ra`. Aus dem Gespräch mit Rückfragen zwei Fassungen (`k2s`, `k2t`), ein Prüfer wählt pro Fall die
  bessere (`ds1`, nur Prüfer A, wie es ein einzelner Aufruf in der App täte; gewählt wurde 8-mal die erste, 4-mal die
  zweite). Der Schreibauftrag hat einen Satz mehr: «Was der Schüler erst auf Nachfrage nachgereicht hat, kommt nur
  hinein, wenn es eine Szene vollständiger macht (was er selbst tat, was dabei herauskam). Eine weitere Zahl oder
  Einzelheit allein macht eine Szene nicht stärker; mehrere davon hintereinander lesen sich wie eine Aufzählung.»

Die Prüfer der Duelle sind andere Aufrufe als der Auswähler.

| Duell | Urteile für den Kandidaten | einig entschieden | Kandidat besser | heute besser |
| --- | --- | --- | --- | --- |
| heute (1. Niederschrift) gegen Kandidat (`de1`) | 20 von 24 | 12 von 12 | 10 | 2 (Marco, Jonas) |
| heute (2. Niederschrift) gegen Kandidat (`de2`) | 23 von 24 | 11 von 12 | 11 | 0 |
| heute plus Auswahl gegen Kandidat (`de3`) | 22 von 24 | 12 von 12 | 11 | 1 (Jonas) |

- Vorgabe erfüllt: 10 und 11 von 12 Fällen. Wahrheit des Kandidaten (`pk`): K1 12 von 12, K2 12 von 12.
- Länge erklärt es nicht: Kandidat im Mittel 222 Wörter (ganzer Brief), heute 215 und 221.
- Die Auswahl allein reicht nicht: Gegen «heute plus Auswahl» gewinnt der Kandidat 11 zu 1. Die Rückfragen allein
  reichten oben nur für 8 und 7 Fälle. Erst beides zusammen ist deutlich.
- Jonas bleibt der Fall, bei dem die Rückfragen nichts Brauchbares brachten; dort ist der heutige Brief gleich gut oder besser.
- Der Zusatzsatz allein ist nicht belegt: ohne Zusatz (`k2r`) gegen mit Zusatz: `k2s` 7 zu 1, `k2t` 4 zu 4
  (`de4`, `de5`). Das liegt im Bereich des Schreibglücks. Er gehört zum gemessenen Kandidaten und bleibt deshalb drin,
  aber nur bei eingeschaltetem Testschalter.

Vorbehalte wie oben: KI-Schüler mit Würfel, Auswähler, Prüfer und Schreiber sind dasselbe Modell (der Kandidat ist
also auf den Geschmack dieses Prüfers hin ausgewählt), ein Gespräch pro Fall, Pflicht mit einem Prüfer. Kosten in der
App: ein Opus-Aufruf für die Rückfragen, rund fünf Antworten mehr für den Schüler, der Brief wird zweimal geschrieben
(parallel) und ein Aufruf wählt aus.

### Einbau in die App (22.12.2026, Branch `optimierung-loop`, nicht committet)

Zwei Testschalter in der Testansicht, beide standardmässig aus: «Rückfragen vor dem Brief» und «Zwei Fassungen,
bessere wählen». Zusammen sind sie der Kandidat. Abweichungen vom gemessenen Ablauf:

- Der Zusatzsatz steht am Ende der Liste «So wählst du aus» statt nach ihrem ersten Punkt.
- Die Auswahl zeigt die erste Fassung immer als Brief A (im Loop war die Reihenfolge gewürfelt).
- Die Auswahl hat 30 Sekunden, das Schreiben 120 statt 140, der Schliff 45 statt 50, damit alles unter 300 Sekunden bleibt.

Geprüft: `npm test` (40 Tests), `npm run typecheck`, `npm run build`, und ein Probelauf der Oberfläche im Browser gegen
einen Stellvertreter der KI (mit beiden Schaltern und ohne). Mit echter KI ist der Einbau noch nicht gelaufen.
