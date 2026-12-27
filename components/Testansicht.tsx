"use client";
import { useState } from "react";
import { TESTSCHUELER } from "@/lib/daten";
import { LAUF_ORDNER, laufDateiname, laufDaten, laufSpeichern } from "@/lib/lauf";
import type { Pruefung } from "@/lib/profil";
import { szeneVollstaendig, THEMEN, type Profil } from "@/lib/schema";
import type { Zustand } from "@/lib/zustand";

type Props = {
  z: Zustand;
  schliessen: () => void;
  schuelerWechseln: (pid: string) => void;
  neuStarten: () => void;
  phaseB: () => void;
  zeigeUnterlage: (art: "lebenslauf" | "zeugnis") => void;
  zeigeNachricht: (n: string) => void;
  /** Bewerbung direkt schreiben lassen (nur wenn ein Inserat da ist). */
  briefJetzt?: () => void;
  briefOeffnen: () => void;
  /** Opus fragt «Wie findest du dieses Schreiben?», beurteilt und schreibt den Brief neu. */
  nachbessern?: () => void;
  /** Testmodus: KI spielt den Schüler. */
  mitChat: boolean;
  mitChatUmschalten: () => void;
  mitPlan: boolean;
  mitPlanUmschalten: () => void;
  /** Testschalter, beide standardmässig aus: Rückfragen von Opus vor dem Brief; zwei Fassungen, die bessere wird gewählt. */
  mitRueck: boolean;
  mitRueckUmschalten: () => void;
  mitZwei: boolean;
  mitZweiUmschalten: () => void;
  kiSchueler: boolean;
  kiUmschalten: () => void;
  kiZaehler: number;
  kiHinweis: string;
  /** Beruf und Inserat für diesen Testschüler. */
  testDaten: { beruf: string; inserat: string };
  testDatenAendern: (d: { beruf: string; inserat: string }) => void;
  inseratEinsetzen?: () => void;
};

function Pruef({ p }: { p?: Pruefung }) {
  if (!p) return null;
  const k = p === "geprüft" ? "ok" : p === "ungeprüft" ? "bad" : "warn";
  return <span className={`b ${k}`}>{p === "geprüft" ? "Beleg geprüft" : p === "ungeprüft" ? "Beleg ungeprüft" : "ohne Beleg"}</span>;
}

export function Testansicht(p: Props) {
  const { z } = p;
  const schueler = TESTSCHUELER.find((s) => s.id === z.pid)!;
  const belegt = THEMEN.filter(([id]) => z.check[id] === "belegt").length;
  const pr = z.profil;
  const [laufMeldung, setLaufMeldung] = useState("");
  // Speichert nur auf Knopfdruck: Chat, Inserat, Unterlagen, Profil, Story-Plan, Brief und Prüfungen.
  const laufSichern = async () => {
    const daten = laufDaten(z, schueler, p.testDaten.beruf, { kiSchueler: p.kiSchueler, mitChat: p.mitChat, mitPlan: p.mitPlan, rueckfragen: p.mitRueck, zweiFassungen: p.mitZwei });
    setLaufMeldung(await laufSpeichern(z.pid, laufDateiname(z, p.testDaten.beruf), daten));
  };
  const quelle = (q?: string) =>
    q && /^\d+$/.test(q) ? (
      <button className="src" onClick={() => p.zeigeNachricht(q)}>
        Nachricht {q}
      </button>
    ) : (
      <span className="s">{q}</span>
    );
  const summe = z.verbrauch.reduce(
    (a, v) => ({ k: a.k + v.kostenUsd, i: a.i + v.input + v.cacheWrite + v.cacheRead, c: a.c + v.cacheRead, o: a.o + v.output }),
    { k: 0, i: 0, c: 0, o: 0 },
  );
  const liste = <K extends keyof Profil>(titel: string, name: K, f: (e: Profil[K] extends (infer T)[] ? T : never) => React.ReactNode) => {
    const l = pr[name] as unknown as Array<{ id: string; quelle?: string }>;
    if (!Array.isArray(l) || !l.length) return null;
    return (
      <>
        <p className="kv">
          <b>{titel}:</b>
        </p>
        {l.map((e) => (
          <div key={e.id} className={`item${z.pruefung[`${name}:${e.id}`] === "ungeprüft" ? " bad" : ""}`}>
            <Pruef p={z.pruefung[`${name}:${e.id}`]} />
            {f(e as never)} {quelle(e.quelle)}
          </div>
        ))}
      </>
    );
  };

  return (
    <aside className="test" aria-label="Testansicht fürs Team">
      <div className="thead">
        <h2>Testansicht</h2>
        <span className="tag">nur fürs Team, Schüler sehen das nicht</span>
        <button className="pill" onClick={p.schliessen}>
          Schliessen
        </button>
      </div>

      <div className="card">
        <h3>
          Testdaten <span className="s">alles erfunden</span>
        </h3>
        <div className="ctrl">
          <label htmlFor="pick">Testschüler</label>
          <select id="pick" value={z.pid} onChange={(e) => p.schuelerWechseln(e.target.value)}>
            {TESTSCHUELER.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button className="sbtn" onClick={p.neuStarten}>
            Neu starten
          </button>
        </div>
        <p className="persona">{schueler.rolle}</p>
        <div className="ctrl">
          <span>Unterlagen (die KI für Coach und Brief sieht sie nicht):</span>
          <button className="sbtn" onClick={() => p.zeigeUnterlage("lebenslauf")}>
            Lebenslauf ansehen
          </button>
          <button className="sbtn" onClick={() => p.zeigeUnterlage("zeugnis")}>
            Zeugnis ansehen
          </button>
        </div>
        <div className="item">
          <div className="q">
            <b>Testdaten für {TESTSCHUELER.find((s) => s.id === p.z.pid)?.name}</b> (bleiben auch nach «Neu starten»)
          </div>
          <label style={{ display: "block", marginTop: 6 }}>
            Beruf
            <input
              type="text"
              value={p.testDaten.beruf}
              placeholder={(TESTSCHUELER.find((s) => s.id === p.z.pid)?.lebenslauf.match(/^Wunschberuf:\s*(.*)$/m)?.[1] ?? "") + " (aus dem Lebenslauf)"}
              onChange={(e) => p.testDatenAendern({ ...p.testDaten, beruf: e.target.value })}
              style={{ display: "block", width: "100%", marginTop: 2 }}
            />
          </label>
          <label style={{ display: "block", marginTop: 6 }}>
            Inserat
            <textarea
              value={p.testDaten.inserat}
              placeholder="Text eines echten Inserats, z. B. von Yousty. Wird eingefügt, sobald der Coach danach fragt (automatisch im Modus «KI antwortet als Schüler»)."
              rows={4}
              onChange={(e) => p.testDatenAendern({ ...p.testDaten, inserat: e.target.value })}
              style={{ display: "block", width: "100%", marginTop: 2 }}
            />
          </label>
          <div className="ctrl">
            <button className="sbtn" onClick={p.inseratEinsetzen} disabled={!p.inseratEinsetzen}>
              Hinterlegtes Inserat jetzt einfügen
            </button>
          </div>
          <p className="legend">Der Beruf ersetzt den Wunschberuf im Lebenslauf und gilt für den KI-Schüler; der Coach erfragt ihn im Chat. Wirkt ab der nächsten Nachricht; für einen sauberen Test «Neu starten».</p>
        </div>
        <div className="ctrl">
          <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }} title="Die KI spielt den gewählten Testschüler als mittelmässigen Realschüler und antwortet automatisch auf den Coach. Hält beim Inserat, beim fertigen Profil und beim Brief an, spätestens nach 40 Antworten.">
            <input type="checkbox" checked={p.kiSchueler} onChange={p.kiUmschalten} />
            KI antwortet als Schüler{p.kiSchueler ? ` (${p.kiZaehler} Antworten)` : ""}
          </label>
        </div>
        {p.kiHinweis && <p className="legend">{p.kiHinweis}</p>}
        <div className="ctrl">
          <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }} title="Opus bekommt beim Schreiben den ganzen Chatverlauf als Hauptquelle und wählt die Szenen selbst nach dem Inserat aus. Ohne Häkchen schreibt es nur aus Story-Plan und Profil. Gilt für den nächsten Brief.">
            <input type="checkbox" checked={p.mitChat} onChange={p.mitChatUmschalten} />
            Opus liest den Chat mit
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }} title="Opus füllt vor dem Brief ein festes Gerüst aus: was der Betrieb sucht, warum dieser Betrieb, warum dieser Beruf, pro Anforderung die beste Szene. Der Plan steht danach unter dem Brief in der Testansicht. Am besten zusammen mit «Opus liest den Chat mit».">
            <input type="checkbox" checked={p.mitPlan} onChange={p.mitPlanUmschalten} />
            Opus plant zuerst
          </label>
        </div>
        <div className="ctrl">
          <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }} title="Sobald das Profil bereit ist, liest Opus Gespräch und Inserat und nennt höchstens drei Lücken. Der Coach stellt dazu Rückfragen, erst danach erscheint «Bewerbung schreiben lassen». Vor dem Gespräch einschalten; wirkt in dem Moment, in dem das Profil bereit wird. Braucht «Opus liest den Chat mit».">
            <input type="checkbox" checked={p.mitRueck} onChange={p.mitRueckUmschalten} />
            Rückfragen vor dem Brief
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }} title="Opus schreibt den Brief zweimal gleichzeitig, ein weiterer Aufruf wählt in der Rolle des Lehrbetriebs die bessere Fassung. Die andere Fassung und der Grund stehen unter dem Brief in der Testansicht. Gilt für den nächsten Brief, nicht für Änderungswünsche.">
            <input type="checkbox" checked={p.mitZwei} onChange={p.mitZweiUmschalten} />
            Zwei Fassungen, bessere wählen
          </label>
        </div>
        <p className="legend">
          Beide zusammen sind der Kandidat aus dem Optimierungs-Loop (22.12.2026), standardmässig aus.
          {z.rueck ? ` Rückfragen in diesem Gespräch: ${z.rueck.stand === "laufend" ? "der Coach stellt sie gerade" : z.rueck.stand === "fertig" ? "gestellt" : "keine (Opus hatte keine, oder der Aufruf ist gescheitert, siehe Verlauf)"}.` : ""}
        </p>
        {z.rueck?.text && (
          <details className="item">
            <summary>Lücken laut Opus (Auftrag an den Coach)</summary>
            <div className="q" style={{ whiteSpace: "pre-wrap" }}>
              {z.rueck.text}
            </div>
          </details>
        )}
        <div className="ctrl">
          <button className="sbtn" onClick={p.phaseB}>
            Phase B jetzt
          </button>
          <button className="sbtn" onClick={p.briefJetzt} disabled={!p.briefJetzt}>
            Bewerbung jetzt schreiben
          </button>
        </div>
        <p className="legend">Das Inserat-Feld erscheint im Chat, sobald der Coach danach fragt. «Phase B jetzt» springt direkt dorthin. Füge dort ein echtes Inserat ein, z. B. von Yousty oder LENA.</p>
        <div className="ctrl">
          <button className="sbtn" onClick={laufSichern} disabled={!z.msgs.length} title="Speichert Chatverlauf, Inserat, Unterlagen, Profil, Story-Plan, Brief und Prüfungen als eine Datei im Projekt, mit einem Unterordner pro Testschüler.">
            Lauf speichern
          </button>
        </div>
        <p className="legend">
          {laufMeldung || `Speichert den ganzen Lauf im Projekt unter ${LAUF_ORDNER}/${z.pid}/. Gespeichert wird nur, wenn du den Knopf drückst.`}
        </p>
      </div>

      <div className="card">
        <h3>
          Themen-Checkliste <span className="s">{belegt} von 13 belegt</span>
        </h3>
        <div className="bar">
          <div style={{ width: `${(belegt / 13) * 100}%` }} />
        </div>
        <div className="tchips">
          {THEMEN.map(([id, l]) => (
            <span key={id} className={`t ${z.check[id] ?? "offen"}`}>
              {l}
            </span>
          ))}
        </div>
        <p className="legend">Grün belegt, gelb teilweise, grau offen. Die 13 Fragen der Lehrbetriebe (Berufsberatung St. Gallen).</p>
        {(z.phase === "B" || z.phase === "fertig") && (
          <p className="kv">
            <b>Für einen guten Brief fehlt:</b>{" "}
            {z.fehlt?.length ? z.fehlt.join(" · ") : "nichts, laut Coach ist alles da"}
          </p>
        )}
        {z.story && (
          <div className="item">
            <div className="q">
              <b>Story-Plan</b> · Leitgedanke: {z.story.leitgedanke || "noch offen"}
            </div>
            {(
              [
                ["Betrieb", z.story.betrieb],
                ["Motivation", z.story.motivation],
                ...z.story.belege.map((b, i) => [`Beleg ${i + 1}`, b] as const),
              ] as const
            ).map(([name, s]) => (
              <div key={name} className={`ev ${szeneVollstaendig(s) ? "ok" : "gap"}`} style={{ marginTop: 4 }}>
                {szeneVollstaendig(s) ? "✓" : "○"} <b>{name}:</b> {s ? s.titel : "fehlt"}
                {s && !szeneVollstaendig(s) && (
                  <span>
                    {" "}
                    (es fehlt:{" "}
                    {[!s.situation && "Situation", !s.handlung && "Handlung", !s.ergebnis && "Ergebnis", !s.bezug && "Bezug zum Beruf"]
                      .filter(Boolean)
                      .join(", ")}
                    )
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid">
        <div className="card">
          <h3>Stärken mit Beleg</h3>
          {pr.staerken.length ? (
            pr.staerken.map((s) => {
              const k = `staerken:${s.id}`;
              return (
                <div key={s.id} className={`item${z.neu.includes(k) ? " new" : ""}${z.pruefung[k] === "ungeprüft" ? " bad" : ""}`}>
                  <span className={`b ${s.stand === "bestätigt" ? "ok" : "warn"}`}>
                    {z.neu.includes(k) ? "neu, " : ""}
                    {s.stand}
                  </span>
                  <Pruef p={z.pruefung[k]} />
                  <b>{s.eigenschaft}</b>
                  <div className="q">«{s.beleg}»</div>
                  {quelle(s.quelle)}
                </div>
              );
            })
          ) : (
            <p className="empty">Noch keine Stärken.</p>
          )}
          {pr.arbeitsstil.length > 0 && (
            <div className="ax">
              <b>Arbeitsstil, nur Vermutung</b>
            </div>
          )}
          {pr.arbeitsstil.map((a) => (
            <div key={a.id} className="ax">
              <div className="lbl">
                <span>{a.links}</span>
                <span>{a.rechts}</span>
              </div>
              <div className="track">
                <div className="dot" style={{ left: `${Math.max(0, Math.min(100, a.wert))}%` }} />
              </div>
              <div className="q">{a.grund}</div>
            </div>
          ))}
        </div>

        <div className="card">
          <h3>
            Brücken zum Inserat <span className="s">{pr.bewerbung.betrieb}</span>
          </h3>
          {pr.anforderungen.length ? (
            pr.anforderungen.map((a) => {
              const gap = a.luecke || !a.beleg;
              return (
                <div key={a.id} className="br">
                  <div className="req">{a.anforderung}</div>
                  <div className={`ln ${gap ? "gap" : "ok"}`} />
                  <div className={`ev ${gap ? "gap" : "ok"}`}>
                    {gap ? "Lücke, Coach fragt noch" : a.beleg} {!gap && quelle(a.quelle)}
                  </div>
                </div>
              );
            })
          ) : (
            <p className="empty">Erscheint in Phase B, sobald ein Inserat eingefügt ist.</p>
          )}
          {(pr.bewerbung.fundort || pr.bewerbung.bisheriger_kontakt || pr.bewerbung.lehrbeginn) && (
            <p className="kv">
              <b>Bezug:</b> {[pr.bewerbung.fundort && `gefunden: ${pr.bewerbung.fundort}`, pr.bewerbung.bisheriger_kontakt && `Kontakt: ${pr.bewerbung.bisheriger_kontakt}`, pr.bewerbung.lehrbeginn && `Beginn: ${pr.bewerbung.lehrbeginn}`].filter(Boolean).join(" · ")}
            </p>
          )}
          {(pr.bewerbung.adresse_betrieb || pr.bewerbung.kontaktperson) && (
            <p className="kv">
              <b>Empfänger:</b> {[pr.bewerbung.kontaktperson, pr.bewerbung.adresse_betrieb].filter(Boolean).join(", ")}
            </p>
          )}
          {pr.bewerbung.motivation_beruf && (
            <p className="kv">
              <b>Motivation Beruf:</b> {pr.bewerbung.motivation_beruf}
            </p>
          )}
          {pr.bewerbung.bezug_betrieb && (
            <p className="kv">
              <b>Bezug zum Betrieb:</b> {pr.bewerbung.bezug_betrieb}
            </p>
          )}
        </div>
      </div>

      <div className="grid">
        <div className="card">
          <h3>Profil</h3>
          {pr.basis.vorname && (
            <p className="kv">
              <b>Basis:</b> {[pr.basis.vorname, pr.basis.klasse, pr.basis.wunschberuf].filter(Boolean).join(", ")}
            </p>
          )}
          {liste("Aktivitäten", "aktivitaeten", (e) => (
            <>
              <b>{e.was}</b> {e.details}
            </>
          ))}
          {liste("Fächer, gern", "faecher_gern", (e) => (
            <>
              <b>{e.fach}</b> {e.grund}
            </>
          ))}
          {liste("Fächer, schwierig", "faecher_schwierig", (e) => (
            <>
              <b>{e.fach}</b> {e.massnahme}
            </>
          ))}
          {liste("Fremdbild", "fremdbild", (e) => <>{e.aussage}</>)}
          {liste("Schwächen", "schwaechen", (e) => (
            <>
              <b>{e.was}</b> {e.massnahme}
            </>
          ))}
          {liste("Schnuppern", "schnuppern", (e) => (
            <>
              <b>{e.beruf}</b>, {[e.betrieb, e.wann].filter(Boolean).join(", ")}: {e.gemacht} {e.gefallen && `· gefallen: ${e.gefallen}`}
            </>
          ))}
          {!pr.basis.vorname && !pr.aktivitaeten.length && <p className="empty">Das Profil füllt sich, sobald das Gespräch läuft.</p>}
        </div>
        <div className="card">
          <h3>Verlauf</h3>
          <div className="log">{z.log.length ? z.log.map((l, i) => <div key={i}>{l}</div>) : <span className="empty">Noch nichts.</span>}</div>
          <h3 style={{ marginTop: 14 }}>Verbrauch und Kosten</h3>
          <div className="nums">
            <div className="num">
              <b>{z.verbrauch.length}</b>
              <span>Runden</span>
            </div>
            <div className="num">
              <b>{summe.i ? Math.round((summe.c / summe.i) * 100) : 0} %</b>
              <span>aus dem Cache gelesen</span>
            </div>
            <div className="num">
              <b>{Math.round(summe.o / Math.max(1, z.verbrauch.length))}</b>
              <span>Tokens geschrieben pro Runde</span>
            </div>
            <div className="num">
              <b>{(summe.k * 100).toFixed(1)} ¢</b>
              <span>Kosten bisher (USD, Schätzung)</span>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <h3>
          Bewerbungsschreiben <span className="s">{z.brief ? `Version ${z.brief.version}` : "noch nicht geschrieben"}</span>
        </h3>
        {z.brief && z.briefPruefung ? (
          <>
            <div className="nums">
              <div className="num">
                <b>{z.briefPruefung.woerter}</b>
                <span>Wörter (Ziel 150 bis 230)</span>
              </div>
              <div className="num">
                <b>{z.briefPruefung.absaetze.filter((a) => a.status === "belegt").length} von {z.briefPruefung.absaetze.length}</b>
                <span>Absätzen mit geprüftem Beleg</span>
              </div>
              <div className="num">
                <b>{z.briefPruefung.floskeln.length}</b>
                <span>Floskeln</span>
              </div>
              <div className="num">
                <b>{z.briefPruefung.vermuteteStaerken.length}</b>
                <span>vermutete Stärken verwendet (Ziel 0)</span>
              </div>
              <div className="num">
                <b>{z.briefPruefung.ausserhalbAuswahl?.length ?? 0}</b>
                <span>Belege ausserhalb der Auswahl (Ziel 0)</span>
              </div>
            </div>
            {z.brief.auswahl?.length > 0 && (
              <>
                <p className="kv">
                  <b>Ausgewählte Belege:</b>
                </p>
                {z.brief.auswahl.map((x, i) => (
                  <div key={i} className="item">
                    <b>{x.beleg}</b> → {x.anforderung}
                    <div className="q">{x.warum}</div>
                  </div>
                ))}
              </>
            )}
            {z.brief.entwurf?.length ? (
              <details className="item">
                <summary>{z.brief.beurteilung ? "Brief vor dem Schliff oder Nachbessern" : "Erster Entwurf vor der Überarbeitung"}</summary>
                {z.brief.entwurf.map((t, i) => (
                  <div key={i} className="q">
                    {t}
                  </div>
                ))}
              </details>
            ) : null}
            {z.brief.umformuliert?.length > 0 && (
              <>
                <p className="kv">
                  <b>Umformuliert ({z.brief.bestaetigt ? "vom Schüler bestätigt" : "noch nicht bestätigt"}):</b>
                </p>
                {z.brief.umformuliert.map((u, i) => (
                  <div key={i} className="item">
                    <div className="q">Schüler: «{u.schueler}»</div>
                    <div>Brief: «{u.brief}»</div>
                  </div>
                ))}
              </>
            )}
            {z.brief.absaetze.map((a, i) => {
              const pr = z.briefPruefung!.absaetze[i];
              const k = pr?.status === "belegt" ? "ok" : pr?.status === "ohne Beleg" || pr?.status === "aus dem Chat" ? "warn" : "bad";
              return (
                <div key={i} className={`item${k === "bad" ? " bad" : ""}`}>
                  <span className={`b ${k}`}>{pr?.status}</span>
                  <b>Absatz {i + 1}</b>
                  <div className="q">{a.text}</div>
                  <span className="s">
                    Belege: {a.belege.length ? a.belege.join(", ") : "keine"}
                    {pr?.fehlend.length ? ` · fehlt im Profil: ${pr.fehlend.join(", ")}` : ""}
                  </span>
                </div>
              );
            })}
            {z.briefPruefung.floskeln.length > 0 && <p className="legend">Floskeln gefunden: {z.briefPruefung.floskeln.join(", ")}</p>}
            {z.briefPruefung.vermuteteStaerken.length > 0 && <p className="legend">Vermutete Stärken im Brief: {z.briefPruefung.vermuteteStaerken.join(", ")}</p>}
            <div className="ctrl">
              <button className="sbtn" onClick={p.briefOeffnen}>
                Brief öffnen
              </button>
              <button className="sbtn" onClick={p.nachbessern} disabled={!p.nachbessern} title="Opus 5.5 bekommt den Brief mit der Frage «Wie findest du dieses Schreiben?», beurteilt ihn und schreibt ihn neu.">
                Opus beurteilen und nachbessern lassen
              </button>
            </div>
            {z.brief.zweite && (
              <details className="item" open>
                <summary>Zwei Fassungen: gewählt wurde Fassung {z.brief.zweite.gewaehlt}</summary>
                <div className="q">{z.brief.zweite.grund || "ohne Begründung"}</div>
                {z.brief.zweite.absaetze.length > 0 && (
                  <>
                    <p className="kv">
                      <b>Die andere Fassung:</b>
                    </p>
                    {z.brief.zweite.absaetze.map((t, i) => (
                      <div key={i} className="q">
                        {t}
                      </div>
                    ))}
                  </>
                )}
              </details>
            )}
            {z.brief.plan && (
              <details className="item" open>
                <summary>Plan von Opus (Version {z.brief.version})</summary>
                <div className="q" style={{ whiteSpace: "pre-wrap" }}>
                  {z.brief.plan}
                </div>
              </details>
            )}
            {z.brief.beurteilung && (
              <details className="item" open>
                <summary>Beurteilung von Opus (Version {z.brief.version})</summary>
                <div className="q" style={{ whiteSpace: "pre-wrap" }}>
                  {z.brief.beurteilung}
                </div>
              </details>
            )}
          </>
        ) : (
          <p className="empty">Erscheint, sobald der Coach die Bewerbung geschrieben hat. «Ohne Beleg» ist bei Einstieg und Schluss erlaubt.</p>
        )}
      </div>

      <details className="card">
        <summary>Rohdaten des Profils (JSON)</summary>
        <pre>{JSON.stringify(pr, null, 2)}</pre>
      </details>
    </aside>
  );
}
