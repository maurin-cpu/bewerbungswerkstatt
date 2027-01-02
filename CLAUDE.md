# Bewerbungswerkstatt, Prototyp 1: Interview-Coach

Diese Datei liest Claude Code bei jedem Start. Sie fasst die Spezifikation zusammen.
Die ausführliche Spezifikation liegt auf dem Miro-Board «Schule», Rahmen
«KI-Spezifikation Prototyp 1: Interview-Coach» (unter «9 KI-Spezifikation»).

## Worum es geht

Die Bewerbungswerkstatt hilft Sekundarschülerinnen und -schülern (13 bis 15 Jahre,
Schweiz) zu individuellen Lehrstellen-Bewerbungen, damit Klassenlehrpersonen jedem
Schüler gerecht werden können. Prototyp 1 testet zwei Schritte: **Informationen einholen** (Wie fragt die KI, und
wie baut sie das Profil des Schülers auf?) und **das Bewerbungsschreiben** daraus
(seit 20.12.2026).

**Im Prototyp:** nur Schülersicht. Ein Chat mit zwei Phasen: A Kennenlernen (einmal),
B eine Bewerbung (der Schüler fügt ein echtes Inserat ein, es gibt keine Testinserate). Unterlagen wie
Lebenslauf, Zeugnis oder Schnupperbericht gibt es in der App nicht, weder in der Schülersicht noch in der Testansicht. Ist das Profil fertig, schreibt
der Coach das Bewerbungsschreiben. Der Schüler sieht es als A4-Seite (Fehlendes rot) und
lässt es im Chat ändern («mach es kürzer»). Eine Testansicht nur fürs Team zeigt live
Profil, Checkliste der 13 Themen, Brücken zum Inserat, Belegprüfung, Prüfung des Briefs
pro Absatz, Verlauf und Kosten.

**Bewusst nicht im Prototyp:** Lebenslauf schreiben, Word- oder PDF-Export, eigenes
Layout, Unterlagen hochladen und auslesen, Internetrecherche, Lehrersicht, Login pro
Person, Datenbank.

## Feste Vorgaben des Teams

- Der Coach antwortet **immer auf Hochdeutsch** (Schweizer Schreibweise, ss statt ß),
  auch wenn der Schüler Mundart schreibt.
- **Lebenslauf und Zeugnis gehen nicht an die KI** (seit 27.12.2026, Datenschutz). Coach, Rückfragen, Brief und
  Schliff sehen nur Chat, Profil und Inserat. Nötiges erfragt der Coach (`prompts/guideline.md`, «Was du statt der
  Unterlagen fragst»): Klasse, Stufe, Schulort und Schnupperlehren immer, Niveau und Noten nur, wenn das Inserat sie
  verlangt. Name, Wohnort und Beilagen setzt der Code. Einzige Ausnahme ist der KI-Schüler im Testmodus: Er spielt
  den Schüler und kennt darum seine erfundenen Angaben (`lebenslauf` und `zeugnis` in `data/testschueler.json`). Angezeigt
  oder mit dem Lauf gespeichert werden sie nicht (seit 2.1.2027). `lib/ohneUnterlagen.test.ts` prüft das; neue KI-Anfragen
  dort ergänzen.
- **Nichts erfinden.** Jeder Profileintrag braucht als Quelle die Nummer der
  Schülernachricht. Stärken sind erst «bestätigt», wenn der
  Schüler zustimmt. Blosse Stichworte zählen nie als Beleg.
- Schwache Antworten («weil meine Kollegen das auch machen») freundlich ansprechen,
  pro Thema höchstens einmal (Regel 10).
- Keine Persönlichkeitstests (Myers-Briggs o. ä.). Arbeitsstil höchstens als
  Vermutung, die die nächsten Fragen steuert.
- Nur erfundene Testdaten, solange der Datenschutz offen ist.

## Architektur

- **Next.js** (App Router, TypeScript), gehostet auf **Vercel**.
- **Anthropic API** über das offizielle SDK, nur auf dem Server (`app/api/coach`).
  Modell `claude-sonnet-5-5`, änderbar über `COACH_MODEL`.
- **Stand im Browser** (localStorage, `lib/zustand.ts`). Der Server merkt sich nichts.
- **Festes Antwortschema:** Claude muss das Werkzeug `antworten` benutzen. Der Prompt
  verlangt es (`tool_choice: auto`, denn neuere Modelle wie `claude-sonnet-5-5` lehnen ein
  erzwungenes Werkzeug ab). Das JSON-Schema wird aus dem Zod-Schema in `lib/schema.ts` erzeugt.
  Jede Antwort wird mit Zod geprüft. Ist sie kaputt, fragt der Server einmal nach.
- **Hebel 1, Prompt-Caching:** feste Teile zuerst (Guideline, dann
  Inserat), dann der Verlauf mit einem Block pro Nachricht, zuletzt der
  aktuelle Stand. Cache-Dauer über `CACHE_TTL` (`5m` oder `1h`).
- **Hebel 2, nur Änderungen:** Die KI meldet nur neue, geänderte oder gelöschte
  Profileinträge (mit ID) und geänderte Themen. `lib/profil.ts` baut das Profil daraus.
- **Belegprüfung im Code** (`lib/profil.ts`): prüft, ob der Beleg wirklich in der
  genannten Quelle steht. Ergebnis: geprüft, ungeprüft, ohne Beleg.
- **Bewerbungsschreiben** (`lib/brief.ts`, `app/api/brief`): eigener Systemprompt
  `prompts/schreiben.md`, Werkzeug `bewerbung`, festes Schema mit Absätzen. Jeder Absatz
  nennt die Profil-IDs, auf die er sich stützt. Der Code prüft: gibt es die IDs, sind die
  Belege geprüft, stehen vermutete Stärken oder Floskeln drin, wie viele Wörter.
  **Standard ist der Ablauf «schlank»** (`prompts/schlank.md`): ein einziger Opus-Aufruf mit kurzem
  Auftrag, Inserat, Story-Plan und Profil, Antwort als freier Text. Danach füllt Sonnet das feste
  Schema um den Text (Empfänger, Belege, Bestätigung, Nachricht); der Text von Opus bleibt wörtlich.
  Sonnet schreibt den Brief dabei nicht ab, sondern liefert nur Angaben dazu (Werkzeug `angaben`, flaches
  Schema `Struktur`) und sieht Inserat und Chat, damit Belegtes nicht als erfunden gilt.
  Opus bekommt auch die Musterbriefe, das heutige Datum und die Liste «für den Brief fehlt» des Coachs
  (`fehlt`): Was dort steht, wird nicht ausgebaut; nur Eigenes des Schülers steht schlicht da, sonst eine Lücke.
  **Letzter Schliff** (`prompts/feilen.md`): Nach dem Schreiben liest Opus den Brief ein zweites Mal
  mit frischem Blick und behebt nur, was stört (Füllsätze, falsche Übergänge, Länge, Übertreibungen).
  Scheitert der Schritt oder wird der Brief länger als 230 Wörter, bleibt der erste. Nicht bei Änderungswünschen. Abschalten: `BRIEF_SCHLIFF=aus`.
  Mit `BRIEF_ABLAUF=redaktion` läuft der Entwurf mit allen Regeln (`prompts/schreiben.md`) plus
  Redaktion (`prompts/redaktion.md`), mit `BRIEF_ABLAUF=lektorat` der Entwurf plus Prüfliste
  (`prompts/pruefen.md`).
- **Nachbessern** (Knopf in der Testansicht, `prompts/beurteilen.md`): Opus bekommt den fertigen
  Brief mit der Frage «Wie findest du dieses Schreiben?», beurteilt ihn und schreibt ihn neu. Die
  Beurteilung steht in der Testansicht. Manueller Schritt fürs Team, nicht für Schüler.
- **KI-Schüler** (Testmodus, Schalter in der Testansicht, standardmässig aus): Die KI spielt den
  gewählten Testschüler als mittelmässigen Realschüler (`prompts/schueler.md`, `lib/schuelerKi.ts`,
  `app/api/schueler`) und antwortet automatisch auf den Coach. Hält beim Inserat, beim fertigen
  Profil und beim Brief an, spätestens nach 40 Antworten. Modell über `SCHUELER_MODEL`.
- **Testdaten pro Testschüler** (Testansicht, `lib/testdaten.ts`): Beruf und Inserat, im Browser
  gespeichert, bleiben nach «Neu starten». Der Beruf ersetzt den Wunschberuf des KI-Schülers
  (`mitBeruf` in `lib/daten.ts`); der Coach erfragt den Beruf im Chat. Das Inserat wird eingefügt,
  sobald der Coach danach fragt (automatisch im Modus «KI antwortet als Schüler», sonst per Knopf).
- **Lauf speichern** (Knopf in der Testansicht, `lib/lauf.ts`, `app/api/lauf`): schreibt Chatverlauf, Inserat,
  Profil, Story-Plan, Brief und Prüfungen als eine JSON-Datei nach `data/laeufe/<Testschüler>/`
  (steht in `.gitignore`). Nur auf Knopfdruck und nur, wenn die App lokal läuft; auf Vercel lädt der Browser
  die Datei stattdessen herunter.
- **Testschalter «Opus liest den Chat mit»** (Testansicht, standardmässig an seit 21.12.2026): Opus bekommt beim
  Schreiben zusätzlich den Chatverlauf als Hauptquelle (`chatFuerBrief` in `lib/brief.ts`) und wählt
  die Szenen selbst nach dem Inserat. Zum Vergleichen mit dem Schreiben nur aus Story-Plan und Profil.
- **Testschalter «Opus plant zuerst»** (Testansicht, standardmässig an seit 21.12.2026, `prompts/plan.md`): Opus
  füllt vor dem Brief ein festes Gerüst aus (Betrieb sucht, warum dieser Betrieb, warum dieser Beruf,
  pro Anforderung die beste Szene, Weggelassenes, Lücken), schreibt dann einen Entwurf, prüft ihn Satz für
  Satz (Wahrheit, Sprache, Länge) und gibt erst danach den Brief ab, alles in einem Aufruf. Plan und Prüfung
  stehen in der Testansicht.
- **Testschalter «Rückfragen vor dem Brief»** (Testansicht, standardmässig aus, seit 22.12.2026, `lib/luecken.ts`,
  `app/api/luecken`, `prompts/luecken.md`): Wird das Profil bereit, liest Opus Gespräch und Inserat und nennt höchstens
  drei Lücken mit je einer Frage. Die Schlussnachricht des Coachs fällt dann weg, der Coach stellt die Fragen (die
  Lücken gehen als Hinweis bei jeder Runde mit, `rueckfragen` in der Anfrage), und erst wenn er die Phase wieder auf
  «fertig» setzt, erscheint «Bewerbung schreiben lassen». Hat Opus keine Lücken oder scheitert der Aufruf, läuft alles
  wie ohne Schalter. Der Schreibauftrag bekommt danach einen Punkt mehr (`prompts/nachgefragt.md`).
- **Testschalter «Zwei Fassungen, bessere wählen»** (Testansicht, standardmässig aus, seit 22.12.2026,
  `prompts/auswahl.md`): Opus schreibt und schleift den Brief zweimal gleichzeitig, ein weiterer Aufruf wählt in der
  Rolle des Lehrbetriebs die bessere Fassung. Scheitert eine Fassung, gilt die andere; scheitert die Auswahl, gilt die
  erste. Nur beim ersten Schreiben, nicht bei Änderungswünschen. Die andere Fassung und der Grund stehen in der
  Testansicht. Beide Schalter zusammen sind der Kandidat aus dem Loop (`scripts/loop/ergebnisse-schritt1-3.md`).
- **Story-Plan** (`Story` in `lib/schema.ts`): Der Coach führt Leitgedanke, Betrieb, Motivation und
  2–3 Belegszenen mit je vier Teilen (Situation, Handlung, Ergebnis, Bezug). Die Testansicht zeigt,
  welche Teile fehlen. Umformulierte Sätze bestätigt der Schüler,
  bevor er den fertigen Brief sieht.
  Absender, Ort und Datum setzt der Code. Modell `claude-opus-5-5` (nur fürs
  Schreiben, der Chat bleibt bei Sonnet), änderbar über `BRIEF_MODEL`, Denktiefe über
  `BRIEF_EFFORT` (Standard `medium`).
- **Passwort:** `APP_PASSWORT` (Cookie, `lib/auth.ts`). Ohne Wert kein Schutz.

## Dateien

| Pfad | Inhalt |
| --- | --- |
| `prompts/guideline.md` | Systemprompt des Interviews: Rolle, 14 Regeln, Ablauf. Ohne Programmieren änderbar. |
| `prompts/schreiben.md` | Systemprompt fürs Bewerbungsschreiben: 23 Regeln nach Merkblättern der Berufsberatungen, Aufbau, Ändern |
| `prompts/muster/` | Musterbriefe erfundener Schüler, werden automatisch an beide Schreib-Prompts (schlank und schreiben) angehängt (siehe LIESMICH.md) |
| `prompts/schlank.md` | Kurzer Schreibauftrag (Standard): schreib den Brief, wie du es tun würdest, mit wenigen Grenzen |
| `prompts/geschmack.md` | Unser Massstab: eine Stufe gehobener als ein typischer Sek-Schüler, fünf Prinzipien, was gestrichen wird. Geht beim Schreiben, Nachbessern und in der Redaktion mit. Kurz halten: Prinzipien statt Einzelbeispiele. |
| `prompts/beurteilen.md` | Nachbessern: Opus beurteilt den fertigen Brief und schreibt ihn neu (Knopf in der Testansicht) |
| `prompts/feilen.md` | Letzter Schliff nach dem Schreiben: elf Prüfpunkte, Gutes bleibt wörtlich stehen |
| `prompts/luecken.md` | Testschalter «Rückfragen vor dem Brief»: Opus nennt höchstens drei Lücken mit je einer Frage |
| `prompts/nachgefragt.md` | Ein Punkt mehr im Schreibauftrag nach Rückfragen: Nachgereichtes auswählen, nicht aufzählen |
| `prompts/auswahl.md` | Testschalter «Zwei Fassungen»: Auftrag an den Aufruf, der die bessere Fassung wählt (gleiche Kriterien wie `scripts/loop/duell.md`) |
| `lib/luecken.ts`, `app/api/luecken` | Rückfragen: Lücken bei Opus holen, Hinweis an den Coach |
| `scripts/loop/` | Optimierungs-Loop mit neun Fällen (sechs erfundene Inserate, drei echte), fester Bewertungsmassstab, Ergebnisse (LIESMICH.md) |
| `prompts/redaktion.md` | Redaktion: kurzer Prompt, der den Entwurf sprachlich überarbeitet (Standard) |
| `prompts/pruefen.md` | Zweiter Durchgang: Prüfliste fürs Lektorat, Liste der Umformulierungen zur Bestätigung |
| `data/testschueler.json` | Drei Testschüler: Luca (gesprächig), Sara (einsilbig), Noah (schwaches Zeugnis) |
| `lib/schema.ts` | Zod-Schemas: Profil, Änderungen, Antwort, Anfrage, 13 Themen |
| `lib/coach.ts` | Anfrage bauen, Claude aufrufen, Antwort prüfen, Kosten schätzen |
| `lib/profil.ts` | Änderungen anwenden, Belegprüfung |
| `lib/ohneUnterlagen.test.ts` | Prüft, dass keine KI-Anfrage Lebenslauf oder Zeugnis enthält und die App sie nicht anzeigt |
| `lib/brief.ts` | Brief schreiben und ändern, Kopf zusammensetzen, Brief prüfen |
| `components/BriefDokument.tsx` | Brief als A4-Seite, Text kopieren |
| `app/page.tsx` | Schülersicht (Chat) |
| `components/Testansicht.tsx` | Testansicht fürs Team |
| `lib/lauf.ts`, `app/api/lauf` | Lauf speichern: Daten eines Testlaufs zusammenstellen und unter `data/laeufe/` ablegen |
| `data/laeufe/` | Gespeicherte Testläufe, ein Unterordner pro Testschüler (nicht im Git) |
| `prompts/schueler.md` | Rolle des KI-Schülers im Testmodus: mittelmässiger Realschüler, antwortet nicht immer perfekt |
| `lib/schuelerKi.ts` | Antwort des KI-Schülers (Testmodus und Simulation) |
| `scripts/simulate.ts` | Automatischer Test: eine zweite KI spielt einen Testschüler |
| `scripts/brief-neu.ts` | Brief aus einem gespeicherten Lauf neu schreiben, ohne das Gespräch zu ändern; Ergebnis unter `data/laeufe/<Testschüler>/versuche/` |

## Befehle

```bash
npm install
cp .env.example .env.local   # ANTHROPIC_API_KEY eintragen
npm run dev                  # http://localhost:3000
npm test                     # Tests für Profil, Belegprüfung, Schema, Anfrage
npm run typecheck
npm run simulate -- noah inserat.txt # ganzes Gespräch mit Persona, Inserat aus Textdatei
npm run brief -- data/laeufe/noah/<Lauf>.json --chat an --plan an # Brief aus gespeichertem Lauf neu schreiben (auch --zwei an)
```

## Regeln für Änderungen

- Wird eine Guideline geändert, auch das Miro-Board nachführen (Teil 6 Interview, Teil 10 Schreiben).
- Neue Profilfelder immer in `lib/schema.ts` ergänzen. Das Werkzeug-Schema folgt automatisch.
- Die Reihenfolge der Anfrage in `lib/coach.ts` nicht umstellen, sonst greift das Caching nicht.
- Vor jedem Commit: `npm test` und `npm run typecheck`.
- Texte für Schüler: Du-Form, einfache Sprache, Hochdeutsch.
