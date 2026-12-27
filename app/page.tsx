"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Anmeldung } from "@/components/Anmeldung";
import { BriefDokument } from "@/components/BriefDokument";
import { Testansicht } from "@/components/Testansicht";
import { Unterlage } from "@/components/Unterlage";
import { mitBeruf, TESTSCHUELER } from "@/lib/daten";
import { testDaten, testDatenSpeichern, type TestDaten } from "@/lib/testdaten";
import { laden, neuerZustand, speichern, type Verbrauch, type Zustand } from "@/lib/zustand";

const PHASE_TEXT = { A: "Phase A: Kennenlernen", inserat: "Inserat einfügen", B: "Phase B: Bewerbung", fertig: "Profil bereit" } as const;
/** Lebenslauf und Zeugnis sind nur zum Ansehen da und Beilagen des Briefs. An die KI gehen sie nicht. */
const UNTERLAGEN_HINWEIS = "Erfundene Testdaten. Der Coach sieht dieses Dokument nicht, er fragt im Chat.";
const BRIEF_VORSCHLAEGE = ["Mach den Brief etwas kürzer", "Der Einstieg soll persönlicher sein", "Passt so"];
const BESTAETIGEN = ["Stimmt so", "Etwas stimmt nicht", "Mach den Brief etwas kürzer"];
const FEHLER: Record<string, string> = {
  nicht_angemeldet: "Du bist nicht mehr angemeldet. Bitte Seite neu laden.",
  kein_schluessel: "Auf dem Server fehlt der API-Schlüssel (ANTHROPIC_API_KEY).",
  zu_viele_anfragen: "Gerade zu viele Anfragen. Bitte kurz warten und nochmals senden.",
  antwort_ungueltig: "Die Antwort der KI war unvollständig. Bitte nochmals senden.",
  verbindung_abgebrochen: "Die Verbindung zum Server ist abgebrochen, bevor der Brief fertig war.",
  ki_zu_langsam: "Die KI hat für den Brief zu lange gebraucht (über drei Minuten). Bitte nochmals versuchen.",
  kein_inserat: "Es ist noch kein Inserat gespeichert. Füge es im Feld «Inserat einfügen» ein (Testansicht: Phase B starten).",
};

/** Genauer Grund für die Testphase, damit das Team Fehler auf Vercel findet. */
function kiFehlerText(d: { fehler?: string; status?: number | null; detail?: string | null }): string {
  const grund =
    d.status === 401 ? "Der API-Schlüssel ist ungültig." :
    d.status === 403 ? "Der API-Schlüssel darf dieses Modell nicht benutzen." :
    d.status === 404 ? "Das Modell wurde nicht gefunden (COACH_MODEL oder BRIEF_MODEL prüfen)." :
    d.status === 400 && d.detail?.includes("credit") ? "Auf dem Anthropic-Konto ist kein Guthaben." :
    d.status == null && d.fehler === "ki_fehler" ? "Der Server erreicht die Anthropic API nicht." :
    "";
  const technisch = [d.fehler, d.status, d.detail].filter((x) => x != null && x !== "").join(" · ");
  return `Etwas ist schiefgelaufen. ${grund} (${technisch || "ohne Angabe"})`.replace(/\s+\(/, " (");
}

/** Liest die Antwort des Servers. Kommt statt JSON eine Fehlerseite (z. B. Zeitüberschreitung), gibt es eine klare Meldung. */
async function antwortLesen(r: Response) {
  const text = await r.text();
  try {
    return JSON.parse(text);
  } catch {
    const zeit = r.status === 504 || /TIMEOUT|timed out/i.test(text);
    return {
      fehler: zeit ? "zeitueberschreitung" : "keine_json_antwort",
      status: r.status,
      detail: zeit ? "Der Server hat zu lange gebraucht. Bitte nochmals versuchen." : "Der Server hat eine Fehlerseite statt einer Antwort geschickt. Bitte nochmals versuchen.",
    };
  }
}

type Stand = { schritt: string; sek: number; zeichen: number };
const standText = (s: Stand) => `${s.schritt} (${s.sek} s${s.zeichen ? `, ${s.zeichen} Zeichen` : ", noch kein Text"})`;

/** Liest die Antwort von /api/brief Zeile für Zeile: Zwischenstände melden, die letzte Zeile ist das Ergebnis. */
async function briefAntwortLesen(r: Response, melden: (s: Stand) => void) {
  if (!r.body || !r.headers.get("content-type")?.includes("ndjson")) return antwortLesen(r);
  const leser = r.body.getReader();
  const dec = new TextDecoder();
  let rest = "";
  let ergebnis: any = null;
  const lesen = (z: string) => {
    if (!z.trim()) return;
    try {
      const o = JSON.parse(z);
      if (o.status) melden(o.status);
      else ergebnis = o;
    } catch {
      /* unvollständige Zeile */
    }
  };
  for (;;) {
    const { done, value } = await leser.read();
    if (done) break;
    rest += dec.decode(value, { stream: true });
    const teile = rest.split("\n");
    rest = teile.pop() ?? "";
    teile.forEach(lesen);
  }
  lesen(rest);
  return ergebnis ?? { fehler: "verbindung_abgebrochen" };
}

/**
 * Testschalter «Rückfragen vor dem Brief»: fragt Opus, was für einen sehr guten Brief noch fehlt.
 * Wirft nichts: Ohne Ergebnis geht es ohne Rückfragen weiter.
 */
async function lueckenHolen(stand: Zustand): Promise<{ luecken: string; verbrauch: Verbrauch | null; notiz: string }> {
  const ohne = (grund: string) => ({ luecken: "", verbrauch: null, notiz: `Rückfragen: Aufruf gescheitert (${grund}), weiter ohne.` });
  try {
    const r = await fetch("/api/luecken", {
      method: "POST",
      signal: AbortSignal.timeout(120_000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pid: stand.pid, msgs: stand.msgs, inserat: stand.inserat, story: stand.story ?? null, fehlt: stand.fehlt ?? [] }),
    });
    const d = await antwortLesen(r);
    if (!r.ok || d.fehler) return ohne(String(d.fehler ?? r.status));
    const luecken = typeof d.luecken === "string" ? d.luecken.trim() : "";
    return { luecken, verbrauch: d.verbrauch ?? null, notiz: luecken ? `Rückfragen von Opus: ${luecken.replace(/\s*\n\s*/g, " · ")}` : "Rückfragen: Opus hatte keine, das Gespräch reicht." };
  } catch (e) {
    return ohne(e instanceof Error ? e.message : "Fehler");
  }
}

type Doc = { titel: string; hinweis: string; text: string } | null;

// Spracherkennung des Browsers (Chrome, Edge, Safari). Typen sind nicht überall vorhanden.
type Erkenner = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: (() => void) | null };

export default function Seite() {
  const [zugang, setZugang] = useState<"pruefe" | "ja" | "nein">("pruefe");
  const [z, setZ] = useState<Zustand>(() => neuerZustand("luca"));
  const [geladen, setGeladen] = useState(false);
  const [briefStand, setBriefStand] = useState<Stand | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState("");
  const [eingabe, setEingabe] = useState("");
  const [wahl, setWahl] = useState<number[]>([]);
  const [testOffen, setTestOffen] = useState(false);
  const [doc, setDoc] = useState<Doc>(null);
  const [briefOffen, setBriefOffen] = useState(false);
  const [hoert, setHoert] = useState(false);
  const [sprache, setSprache] = useState(false);
  const chat = useRef<HTMLElement>(null);
  const erkenner = useRef<Erkenner | null>(null);
  // Testmodus: Die KI spielt den Schüler (standardmässig aus, nur in der Testansicht einschaltbar).
  const [kiSchueler, setKiSchueler] = useState(false);
  const [kiZaehler, setKiZaehler] = useState(0);
  const [kiHinweis, setKiHinweis] = useState("");
  const [kiDenkt, setKiDenkt] = useState(false);
  const kiLetzte = useRef(-1);
  // Testschalter: Opus bekommt beim Schreiben den Chatverlauf mit und plant zuerst (beide standardmässig an).
  const [mitChat, setMitChat] = useState(true);
  const [mitPlan, setMitPlan] = useState(true);
  // Testschalter (beide standardmässig aus): Rückfragen von Opus, bevor der Brief geschrieben wird; zwei Fassungen, die bessere wird gewählt.
  const [mitRueck, setMitRueck] = useState(false);
  const [mitZwei, setMitZwei] = useState(false);
  const mitRueckRef = useRef(false);
  useEffect(() => {
    mitRueckRef.current = mitRueck;
  }, [mitRueck]);
  // Opus sucht gerade Lücken für Rückfragen (dauert länger als eine Antwort des Coachs).
  const [sucht, setSucht] = useState(false);
  // Testdaten pro Testschüler (Beruf, Inserat), in der Testansicht gesetzt.
  const [td, setTd] = useState<TestDaten>({ beruf: "", inserat: "" });
  useEffect(() => {
    if (geladen) setTd(testDaten(z.pid));
  }, [z.pid, geladen]);
  const tdAendern = (d: TestDaten) => {
    setTd(d);
    testDatenSpeichern(z.pid, d);
  };

  useEffect(() => {
    fetch("/api/login")
      .then((r) => r.json())
      .then((d) => setZugang(d.angemeldet ? "ja" : "nein"))
      .catch(() => setZugang("ja"));
    const alt = laden();
    if (alt) setZ(alt);
    setGeladen(true);
    setTestOffen(window.innerWidth > 1000);
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SR) setSprache(true);
  }, []);

  useEffect(() => {
    if (geladen) speichern(z);
  }, [z, geladen]);

  useEffect(() => {
    chat.current?.scrollTo({ top: chat.current.scrollHeight });
  }, [z.msgs.length, busy, z.phase]);

  const schueler = mitBeruf(TESTSCHUELER.find((s) => s.id === z.pid) ?? TESTSCHUELER[0], td.beruf);

  const fragen = useCallback(async (stand: Zustand, hinweis?: string): Promise<void> => {
    setBusy(true);
    setFehler("");
    try {
      const r = await fetch("/api/coach", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pid: stand.pid,
          msgs: stand.msgs,
          profil: stand.profil,
          check: stand.check,
          phase: stand.phase,
          inserat: stand.inserat,
          hinweis,
          story: stand.story ?? null,
          // Solange der Coach die Rückfragen stellt, gehen die Lücken bei jeder Runde mit.
          rueckfragen: stand.rueck?.stand === "laufend" ? stand.rueck.text : undefined,
        }),
      });
      const d = await antwortLesen(r);
      if (!r.ok || d.fehler) throw new Error(FEHLER[d.fehler] ?? kiFehlerText(d));
      // Testschalter «Rückfragen vor dem Brief»: Wird das Profil zum ersten Mal bereit, sucht Opus Lücken. Findet es
      // welche, fällt die Schlussnachricht des Coachs weg, und der Coach stellt stattdessen die Rückfragen.
      const faellig = mitRueckRef.current && d.phase === "fertig" && !!stand.inserat && !stand.brief && !stand.rueck;
      const nach: Zustand = { ...stand, msgs: [...stand.msgs, { r: "c", t: d.nachricht }], profil: d.profil, check: d.check, story: d.story ?? stand.story ?? null, fehlt: d.fehlt ?? [] };
      if (faellig) setSucht(true);
      const fund = faellig ? await lueckenHolen(nach) : null;
      const rueck: Zustand["rueck"] = fund ? { text: fund.luecken, stand: fund.luecken ? "laufend" : "keine" } : undefined;
      const fragt = rueck?.stand === "laufend";
      setZ((alt) => ({
        ...alt,
        msgs: fragt ? stand.msgs : nach.msgs,
        profil: d.profil,
        check: d.check,
        // Ohne gespeichertes Inserat gibt es keine Phase B: dann zuerst das Feld fürs Inserat zeigen.
        phase: fragt ? "B" : (d.phase === "B" || d.phase === "fertig") && !stand.inserat ? "inserat" : d.phase,
        sugg: fragt ? [] : d.vorschlaege,
        multi: fragt ? false : d.mehrfach,
        neu: d.neu,
        pruefung: d.pruefung,
        fehlt: d.fehlt ?? [],
        story: d.story ?? alt.story ?? null,
        // Setzt der Coach nach den Rückfragen die Phase wieder auf «fertig», sind sie gestellt.
        rueck: rueck ?? (alt.rueck?.stand === "laufend" && d.phase === "fertig" ? { ...alt.rueck, stand: "fertig" } : alt.rueck),
        verbrauch: [...alt.verbrauch, d.verbrauch, ...(fund?.verbrauch ? [fund.verbrauch] : [])],
        log: [...(fund ? [fund.notiz] : []), ...(d.verlauf ? [`Runde ${stand.msgs.filter((m) => m.r === "s").length}: ${d.verlauf}`] : []), ...alt.log],
      }));
      setWahl([]);
      if (fragt) {
        setSucht(false);
        await fragen({ ...nach, msgs: stand.msgs, phase: "B", rueck });
      }
    } catch (e) {
      setFehler(e instanceof Error ? e.message : "Etwas ist schiefgelaufen.");
    } finally {
      setSucht(false);
      setBusy(false);
    }
  }, []);

  /** Bewerbung schreiben (ohne Wunsch) oder nach dem Wunsch des Schülers ändern. */
  async function briefAnfordern(stand: Zustand, wunsch?: string, modus?: "nachbessern") {
    let letzter: Stand | null = null;
    let wo = "die Anfrage wurde noch nicht geschickt";
    setBriefStand(null);
    setBusy(true);
    setFehler("");
    try {
      const koerper = JSON.stringify({
          pid: stand.pid,
          msgs: stand.msgs,
          profil: stand.profil,
          inserat: stand.inserat,
          story: stand.story ?? null,
          fehlt: stand.fehlt ?? [],
          brief: (wunsch || modus) && stand.brief ? stand.brief : undefined,
          version: stand.brief?.version ?? 0,
          wunsch,
          modus,
          mitChat,
          mitPlan,
          // Zwei Fassungen nur beim ersten Schreiben, nicht bei Änderungswunsch oder Nachbessern.
          zweiFassungen: mitZwei && !wunsch && !modus,
          // Hat der Coach Rückfragen gestellt, bekommt der Schreibauftrag den Zusatz «auswählen statt aufzählen».
          nachgefragt: !!stand.rueck?.text,
        });
      wo = `Anfrage (${Math.round(koerper.length / 1024)} KB) geschickt, der Server hat nicht einmal begonnen zu antworten`;
      const r = await fetch("/api/brief", {
        method: "POST",
        // Nach fünf Minuten gibt die App auf, statt endlos zu warten.
        signal: AbortSignal.timeout(300_000),
        headers: { "content-type": "application/json" },
        body: koerper,
      });
      wo = `der Server hat mit ${r.status} (${r.headers.get("content-type") ?? "ohne Typ"}) begonnen zu antworten, aber keine Zeile geschickt`;
      const d = await briefAntwortLesen(r, (s) => {
        letzter = s;
        setBriefStand(s);
      });
      if (d.fehler === "schritt_zu_langsam" && d.stand) throw new Error(`Zu langsam: ${standText(d.stand)}. Der Server hat diesen Schritt abgebrochen. Bitte nochmals versuchen.`);
      if (!r.ok || d.fehler) throw new Error((FEHLER[d.fehler] ?? kiFehlerText(d)) + (letzter ? ` Letzter Stand: ${standText(letzter)}.` : ""));
      setZ((alt) => ({
        ...alt,
        msgs: [...stand.msgs, { r: "c", t: d.nachricht, b: d.brief.version }],
        brief: d.brief,
        briefPruefung: d.pruefung,
        sugg: d.vorschlaege?.length ? d.vorschlaege : d.brief.umformuliert?.length ? BESTAETIGEN : BRIEF_VORSCHLAEGE,
        multi: false,
        verbrauch: [...alt.verbrauch, d.verbrauch],
        log: [`Bewerbung Version ${d.brief.version}${modus ? ": von Opus beurteilt und nachgebessert" : wunsch ? `: ${wunsch}` : " geschrieben"}${mitChat ? " (Opus las den Chat mit)" : ""}${mitPlan ? " (mit Plan)" : ""}${stand.rueck?.text ? " (nach Rückfragen)" : ""}${d.brief.zweite ? ` (zwei Fassungen, gewählt: Fassung ${d.brief.zweite.gewaehlt})` : ""}`, ...alt.log],
      }));
    } catch (e) {
      setFehler(e instanceof DOMException && e.name === "TimeoutError" ? `Der Brief hat länger als fünf Minuten gebraucht. Letzter Stand: ${letzter ? standText(letzter) : wo}.` : e instanceof Error ? e.message : "Etwas ist schiefgelaufen.");
    } finally {
      setBusy(false);
      setBriefStand(null);
    }
  }

  function briefStarten() {
    if (!z.inserat.trim()) {
      // Älterer Stand ohne Inserat: zuerst das Feld zeigen statt einen Fehler.
      setZ({ ...z, phase: "inserat", msgs: [...z.msgs, { r: "c", t: "Für die Bewerbung brauche ich noch das Inserat. Füge es bitte unten im Feld ein." }] });
      return;
    }
    const stand: Zustand = { ...z, started: true, sugg: [], msgs: [...z.msgs, { r: "s", t: "Schreib meine Bewerbung", n: z.msgs.filter((m) => m.r === "s").length + 1 }] };
    setZ(stand);
    briefAnfordern(stand);
  }

  function senden(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    const n = z.msgs.filter((m) => m.r === "s").length + 1;
    const stand: Zustand = { ...z, msgs: [...z.msgs, { r: "s", t, n }], sugg: [] };
    setEingabe("");
    setWahl([]);
    if (z.brief) {
      if (t === "Passt so" || t === "Stimmt so") {
        setZ({
          ...stand,
          brief: { ...z.brief, bestaetigt: true },
          msgs: [
            ...stand.msgs,
            { r: "c", t: "Super! Hier ist deine fertige Bewerbung. Du kannst sie öffnen und den Text kopieren. 🎉", b: z.brief.version },
          ],
        });
        return;
      }
      if (t === "Etwas stimmt nicht") {
        setZ({ ...stand, msgs: [...stand.msgs, { r: "c", t: "Kein Problem. Welcher Satz stimmt nicht, und wie war es wirklich?" }] });
        return;
      }
      setZ(stand);
      briefAnfordern(stand, t);
      return;
    }
    setZ(stand);
    fragen(stand);
  }

  function starten() {
    const stand = { ...z, started: true };
    setZ(stand);
    fragen(stand);
  }

  function inseratUebernehmen(text?: string) {
    const v = (text ?? z.insDraft).trim();
    if (!v) return;
    const n = z.msgs.filter((m) => m.r === "s").length + 1;
    const stand: Zustand = { ...z, inserat: v, insDraft: "", phase: "B", msgs: [...z.msgs, { r: "s", t: "(Inserat eingefügt)", n }] };
    setZ(stand);
    fragen(stand, "Der Schüler hat das Inserat eingefügt. Starte Phase B.");
  }

  function mikrofon() {
    if (hoert) {
      erkenner.current?.stop();
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    const rec: Erkenner = new SR();
    rec.lang = "de-CH";
    rec.interimResults = true;
    rec.continuous = true;
    const basis = eingabe ? eingabe + " " : "";
    rec.onresult = (e: any) => {
      let t = "";
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      setEingabe(basis + t);
    };
    rec.onend = () => setHoert(false);
    rec.onerror = () => setHoert(false);
    erkenner.current = rec;
    rec.start();
    setHoert(true);
  }

  function zeigeNachricht(n: string) {
    if (window.innerWidth <= 1000) setTestOffen(false);
    const el = document.getElementById(`m${n}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.remove("flash");
    void el.offsetWidth;
    el.classList.add("flash");
  }

  // KI-Schüler: antwortet automatisch auf jede neue Coach-Nachricht, bis Inserat, Profil fertig oder Brief.
  useEffect(() => {
    if (!kiSchueler || busy || kiDenkt || !geladen) return;
    const letzte = z.msgs[z.msgs.length - 1];
    if (!letzte || letzte.r !== "c") return;
    if (z.brief) return setKiHinweis("Der Brief ist da. Der KI-Schüler macht Pause.");
    if (z.phase === "inserat") {
      if (td.inserat.trim()) {
        kiLetzte.current = z.msgs.length;
        const t = setTimeout(() => inseratUebernehmen(td.inserat), 1200);
        return () => clearTimeout(t);
      }
      return setKiHinweis("Bitte das Inserat einfügen oder in der Testansicht hinterlegen, danach antwortet die KI weiter.");
    }
    if (z.phase === "fertig") return setKiHinweis("Profil fertig. Jetzt «Bewerbung schreiben lassen».");
    if (kiLetzte.current === z.msgs.length) return;
    if (kiZaehler >= 40) {
      setKiSchueler(false);
      return setKiHinweis("Nach 40 Antworten angehalten. Zum Weitermachen wieder einschalten.");
    }
    kiLetzte.current = z.msgs.length;
    setKiHinweis("");
    const t = setTimeout(async () => {
      setKiDenkt(true);
      try {
        const r = await fetch("/api/schueler", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ pid: z.pid, msgs: z.msgs, vorschlaege: z.sugg ?? [], beruf: td.beruf || null }),
        });
        const d = await antwortLesen(r);
        if (!r.ok) throw new Error(kiFehlerText(d));
        setKiZaehler((n) => n + 1);
        senden(d.text);
        setZ((alt) => ({ ...alt, verbrauch: [...alt.verbrauch, d.verbrauch] }));
      } catch (e) {
        setKiSchueler(false);
        setKiHinweis(`KI-Schüler angehalten: ${e instanceof Error ? e.message : "Fehler"}`);
      } finally {
        setKiDenkt(false);
      }
    }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kiSchueler, busy, kiDenkt, geladen, z.msgs.length, z.phase, z.brief, td.inserat]);


  if (zugang === "pruefe") return null;
  if (zugang === "nein") return <Anmeldung fertig={() => setZugang("ja")} />;

  // Den fertigen Brief sieht der Schüler erst, wenn er die umformulierten Sätze bestätigt hat.
  const briefFreigegeben = !!z.brief && (z.brief.bestaetigt || !(z.brief.umformuliert?.length ?? 0));
  const aus = busy || z.phase === "inserat" || !z.started || (z.phase === "fertig" && !z.brief);

  return (
    <div className="app">
      <main className="student" aria-label="Schülersicht">
        <header className="top">
          <div className="ava" aria-hidden="true">
            C
          </div>
          <div>
            <h1>Dein Bewerbungs-Coach</h1>
            <small>
              {schueler.name.split(" ")[0]} · {PHASE_TEXT[z.phase]}
            </small>
          </div>
          <div className="sp" />
          <button className="pill" aria-expanded={testOffen} onClick={() => setTestOffen(!testOffen)}>
            Testansicht
          </button>
        </header>
        <div className="docs">
          <button className="doc" onClick={() => setDoc({ titel: `Lebenslauf von ${schueler.name}`, hinweis: UNTERLAGEN_HINWEIS, text: schueler.lebenslauf })}>
            ✓ Lebenslauf
          </button>
          <button className="doc" onClick={() => setDoc({ titel: `Zeugnis von ${schueler.name}`, hinweis: UNTERLAGEN_HINWEIS, text: schueler.zeugnis })}>
            ✓ Zeugnis
          </button>
          {z.inserat && (
            <button className="doc" onClick={() => setDoc({ titel: "Inserat", hinweis: "Vom Schüler eingefügt", text: z.inserat })}>
              ✓ Inserat
            </button>
          )}
          {z.brief && briefFreigegeben && (
            <button className="doc" onClick={() => setBriefOffen(true)}>
              ✓ Bewerbung
            </button>
          )}
        </div>

        {!z.started ? (
          <div className="start">
            <h2>Hallo! Lass uns deine Bewerbung vorbereiten.</h2>
            <p>Ich stelle dir ein paar Fragen, damit deine Bewerbung nach dir klingt und nicht nach allen anderen. Du kannst schreiben, antippen oder sprechen.</p>
            <button className="big" onClick={starten} disabled={busy}>
              Los geht&apos;s
            </button>
          </div>
        ) : (
          <section className="chat" ref={chat} aria-live="polite">
            {z.msgs.map((m, i) => (
              <div key={i} style={{ display: "contents" }}>
                <div id={m.n ? `m${m.n}` : undefined} className={`msg ${m.r === "s" ? "du" : "c"}`}>
                  {m.t}
                </div>
                {m.b && briefFreigegeben && (
                  <button
                    type="button"
                    className={`briefKarte${m.b !== z.brief?.version ? " alt" : ""}`}
                    onClick={() => setBriefOffen(true)}
                    aria-label="Bewerbung öffnen"
                  >
                    <span className="seite" aria-hidden="true" />
                    <span>
                      <b>Bewerbung an {z.brief?.empfaenger.firma}</b>
                      <span>{m.b === z.brief?.version ? `Version ${m.b}, antippen zum Öffnen` : `Version ${m.b}, inzwischen geändert`}</span>
                    </span>
                  </button>
                )}
                {m.b && m.b === z.brief?.version && !z.brief.bestaetigt && (z.brief.umformuliert?.length ?? 0) > 0 && (
                  <div className="umform">
                    <b>Stimmt das so?</b>
                    {z.brief.umformuliert.map((u, k) => (
                      <div key={k} className="paar">
                        <span className="von">Du: «{u.schueler}»</span>
                        <span className="zu">Im Brief: «{u.brief}»</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {z.phase === "inserat" && !busy && (
              <div className="inserat">
                <b>Inserat einfügen</b>
                <span className="s">Kopiere den Text der Lehrstelle hier hinein.</span>
                <textarea aria-label="Text des Inserats" value={z.insDraft} onChange={(e) => setZ({ ...z, insDraft: e.target.value })} />
                <button className="big" type="button" onClick={() => inseratUebernehmen()} disabled={!z.insDraft.trim()}>
                  Inserat übernehmen
                </button>
              </div>
            )}
            {busy && (
              <div className="typing" aria-label="Coach schreibt">
                <i />
                <i />
                <i />
              </div>
            )}
            {busy && briefStand && <div className="s" data-test="briefstand">{standText(briefStand)}</div>}
            {busy && sucht && <div className="s">Ich schaue kurz, ob für deinen Brief noch etwas fehlt …</div>}
            {fehler && <div className="err">{fehler}</div>}
            {z.phase === "fertig" && !busy && !z.brief && (
              <button className="big schreib" type="button" onClick={briefStarten}>
                Bewerbung schreiben lassen
              </button>
            )}
          </section>
        )}

        {!busy && z.sugg.length > 0 && (
          <div className="chips">
            {z.sugg.map((s, i) => (
              <button
                key={i}
                type="button"
                className={`chip${wahl.includes(i) ? " on" : ""}`}
                onClick={() => (z.multi ? setWahl(wahl.includes(i) ? wahl.filter((x) => x !== i) : [...wahl, i]) : senden(s))}
              >
                {s}
              </button>
            ))}
            {z.multi && wahl.length > 0 && (
              <button type="button" className="chip go" onClick={() => senden(wahl.map((i) => z.sugg[i]).join(", "))}>
                Senden
              </button>
            )}
          </div>
        )}

        <form
          className="compose"
          onSubmit={(e) => {
            e.preventDefault();
            senden(eingabe);
          }}
        >
          {sprache && (
            <button type="button" className={`icon mic${hoert ? " rec" : ""}`} aria-label={hoert ? "Aufnahme stoppen" : "Sprechen"} onClick={mikrofon} disabled={aus}>
              🎤
            </button>
          )}
          <textarea
            rows={1}
            placeholder="Schreib deine Antwort …"
            aria-label="Deine Antwort"
            value={eingabe}
            disabled={aus}
            onChange={(e) => setEingabe(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                senden(eingabe);
              }
            }}
          />
          <button className="icon send" aria-label="Senden" disabled={aus || !eingabe.trim()}>
            ➤
          </button>
        </form>
      </main>

      {testOffen && (
        <Testansicht
          z={z}
          schliessen={() => setTestOffen(false)}
          schuelerWechseln={(pid) => setZ(neuerZustand(pid))}
          neuStarten={() => setZ(neuerZustand(z.pid))}
          phaseB={() => {
            setZ({
              ...z,
              started: true,
              phase: "inserat",
              msgs: z.msgs.length ? z.msgs : [{ r: "c", t: "Füge hier das Inserat der Lehrstelle ein, auf die du dich bewerben willst." }],
            });
            if (window.innerWidth <= 1000) setTestOffen(false);
          }}
          zeigeUnterlage={(art) =>
            setDoc({ titel: `${art === "lebenslauf" ? "Lebenslauf" : "Zeugnis"} von ${schueler.name}`, hinweis: UNTERLAGEN_HINWEIS, text: schueler[art] })
          }
          zeigeNachricht={zeigeNachricht}
          briefJetzt={z.inserat && !busy ? briefStarten : undefined}
          nachbessern={z.brief && z.inserat && !busy ? () => briefAnfordern(z, undefined, "nachbessern") : undefined}
          mitChat={mitChat}
          mitChatUmschalten={() => setMitChat((an) => !an)}
          mitPlan={mitPlan}
          mitPlanUmschalten={() => setMitPlan((an) => !an)}
          mitRueck={mitRueck}
          mitRueckUmschalten={() => setMitRueck((an) => !an)}
          mitZwei={mitZwei}
          mitZweiUmschalten={() => setMitZwei((an) => !an)}
          kiSchueler={kiSchueler}
          kiUmschalten={() => {
            setKiSchueler((an) => !an);
            setKiZaehler(0);
            setKiHinweis("");
            kiLetzte.current = -1;
          }}
          kiZaehler={kiZaehler}
          testDaten={td}
          testDatenAendern={tdAendern}
          inseratEinsetzen={z.phase === "inserat" && td.inserat.trim() && !busy ? () => inseratUebernehmen(td.inserat) : undefined}
          kiHinweis={kiDenkt ? "Die KI schreibt als Schüler …" : kiHinweis}
          briefOeffnen={() => setBriefOffen(true)}
        />
      )}

      {doc && <Unterlage {...doc} schliessen={() => setDoc(null)} />}
      {briefOffen && z.brief && <BriefDokument brief={z.brief} schliessen={() => setBriefOffen(false)} />}
    </div>
  );
}
