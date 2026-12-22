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
