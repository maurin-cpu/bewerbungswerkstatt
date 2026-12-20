"use client";
import { useState } from "react";

export function Anmeldung({ fertig }: { fertig: () => void }) {
  const [pw, setPw] = useState("");
  const [fehler, setFehler] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  async function senden(e: React.FormEvent) {
    e.preventDefault();
    setLaeuft(true);
    setFehler("");
    const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passwort: pw }) });
    setLaeuft(false);
    if (r.ok) fertig();
    else setFehler("Das Passwort stimmt nicht.");
  }
  return (
    <main className="login">
      <form onSubmit={senden}>
        <h1>Bewerbungswerkstatt</h1>
        <p className="s">Prototyp 1, nur für das Team und eingeladene Testpersonen.</p>
        <label htmlFor="pw">Passwort</label>
        <input id="pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        {fehler && <p className="err">{fehler}</p>}
        <button className="big" disabled={laeuft || !pw}>
          Anmelden
        </button>
      </form>
    </main>
  );
}
