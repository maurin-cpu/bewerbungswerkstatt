"use client";
import { useEffect, useRef, useState } from "react";
import type { Brief } from "@/lib/brief";
import { briefAlsText } from "@/lib/briefText";

/** Das Bewerbungsschreiben als A4-Seite. Fehlendes ist rot markiert. */
export function BriefDokument({ brief, schliessen }: { brief: Brief; schliessen: () => void }) {
  const knopf = useRef<HTMLButtonElement>(null);
  const [kopiert, setKopiert] = useState(false);
  const zu = useRef(schliessen);
  zu.current = schliessen;
  useEffect(() => {
    knopf.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && zu.current();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, []);

  async function kopieren() {
    try {
      await navigator.clipboard.writeText(briefAlsText(brief));
      setKopiert(true);
      setTimeout(() => setKopiert(false), 2000);
    } catch {
      setKopiert(false);
    }
  }

  const fehlt = (text: string) => <span className="fehlt">{text}</span>;

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label="Bewerbungsschreiben" onClick={(e) => e.target === e.currentTarget && schliessen()}>
      <div className="sheetIn briefSheet">
        <div className="sheetH">
          <h2>Deine Bewerbung</h2>
          <button className="pill" type="button" onClick={kopieren}>
            {kopiert ? "Kopiert" : "Text kopieren"}
          </button>
          <button ref={knopf} className="pill" type="button" onClick={schliessen}>
            Schliessen
          </button>
        </div>
        <p className="sheetN">Version {brief.version}. Ändern kannst du sie im Chat: Schreib einfach, was anders sein soll.</p>

        <article className="a4">
          <div className="abs">
            <div>{brief.absender.name}</div>
            <div>{brief.absender.strasse || fehlt("Strasse und Hausnummer fehlen")}</div>
            <div>{brief.absender.ort || fehlt("PLZ und Ort fehlen")}</div>
          </div>
          <div className="emp">
            <div>{brief.empfaenger.firma}</div>
            {brief.empfaenger.kontakt && <div>{brief.empfaenger.kontakt}</div>}
            <div>{brief.empfaenger.strasse || fehlt("Strasse fehlt")}</div>
            <div>{brief.empfaenger.ort || fehlt("PLZ und Ort fehlen")}</div>
          </div>
          <div className="dat">{brief.datumZeile}</div>
          <div className="bet">{brief.betreff}</div>
          <p>{brief.anrede}</p>
          {brief.absaetze.map((a, i) => (
            <p key={i}>
              {/* Lücken in eckigen Klammern («[Was dich an … anspricht]») erscheinen rot. */}
              {a.text.split(/(\[[^\]]+\])/).map((t, k) => (t.startsWith("[") && t.endsWith("]") ? <span key={k}>{fehlt(t.slice(1, -1))}</span> : t))}
            </p>
          ))}
          <p>{brief.gruss}</p>
          <p className="unt">{brief.absender.name}</p>
          {brief.beilagen?.length > 0 && (
            <div className="beil">
              <div>Beilagen</div>
              <ul>
                {brief.beilagen.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </div>
          )}
        </article>

        {brief.hinweise.length > 0 && (
          <div className="hinw">
            <b>Das solltest du noch prüfen:</b>
            <ul>
              {brief.hinweise.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
