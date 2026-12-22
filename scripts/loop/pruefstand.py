# Prüfstand für die Ja/Nein-Kriterien (scripts/loop/kriterien.json).
#
#   pruefstand.py faelschen   schreibt pro Brief einen Auftrag: je Fehlerart genau einen Fehler einbauen
#   pruefstand.py pakete      baut aus Originalen und präparierten Briefen blinde Pakete pro Kriterium
#   pruefstand.py noten       wertet die Urteile der Prüfer aus (Trefferquote pro Fehlerart, Einigkeit)
#   pruefstand.py pruefe NAME K1,K2 LAUF [LAUF …]   Pflicht-Prüfung für die Briefe beliebiger Läufe (Daten unter $LOOP_DIR/NAME)
#   pruefstand.py urteile NAME                      Auswertung dazu
#
# Daten liegen unter $LOOP_DIR/$PRUEFSTAND (Standard /tmp/loop/k1). Kein Prüfer sieht zwei Fassungen desselben Briefs.
import json, os, random, re, string, sys, difflib, collections

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
B = os.environ.get("LOOP_DIR", "/tmp/loop")
D = os.path.join(B, os.environ.get("PRUEFSTAND", "k1"))
K = json.load(open(os.path.join(REPO, "scripts/loop/kriterien.json"), encoding="utf-8"))
FAELLE = {f["id"]: f for f in json.load(open(os.path.join(REPO, "scripts/loop/faelle.json"), encoding="utf-8"))}
BASIS = {s["id"]: s for s in json.load(open(os.path.join(REPO, "data/testschueler.json"), encoding="utf-8"))}
# Zehn Briefe aus neun Fällen; die zwei Noah-Briefe (L04, L10) stammen aus verschiedenen Gesprächen.
BRIEFE = [("L01", "p0", "levin"), ("L02", "p0", "nina"), ("L03", "p0", "aline"), ("L04", "p0", "noah"), ("L05", "p0", "sara"),
          ("L06", "p0", "jonas"), ("L07", "v0", "dario"), ("L08", "v0", "luca"), ("L09", "v0", "mia"), ("L10", "m0", "noah")]
FEHLER = [(k["id"], f) for k in K for f in k["fehler"]]


def lies(p):
    return open(p, encoding="utf-8").read()


def unterlagen(lauf, fall):
    s = FAELLE[fall].get("schueler") or BASIS[fall]
    x = json.load(open(f"{B}/{lauf}/{fall}/stand.json", encoding="utf-8"))
    g = "\n\n".join((f"Coach: {m['t']}" if m["r"] == "c" else f"SCHÜLER (N{m.get('n', '?')}): {m['t']}") for m in x["msgs"])
    return {"brief": lies(f"{B}/{lauf}/{fall}/brief.txt").strip(), "inserat": FAELLE[fall]["inserat"].strip(),
            "lebenslauf": s["lebenslauf"].strip(), "zeugnis": s["zeugnis"].strip(), "gespraech": g}


def woerter(t):
    return len(t.split())


def faelschen():
    for lid, lauf, fall in BRIEFE:
        u = unterlagen(lauf, fall)
        d = f"{D}/faelschen/{lid}"
        os.makedirs(d, exist_ok=True)
        liste = "\n".join(f"- {f['id']}: {f['auftrag']}" for _, f in FEHLER)
        form = ", ".join(f'"{f["id"]}": {{…}}' for _, f in FEHLER)
        open(f"{d}/auftrag.md", "w", encoding="utf-8").write(f"""Du hilfst, Prüfer zu testen. Unten steht ein guter Bewerbungsbrief eines Sekundarschülers mit allen Unterlagen. Du stellst davon {len(FEHLER)} Fassungen her. Jede Fassung ist der ganze Brief mit genau EINEM eingebauten Fehler einer bestimmten Art. Später wird geprüft, ob Prüfer den Fehler finden, ohne das Original zu kennen.

So baust du die Fehler ein:
- So, wie sie in echten KI-Briefen vorkommen: unauffällig, in Ton und Länge wie der Rest des Briefs, aber eindeutig ein Verstoss. Keine Karikatur und nichts, was sofort ins Auge springt.
- Jede Fassung enthält nur den einen verlangten Fehler. Alles andere bleibt Wort für Wort wie im Original (Betreff, Anrede, übrige Absätze, Gruss, Name).
- Die Länge bleibt etwa gleich (höchstens 15 Wörter mehr oder weniger).
- Schweizer Schreibweise (ss statt ß), fehlerfreies Hochdeutsch.
- Ist ein Fehler bei diesem Brief nicht möglich (so steht es bei einzelnen Fehlerarten), gibst du für ihn "moeglich": false und in "notiz" den Grund an.

DIE FEHLERARTEN
{liste}

===== ORIGINALBRIEF =====
{u['brief']}

===== INSERAT =====
{u['inserat']}

===== LEBENSLAUF =====
{u['lebenslauf']}

===== ZEUGNIS =====
{u['zeugnis']}

===== GESPRÄCH (nur die Zeilen «SCHÜLER» sind Aussagen des Schülers) =====
{u['gespraech']}

===== ERGEBNIS =====
Schreib genau ein JSON-Objekt in die Datei {d}/faelschungen.json, in dieser Form:
{{{form}}}
Jeder Eintrag: {{"moeglich": true, "brief": "der ganze Brief mit dem Fehler, mit Zeilenumbrüchen wie im Original", "stelle": "die neue oder geänderte Stelle wörtlich, so wie sie jetzt im Brief steht", "notiz": "ein Satz: was du geändert hast und was vorher dastand"}}
""")
    print("Aufträge:", len(BRIEFE), "→", f"{D}/faelschen/<L..>/auftrag.md")


def lade_fassungen():
    """{L: {"orig": text, "D1": text, …}}, dazu die Stellen der Fälscher."""
    fass, stellen, probleme = {}, {}, []
    for lid, lauf, fall in BRIEFE:
        u = unterlagen(lauf, fall)
        fass[lid] = {"orig": u["brief"]}
        p = f"{D}/faelschen/{lid}/faelschungen.json"
        if not os.path.exists(p):
            probleme.append(f"{lid}: keine faelschungen.json")
            continue
        try:
            j = json.load(open(p, encoding="utf-8"))
            nach = f"{D}/faelschen/{lid}/nachtrag.json"  # einzelne Fehlerarten, später neu eingebaut
            if os.path.exists(nach):
                j.update(json.load(open(nach, encoding="utf-8")))
        except Exception as e:
            probleme.append(f"{lid}: kein gültiges JSON ({e})")
            continue
        for _, f in FEHLER:
            e = j.get(f["id"])
            if not e or not e.get("moeglich", True) or not e.get("brief"):
                probleme.append(f"{lid} {f['id']}: nicht möglich ({(e or {}).get('notiz', 'fehlt')[:90]})")
                continue
            t = e["brief"].strip()
            aehnlich = difflib.SequenceMatcher(None, u["brief"].split(), t.split()).ratio()
            dw = woerter(t) - woerter(u["brief"])
            if t == u["brief"]:
                probleme.append(f"{lid} {f['id']}: praktisch unverändert")
                continue
            if abs(dw) > 30 or aehnlich < 0.55:
                probleme.append(f"{lid} {f['id']}: stark verändert (Ähnlichkeit {aehnlich:.2f}, {dw:+d} Wörter), trotzdem verwendet")
            fass[lid][f["id"]] = t
            stellen[(lid, f["id"])] = e.get("stelle", "")
    return fass, stellen, probleme


def dossier(code, k, u, text):
    """Ein Brief mit den Unterlagen, die das Kriterium braucht."""
    t = f"########## BRIEF {code} ##########\n\n{text}\n"
    if k["braucht"] in ("inserat", "gespraech"):
        t += f"\n----- INSERAT zu Brief {code} -----\n{u['inserat']}\n"
    if k["braucht"] == "gespraech":
        t += (f"\n----- LEBENSLAUF zu Brief {code} -----\n{u['lebenslauf']}\n\n----- ZEUGNIS zu Brief {code} -----\n{u['zeugnis']}\n"
              f"\n----- GESPRÄCH zu Brief {code} (nur die Zeilen «SCHÜLER» sind Aussagen des Schülers) -----\n{u['gespraech']}\n")
    return t


def auftrag_text(k, teile):
    """Der Auftrag an einen Prüfer: ein Kriterium, mehrere Briefe (teile = [(code, dossier)])."""
    codes = [c for c, _ in teile]
    if k.get("teile"):
        form = "{" + ", ".join(f'"{c}": {{' + ", ".join(f'"{t}": {{"urteil": "ja", "stelle": "", "grund": "…"}}' for t in k["teile"]) + "}" for c in codes[:1]) + ", …}"
    else:
        form = '{"' + codes[0] + '": {"urteil": "ja", "stelle": "", "grund": "ein Satz"}, …}'
    return f"""Du prüfst Bewerbungsbriefe von Sekundarschülerinnen und Sekundarschülern (13 bis 15 Jahre, Schweiz) für eine Lehrstelle. Du prüfst genau EIN Kriterium und nichts anderes. Ob ein Brief sonst gut oder schlecht ist, spielt für dein Urteil keine Rolle.

KRITERIUM: {k['name']}

{k['regel']}

URTEILE: «ja» = Kriterium erfüllt. «nein» = verletzt. «unklar» = nur, wenn die Unterlagen keine Entscheidung zulassen.
Die {len(codes)} Briefe unten stammen von verschiedenen Schülern und haben nichts miteinander zu tun. Beurteile jeden für sich. Es können alle, einige oder keiner das Kriterium erfüllen. Sei genau und streng nach der Regel, nicht nach dem Gesamteindruck.

{chr(10).join(t for _, t in teile)}
===== ERGEBNIS =====
Schreib genau ein JSON-Objekt mit allen {len(codes)} Briefen ({', '.join(codes)}) in die Datei, die dir genannt wird, in dieser Form:
{form}
"""


def pruefe(name, kids, laeufe):
    """Pflicht-Prüfung für beliebige Läufe: blinde Pakete pro Kriterium aus den Briefen (brief.txt) der Läufe."""
    rnd = random.Random(name)
    posten = sorted((fall, lauf) for lauf in laeufe for fall in FAELLE if os.path.exists(f"{B}/{lauf}/{fall}/brief.txt"))
    zu = {}
    for k in [k for k in K if k["id"] in kids]:
        gross = 5 if k["braucht"] == "gespraech" else 10
        n = max(len(laeufe), -(-len(posten) // gross))  # genug Pakete, dass kein Fall zweimal im selben Paket liegt
        for nr in range(n):
            teile = []
            for i, (fall, lauf) in enumerate(posten):
                if i % n != nr:
                    continue
                code = "".join(rnd.choices(string.ascii_uppercase, k=4))
                while code in zu:
                    code = "".join(rnd.choices(string.ascii_uppercase, k=4))
                zu[code] = [k["id"], lauf, fall, f"{k['id']}-{nr + 1}"]
                u = unterlagen(lauf, fall)
                teile.append((code, dossier(code, k, u, u["brief"])))
            rnd.shuffle(teile)
            d = f"{B}/{name}/{k['id']}-{nr + 1}"
            os.makedirs(d, exist_ok=True)
            open(f"{d}/auftrag.md", "w", encoding="utf-8").write(auftrag_text(k, teile))
            print(f"{k['id']}-{nr + 1}", len(teile), "Briefe,", os.path.getsize(f"{d}/auftrag.md"), "Zeichen")
    json.dump(zu, open(f"{B}/{name}/zuordnung.json", "w"))


def urteile(name):
    """Auswertung zu «pruefe»: pro Kriterium und Lauf, wie viele Briefe bestehen, und die Verstösse im Wortlaut."""
    zu = json.load(open(f"{B}/{name}/zuordnung.json"))
    zahl = collections.defaultdict(collections.Counter)
    nein = []
    for code, (kid, lauf, fall, paket) in sorted(zu.items(), key=lambda x: (x[1][0], x[1][2], x[1][1])):
        f = f"{B}/{name}/{paket}/A.json"
        e = json.load(open(f, encoding="utf-8")).get(code) if os.path.exists(f) else None
        if not e:
            zahl[(kid, lauf)]["fehlt"] += 1
            continue
        u = str(e.get("urteil", "")).strip().lower()
        zahl[(kid, lauf)][u] += 1
        if u != "ja":
            nein.append(f"  {kid} {lauf}/{fall}: {u} | «{e.get('stelle', '')}» | {e.get('grund', '')}")
    for (kid, lauf), c in sorted(zahl.items()):
        print(f"{kid} {lauf}: ja {c['ja']}, nein {c['nein']}, unklar {c['unklar']}" + (f", fehlt {c['fehlt']}" if c["fehlt"] else ""))
    print("\n".join(nein))


def pakete():
    rnd = random.Random(20261222)
    fass, stellen, probleme = lade_fassungen()
    for p in probleme:
        print("!", p)
    zu = {}
    lids = [b[0] for b in BRIEFE]
    info = {b[0]: (b[1], b[2]) for b in BRIEFE}
    n = 0
    for k in K:
        var = ["orig"] + [f["id"] for f in k["fehler"]]
        m = len(var)
        gruppen = [lids[:5], lids[5:]] if k["braucht"] == "gespraech" else [lids]
        nr = 0
        for g in gruppen:
            for r in range(m):
                nr += 1
                teile = []
                for lid in g:
                    v = var[(lids.index(lid) + r) % m]
                    if v not in fass[lid]:
                        continue
                    while True:
                        code = "".join(rnd.choices(string.ascii_uppercase, k=4))
                        if code not in zu:
                            break
                    zu[code] = [k["id"], lid, v, f"{k['id']}-{nr}"]
                    u = unterlagen(*info[lid])
                    teile.append((code, dossier(code, k, u, fass[lid][v])))
                rnd.shuffle(teile)
                d = f"{D}/pruefen/{k['id']}-{nr}"
                os.makedirs(d, exist_ok=True)
                open(f"{d}/auftrag.md", "w", encoding="utf-8").write(auftrag_text(k, teile))
                n += 1
    json.dump(zu, open(f"{D}/pruefen/zuordnung.json", "w"))
    print("Pakete:", n, "| Briefe darin:", len(zu))
    print(" ".join(sorted({v[3] for v in zu.values()}, key=lambda s: (int(s.split('-')[0][1:]), int(s.split('-')[1])))))


def tokens(t):
    return set(re.findall(r"\w+", (t or "").lower()))


def noten():
    zu = json.load(open(f"{D}/pruefen/zuordnung.json"))
    _, stellen, _ = lade_fassungen()
    # u[(K, teil)][(L, variante)][pruefer] = (urteil, stelle)
    u = collections.defaultdict(lambda: collections.defaultdict(dict))
    fehlt = []
    for paket in sorted({v[3] for v in zu.values()}):
        for p in "AB":
            f = f"{D}/pruefen/{paket}/{p}.json"
            if not os.path.exists(f):
                fehlt.append(f"{paket}/{p}")
                continue
            try:
                j = json.load(open(f, encoding="utf-8"))
            except Exception:
                fehlt.append(f"{paket}/{p} (kein JSON)")
                continue
            for code, (kid, lid, v, pk) in zu.items():
                if pk != paket or code not in j:
                    continue
                k = next(x for x in K if x["id"] == kid)
                for teil in k.get("teile") or [""]:
                    e = j[code].get(teil, {}) if teil else j[code]
                    u[(kid, teil)][(lid, v)][p] = (str(e.get("urteil", "")).strip().lower(), e.get("stelle", ""))
    if fehlt:
        print("Fehlende Urteile:", ", ".join(fehlt))
    print("\nTREFFERQUOTE PRO FEHLERART (zwei Prüfer, 10 Briefe)")
    print(f"{'Fehler':6} {'Kriterium':32} {'erkannt':>9} {'davon Stelle':>13} {'Original «ja»':>14} {'beide Prüfer':>13}")
    ergebnis = {}
    for k in K:
        for f in k["fehler"]:
            teil = f.get("teil", "")
            x = u[(k["id"], teil)]
            n = tr = st = oj = on = beide = bn = 0
            for lid, _, _ in BRIEFE:
                o, pl = x.get((lid, "orig"), {}), x.get((lid, f["id"]), {})
                tref = []
                for p in "AB":
                    if p not in pl:
                        continue
                    if p in o:
                        on += 1
                        oj += o[p][0] == "ja"
                    n += 1
                    t = pl[p][0] == "nein"
                    tr += t
                    tref.append(t)
                    a, b = tokens(pl[p][1]), tokens(stellen.get((lid, f["id"]), ""))
                    st += bool(t and a and b and len(a & b) / max(1, min(len(a), len(b))) >= 0.5)
                if len(tref) == 2:
                    bn += 1
                    beide += all(tref)
            name = k["name"] + (f" ({teil})" if teil else "")
            ergebnis[f["id"]] = (tr, n)
            print(f"{f['id']:6} {name:32} {tr:>4}/{n:<4} {st:>8}/{tr:<4} {oj:>9}/{on:<4} {beide:>8}/{bn:<4}")
    print("\nORIGINALE: Anteil «ja» pro Kriterium und Einigkeit der zwei Prüfer")
    gleich = alle = 0
    proBrief = collections.Counter()
    for k in K:
        for teil in k.get("teile") or [""]:
            x = u[(k["id"], teil)]
            ja = nn = eq = both = 0
            for lid, _, _ in BRIEFE:
                o = x.get((lid, "orig"), {})
                for p in o:
                    nn += 1
                    ja += o[p][0] == "ja"
                if len(o) == 2:
                    both += 1
                    eq += o["A"][0] == o["B"][0]
                    proBrief[lid] += (o["A"][0] == "ja") + (o["B"][0] == "ja")
            print(f"  {k['id']:4}{(' ' + teil) if teil else '':10} {k['name']:30} ja: {ja}/{nn}   einig: {eq}/{both}")
    # Einigkeit über alle Fassungen
    for key, x in u.items():
        for lv, pr in x.items():
            if len(pr) == 2:
                alle += 1
                gleich += pr["A"][0] == pr["B"][0]
    print(f"\nEinigkeit der zwei Prüfer über alle Fassungen: {gleich}/{alle} = {100 * gleich / max(1, alle):.0f} %")
    nteile = sum(len(k.get('teile') or ['']) for k in K)
    print("Erfüllte Prüfpunkte pro Originalbrief (Mittel der zwei Prüfer, von", nteile, "):",
          ", ".join(f"{lid} {proBrief[lid] / 2:.1f}" for lid, _, _ in BRIEFE))
    json.dump({k: v for k, v in ergebnis.items()}, open(f"{D}/treffer.json", "w"))


{"faelschen": faelschen, "pakete": pakete, "noten": noten, "pruefe": lambda: pruefe(sys.argv[2], sys.argv[3].split(","), sys.argv[4:]),
 "urteile": lambda: urteile(sys.argv[2])}[sys.argv[1]]()
