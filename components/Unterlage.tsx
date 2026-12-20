"use client";
import { useEffect, useRef } from "react";

/** Fenster, das Lebenslauf, Zeugnis oder Inserat zeigt. */
export function Unterlage({ titel, hinweis, text, schliessen }: { titel: string; hinweis: string; text: string; schliessen: () => void }) {
  const knopf = useRef<HTMLButtonElement>(null);
  const zu = useRef(schliessen);
  zu.current = schliessen;
  useEffect(() => {
    knopf.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && zu.current();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, []);
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label={titel} onClick={(e) => e.target === e.currentTarget && schliessen()}>
      <div className="sheetIn">
        <div className="sheetH">
          <h2>{titel}</h2>
          <button ref={knopf} className="pill" type="button" onClick={schliessen}>
            Schliessen
          </button>
        </div>
        <p className="sheetN">{hinweis}</p>
        <pre className="sheetB">{text}</pre>
      </div>
    </div>
  );
}
