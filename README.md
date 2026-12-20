# Bewerbungswerkstatt, Prototyp 1: Interview-Coach

Ein KI-Coach befragt Sekundarschüler im Chat und baut daraus ein Profil auf, aus dem
später eine individuelle Lehrstellen-Bewerbung entsteht. Prototyp 1 testet nur das
Fragen und das Profil, noch nicht das Schreiben. Alle Daten sind erfunden.

Mehr zur Idee, Architektur und zu den Regeln: [CLAUDE.md](CLAUDE.md).

## Lokal starten

```bash
npm install
cp .env.example .env.local   # ANTHROPIC_API_KEY eintragen
npm run dev
```

Dann http://localhost:3000 öffnen. Die Testansicht (Knopf oben rechts) zeigt, wie die
KI das Profil füllt, ob die Belege stimmen und was die Runden kosten.

## Auf Vercel stellen

1. Auf https://vercel.com mit GitHub anmelden, «Add New Project», dieses Repo wählen.
2. Unter «Environment Variables» eintragen:
   - `ANTHROPIC_API_KEY`: Schlüssel von https://platform.claude.com
   - `APP_PASSWORT`: Passwort für den Prototyp
3. «Deploy». Danach geht jede Änderung auf `main` automatisch online.

Bei Anthropic unter «Limits» ein Monatslimit setzen, zum Beispiel 20 Dollar.

## Automatischer Test

```bash
npm run simulate -- luca baeck   # Testschüler: luca | sara | noah, Inserat: baeck | kv | log
```

Eine zweite KI spielt den Testschüler. Am Ende steht ein Bericht: Runden, belegte
Themen, Stärken mit geprüftem Beleg, ungeprüfte Einträge, Anteil aus dem Cache, Kosten.
