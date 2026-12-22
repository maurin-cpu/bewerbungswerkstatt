# Paarvergleich («Duell»): Messlatte für Briefe, bei denen Noten von 1 bis 10 nichts mehr unterscheiden.
# Ein Prüfer in der Rolle des Lehrbetriebs sieht das Inserat und zwei Fassungen und wählt die bessere (duell.md).
# Er sieht das Gespräch nicht: Ob etwas erfunden ist, prüfen vorher die Ja/Nein-Kriterien (pruefstand.py).
#
#   duell.py vergleich NAME LAUF_A LAUF_B [fall …]  pro Fall ein Paar: Brief aus Lauf A gegen Brief aus Lauf B
#   duell.py anker NAME LAUF [fall …]               Briefe eines Laufs gegen die Ankerbriefe in scripts/loop/anker
#   duell.py probe-a NAME                           Original gegen präparierte Fassung (Briefe aus dem Prüfstand k1)
#   duell.py probe-b NAME                           echte Briefe desselben Falls aus früheren Läufen (braucht altnoten.json)
#   duell.py noten NAME                             wertet die Urteile aus
#
# Daten liegen unter $LOOP_DIR/NAME (Standard /tmp/loop). Pro Paket und Prüfer gibt es eine Datei auftrag-<P>.md;
# der Prüfer schreibt <P>.json daneben. Prüfer B sieht jedes Paar in umgekehrter Reihenfolge.
import collections, itertools, json, math, os, random, statistics, sys

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HIER = os.path.join(REPO, "scripts/loop")
B = os.environ.get("LOOP_DIR", "/tmp/loop")
FAELLE = {f["id"]: f for f in json.load(open(os.path.join(HIER, "faelle.json"), encoding="utf-8"))}
ANKER = os.path.join(HIER, "anker")
PRUEFSTAND = [("L01", "p0", "levin"), ("L02", "p0", "nina"), ("L03", "p0", "aline"), ("L04", "p0", "noah"), ("L05", "p0", "sara"),
              ("L06", "p0", "jonas"), ("L07", "v0", "dario"), ("L08", "v0", "luca"), ("L09", "v0", "mia"), ("L10", "m0", "noah")]


def lies(p):
    return open(p, encoding="utf-8").read().strip()


def brief(lauf, fall):
    return lies(f"{B}/{lauf}/{fall}/brief.txt")


def bauen(name, paare, pruefer="AB"):
    """paare: Liste aus {paket, fall, art, x: (quelle, text), y: (quelle, text), meta}. Schreibt Aufträge und paare.json."""
    d = f"{B}/{name}"
    wuerfel = random.Random(name)
    kopf = lies(os.path.join(HIER, "duell.md"))
    liste = []
    for i, p in enumerate(paare):
        erst = wuerfel.choice("xy")  # welche Fassung Prüfer A als «Brief A» sieht
        liste.append({"id": f"D{i + 1:03d}", "paket": p["paket"], "fall": p["fall"], "art": p.get("art", ""), "x": p["x"][0], "y": p["y"][0],
                      "meta": p.get("meta", {}), "links": {"A": erst, "B": "y" if erst == "x" else "x"}, "nr": {}})
    for paket in sorted({p["paket"] for p in paare}):
        os.makedirs(f"{d}/{paket}", exist_ok=True)
        for pr in pruefer:
            drin = [i for i, p in enumerate(paare) if p["paket"] == paket]
            wuerfel.shuffle(drin)
            teile = []
            for n, i in enumerate(drin, 1):
                nr = f"P{n:02d}"
                liste[i]["nr"][pr] = nr
                a, b = (paare[i]["x"], paare[i]["y"]) if liste[i]["links"][pr] == "x" else (paare[i]["y"], paare[i]["x"])
                teile.append(f"########## PAAR {nr} ##########\n\nINSERAT:\n{FAELLE[paare[i]['fall']]['inserat'].strip()}\n\n"
                             f"----- BRIEF A -----\n{a[1]}\n\n----- BRIEF B -----\n{b[1]}\n")
            form = ", ".join(f'"P{n:02d}": {{…}}' for n in range(1, len(drin) + 1))
            open(f"{d}/{paket}/auftrag-{pr}.md", "w", encoding="utf-8").write(
                f"{kopf}\n\nSchreib dein Ergebnis als gültiges JSON in die Datei, die dir im Auftrag genannt wird, genau in dieser Form (alle {len(drin)} Paare):\n"
                f'{{"P01": {{"besser": "A", "deutlich": 2, "grund": "…"}}, …}}\nalso: {{{form}}}\n\n' + "\n".join(teile))
    json.dump({"pruefer": pruefer, "paare": liste}, open(f"{d}/paare.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    for paket in sorted({p["paket"] for p in paare}):
        print(paket, sum(p["paket"] == paket for p in paare), "Paare,", os.path.getsize(f"{d}/{paket}/auftrag-{pruefer[0]}.md"), "Zeichen")


def vergleich(name, a, b, faelle):
    faelle = faelle or [f for f in FAELLE if os.path.exists(f"{B}/{a}/{f}/brief.txt") and os.path.exists(f"{B}/{b}/{f}/brief.txt")]
    bauen(name, [{"paket": f"v{i // 12 + 1}", "fall": f, "art": "vergleich", "x": (f"{a}/{f}", brief(a, f)), "y": (f"{b}/{f}", brief(b, f))}
                 for i, f in enumerate(faelle)])


def anker(name, lauf, faelle):
    faelle = faelle or [f for f in sorted(os.listdir(ANKER)) if os.path.exists(f"{B}/{lauf}/{f}/brief.txt")]
    paare = []
    for f in faelle:
        for k, stufe in enumerate(s[:-4] for s in sorted(os.listdir(f"{ANKER}/{f}")) if s.endswith(".txt")):
            paare.append({"paket": f"k{k + 1}", "fall": f, "art": f"anker:{stufe}", "x": (f"anker/{f}/{stufe}", lies(f"{ANKER}/{f}/{stufe}.txt")),
                          "y": (f"{lauf}/{f}", brief(lauf, f))})
    bauen(name, paare)


def probe_a(name):
    paare = []
    stufen = None
    for i, (lid, lauf, fall) in enumerate(PRUEFSTAND):
        fa = json.load(open(f"{B}/k1/faelschen/{lid}/faelschungen.json", encoding="utf-8"))
        nt = f"{B}/k1/faelschen/{lid}/nachtrag.json"
        fa.update(json.load(open(nt, encoding="utf-8")) if os.path.exists(nt) else {})
        stufen = stufen or list(fa)
        for j, fid in enumerate(stufen):  # lateinisches Quadrat: Jeder Prüfer sieht jeden Brief einmal, je mit einer anderen Fehlerart
            v = fa.get(fid) or {}
            if v.get("moeglich", True) and v.get("brief"):
                paare.append({"paket": f"a{(j - i) % len(stufen) + 1:02d}", "fall": fall, "art": fid, "x": (f"{lauf}/{fall}", brief(lauf, fall)),
                              "y": (f"k1/{lid}/{fid}", v["brief"].strip()), "meta": {"brief": lid}})
    bauen(name, paare, "A")


def probe_b(name):
    alt = json.load(open(f"{B}/altnoten.json", encoding="utf-8"))
    paare = []
    for fall, noten in alt.items():
        r = [l for l, _ in sorted(noten.items(), key=lambda x: -x[1])]
        t, ref = r[:4], ("p0" if "p0" not in r[:4] else r[4])
        rest = [l for l in r[4:] if l != ref]
        liste = [("b1", t[0], t[1]), ("b1", t[2], t[3]), ("b2", t[0], t[2]), ("b2", t[1], t[3]), ("b3", t[0], t[3]), ("b3", t[1], t[2]),
                 ("b4", t[0], rest[-1]), ("b4", ref, rest[len(rest) // 2]), ("b5", t[1], rest[-2]), ("b5", ref, t[0]),
                 ("b6", t[2], rest[-3]), ("b6", ref, rest[-4])]
        for paket, a, b in liste:
            art = "spitze" if a in t and b in t else "referenz" if ref in (a, b) else "oben-unten"
            paare.append({"paket": paket, "fall": fall, "art": art, "x": (f"{a}/{fall}", brief(a, fall)), "y": (f"{b}/{fall}", brief(b, fall)),
                          "meta": {"note_x": round(noten[a], 2), "note_y": round(noten[b], 2)}})
    bauen(name, paare)


def binom(k, n):
    """Zweiseitiger Vorzeichentest: Wie wahrscheinlich ist ein so einseitiges Ergebnis bei 50:50?"""
    if not n:
        return 1.0
    return min(1.0, 2 * sum(math.comb(n, i) for i in range(max(k, n - k), n + 1)) / 2 ** n)


def noten(name):
    d = f"{B}/{name}"
    x = json.load(open(f"{d}/paare.json", encoding="utf-8"))
    urteile = collections.defaultdict(dict)  # Paar-ID -> Prüfer -> (Sieger x|y, deutlich, grund, gewählter Buchstabe)
    for p in x["paare"]:
        for pr, nr in p["nr"].items():
            f = f"{d}/{p['paket']}/{pr}.json"
            if not os.path.exists(f):
                continue
            u = json.load(open(f, encoding="utf-8")).get(nr)
            if not u or u.get("besser") not in ("A", "B"):
                print("FEHLT:", p["id"], p["paket"], pr, nr)
                continue
            sieger = p["links"][pr] if u["besser"] == "A" else ("y" if p["links"][pr] == "x" else "x")
            urteile[p["id"]][pr] = (sieger, int(u.get("deutlich", 2)), u.get("grund", ""), u["besser"])
    alle = [u for v in urteile.values() for u in v.values()]
    print(f"{len(alle)} Urteile zu {len(urteile)} Paaren. «Brief A» gewählt: {100 * sum(u[3] == 'A' for u in alle) / max(1, len(alle)):.0f} % (50 % = keine Vorliebe für die Position)")
    beide = [(v["A"], v["B"]) for v in urteile.values() if len(v) == 2]
    if beide:
        print(f"Zwei Prüfer einig: {sum(a[0] == b[0] for a, b in beide)} von {len(beide)} Paaren ({100 * sum(a[0] == b[0] for a, b in beide) / len(beide):.0f} %)")
    arten = collections.defaultdict(list)
    for p in x["paare"]:
        if p["id"] in urteile:
            arten[p["art"]].append(p)
    print("\nArt            Paare  Urteile  y gewinnt   deutlich   (x = erste Quelle, y = zweite Quelle)")
    for art, ps in arten.items():
        us = [u for p in ps for u in urteile[p["id"]].values()]
        ny = sum(u[0] == "y" for u in us)
        print(f"{art:14} {len(ps):5} {len(us):8} {ny:5} ({100 * ny / len(us):3.0f} %)   {statistics.mean(u[1] for u in us):.1f}")
    v = [p for p in x["paare"] if p["art"] == "vergleich" or p["art"].startswith("anker:")]
    if v:
        print("\nPro Fall (Sieger je Prüfer; y = der geprüfte Lauf):")
        for art in sorted({p["art"] for p in v}):
            ps = [p for p in v if p["art"] == art]
            klar = [urteile[p["id"]]["A"][0] for p in ps if len(urteile[p["id"]]) == 2 and urteile[p["id"]]["A"][0] == urteile[p["id"]]["B"][0]]
            print(f"  {art}: " + "  ".join(f"{p['fall']}:{''.join(u[0] for u in urteile[p['id']].values())}" for p in ps))
            ny = klar.count("y")
            print(f"    einig entschieden: {len(klar)} von {len(ps)} Fällen, davon y besser: {ny}, x besser: {len(klar) - ny} (Vorzeichentest p = {binom(ny, len(klar)):.2f})")
    json.dump({k: {pr: u[:3] for pr, u in v.items()} for k, v in urteile.items()}, open(f"{d}/urteile.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    befehl, name = sys.argv[1], sys.argv[2]
    {"vergleich": lambda: vergleich(name, sys.argv[3], sys.argv[4], sys.argv[5:]), "anker": lambda: anker(name, sys.argv[3], sys.argv[4:]),
     "probe-a": lambda: probe_a(name), "probe-b": lambda: probe_b(name), "noten": lambda: noten(name)}[befehl]()
