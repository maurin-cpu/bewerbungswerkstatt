# Optimierungs-Loop

Spielt den ganzen Ablauf mit Agenten durch, ohne API-Schlüssel: Ein Agent ist der Coach (sieht nur
`coach.md`), einer der Schüler (sieht nur `schueler.md`), Opus schreibt den Brief, zwei Prüfer benoten
blind nach `bewertung.md`. Prompts, Schema, Profil und Brief-Auftrag kommen aus `lib/` und `prompts/`.

- `faelle.json`: neun erfundene Schüler mit einem festen «versteckten Leben», sechs mit erfundenem, drei
  (Levin, Nina, Aline) mit echtem Inserat und bewusst wenig Material.
  So lässt sich messen, was der Coach herausholt. Jonas und Dario waren die Gegenprobe; für die nächste
  Runde braucht es neue zurückgehaltene Fälle.
- `relais.ts` (Kurzform `r`): gibt die Nachrichten weiter und wendet den echten Code an.
- `coach-kurz.md`: der getestete kürzere Coach-Prompt (nicht übernommen, siehe unten).

Beispiele in Prompts nie aus diesen Fällen nehmen, sonst misst der Test sich selbst.

## Ergebnis vom 22.12.2026 (6 Fälle, 2 blinde Prüfer, Note 1 bis 10)

| | Brief | Ausbeute | Führung | Aufwand |
| --- | --- | --- | --- | --- |
| Alter Stand (f3afbb7) | 8.5 | 8.6 | 7.5 | 7.9 |
| Alter Coach, neuer Brief-Ablauf | 8.9 | 8.6 | 7.5 | 7.9 |
| Neuer Coach, neuer Brief-Ablauf | 8.8 | 8.4 | 8.3 | 7.5 |

Der neue Brief-Ablauf (erster Satz, Motivation, Szenen mit Ergebnis, letzter Schliff) ist in allen
sechs Fällen besser und wurde übernommen. Der kürzere Coach führt besser, holt aber nicht mehr heraus;
der Coach blieb deshalb unverändert.

Grenzen: ein Brief pro Fall und Fassung; Unterschiede unter etwa 0.3 sind Rauschen. Prüfer und Schüler
sind KI. Die Agenten liefen mit dem jeweils neusten Sonnet und Opus, nicht mit den im Code gesetzten 5.5.
Der Schema-Schritt mit Sonnet wurde nicht mitgetestet.

## Zweite Runde vom 22.12.2026: drei echte Inserate (Röösli, Weyermann, Volg)

Echte Inserate sagen oft wenig über den Betrieb, ohne Adresse und Kontaktperson.

| | Brief | Ausbeute |
| --- | --- | --- |
| Heutiger Coach, neuer Brief-Ablauf | 8.5 bis 8.7 | 8.8 |
| Coach mit «genau eine Frage pro Nachricht» | 7.8 bis 7.9 | 6.3 bis 6.5 |

- **Strenge Einzelfragen schaden.** Doppelfragen stören die Prüfer, bringen aber mehr Material. Der Coach
  blieb unverändert, ausser dass Botschafter im Inserat nicht als Kontaktperson gelten.
- **Je besser das Gespräch, desto besser der Brief.** Das Material entscheidet mehr als der Schliff.
- **Letzter Schliff:** erste Fassung +0.1 gegenüber dem Entwurf, korrigierte Fassung +0.2 und in keinem der
  sechs Fälle schlechter. Korrigiert: gute Schlusssätze bleiben, «man» wird nicht zu falschem «ich» oder
  «wir», Anrede nur mit echter Kontaktperson, zu lange Fassungen verwirft der Code.

## Messlatte seit 22.12.2026: zwei Stufen statt Noten

Noten von 1 bis 10 unterscheiden gute Briefe nicht mehr (92 % zwischen 8 und 9; derselbe Brief bekam je nach Runde
bis zu 0.7 Punkte mehr oder weniger). Gemessen wird darum in zwei Stufen:

1. **Pflicht** (`pruefstand.py`, `kriterien.json`): zehn Ja/Nein-Kriterien, der Prüfer sieht das Gespräch.
   Hier fällt auf, was erfunden oder aufgeblasen ist.
2. **Duell** (`duell.py`, `duell.md`): Ein Prüfer in der Rolle des Lehrbetriebs sieht Inserat und zwei Fassungen und
   wählt die bessere. Zwei Prüfer, der zweite sieht die Paare in umgekehrter Reihenfolge. Nur einig entschiedene Paare
   zählen; nennt ein Prüfer das Paar «fast gleich», gilt es als unentschieden.

Die Reihenfolge ist zwingend: Im Duell gewinnt eine aufgeblasene Zahl eher, als dass sie auffällt.

```bash
python3 scripts/loop/duell.py vergleich NAME LAUF_A LAUF_B   # Briefe zweier Läufe, pro Fall ein Paar
python3 scripts/loop/duell.py anker NAME LAUF                # Briefe eines Laufs gegen die Ankerbriefe
python3 scripts/loop/duell.py noten NAME                     # Auswertung
python3 scripts/loop/pruefstand.py pruefe NAME K1,K2 LAUF_A LAUF_B   # Pflicht für die Briefe beliebiger Läufe (blinde Pakete)
python3 scripts/loop/pruefstand.py urteile NAME                      # Auswertung dazu
```

Rückfragen des Briefschreibers: Der Auftrag liegt seit dem 22.12.2026 als `prompts/luecken.md` bei den Prompts der App
(höchstens drei Lücken mit je einer Frage). `r luecken` und `r weiter` benutzen denselben Code wie die App (`lib/luecken.ts`).
Die Auswahl zwischen zwei Fassungen in der App (`prompts/auswahl.md`) hat dieselben Kriterien wie `duell.md`, aber für ein
einzelnes Paar; wer die Kriterien ändert, ändert beide Dateien.

`anker/<fall>/`: `referenz.txt` (der Brief, der in allen früheren Runden mitlief) und `bestmarke.txt` (der beste
bisherige Brief des Falls, im Duell unter den besten vier ermittelt). Schlägt eine neue Fassung die Bestmarke bei beiden
Prüfern, wird sie die neue Bestmarke. Ergebnisse der Proben stehen in `ergebnisse-schritt1-3.md`.
