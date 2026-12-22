# abdeckung.py paket <fall> <lauf...>  -> /tmp/loop/abdeckung/<fall>/auftrag.md (Gespräche unter Zufallscodes)
# Mit ABD=<ordner> landen Pakete und Urteile in /tmp/loop/<ordner> (Standard: abdeckung).
# abdeckung.py noten                   -> Abdeckung in Prozent pro Lauf und Fall, aus A.json und B.json
import json,sys,os,random,string,collections
B='/tmp/loop'; A=os.environ.get('ABD','abdeckung'); FK=json.load(open(B+'/fakten.json')); Z=B+'/'+A+'/zuordnung.json'
os.makedirs(B+'/'+A,exist_ok=True); z=json.load(open(Z)) if os.path.exists(Z) else {}
if sys.argv[1]=='paket':
    f=sys.argv[2]; d=f'{B}/{A}/{f}'; os.makedirs(d,exist_ok=True); teile=[]
    laeufe=sys.argv[3:]; random.shuffle(laeufe)
    for l in laeufe:
        x=json.load(open(f'{B}/{l}/{f}/stand.json')); k=''.join(random.choices(string.ascii_uppercase,k=4)); z[k]=[l,f]
        g='\n\n'.join((f"Coach: {m['t']}" if m['r']=='c' else f"SCHÜLER: {m['t']}") for m in x['msgs'])
        teile.append(f"########## GESPRÄCH {k} ##########\n\n{g}\n")
    fk='\n'.join(f"- {a['id']}: {a['fakt']}" for a in FK[f])
    open(d+'/auftrag.md','w').write(f"""Du wertest Interviews aus. Unten steht eine Liste von Fakten aus dem Leben eines Schülers und danach {len(laeufe)} Gespräche, die verschiedene Interviewer mit demselben Schüler geführt haben. Entscheide für jedes Gespräch und jeden Fakt, ob der SCHÜLER ihn im Gespräch selbst gesagt hat.

2 = Der Schüler hat es klar gesagt (sinngemäss, auch in Mundart oder mit anderen Worten; Zahlen müssen stimmen).
1 = Nur zum Teil: Das Erlebnis kommt vor, aber die genannte Einzelheit ist unklar oder unvollständig; oder der Coach hat es gesagt und der Schüler nur bestätigt.
0 = Kommt in den Nachrichten des Schülers nicht vor.

Es zählt nur, was in den Zeilen «SCHÜLER:» steht. Bewerte jedes Gespräch für sich und streng nach dem Text, nicht danach, wie gut das Gespräch wirkt.

FAKTEN
{fk}

{chr(10).join(teile)}
Schreib dein Ergebnis als gültiges JSON in die Datei, die dir im Auftrag genannt wird, genau in dieser Form (alle Gespräche, alle Fakten):
{{"{'": {…}, "'.join(k for k in z if z[k][1]==f)}": {{"{FK[f][0]['id']}": 2, "{FK[f][1]['id']}": 0, …}}}}
""")
    json.dump(z,open(Z,'w')); print(f, len(laeufe), os.path.getsize(d+'/auftrag.md'))
else:
    W={a['id']:a['gewicht'] for v in FK.values() for a in v}; r=collections.defaultdict(dict); kern=collections.defaultdict(dict); un=[]
    for f in FK:
        erg=[]
        for p in 'AB':
            try: erg.append(json.load(open(f'{B}/{A}/{f}/{p}.json')))
            except FileNotFoundError: pass
        for k,(l,ff) in z.items():
            if ff!=f or not erg: continue
            ids=[a['id'] for a in FK[f]]
            w=[sum(e[k].get(i,0) for e in erg if k in e)/max(1,sum(1 for e in erg if k in e)) for i in ids]
            r[l][f]=100*sum(W[i]*x/2 for i,x in zip(ids,w))/sum(W[i] for i in ids)
            k3=[(i,x) for i,x in zip(ids,w) if W[i]==3]; kern[l][f]=100*sum(x/2 for i,x in k3)/len(k3)
            if len(erg)==2 and k in erg[0] and k in erg[1]: un.append(sum(abs(erg[0][k].get(i,0)-erg[1][k].get(i,0))>=2 for i in ids)/len(ids))
    faelle=[f for f in FK if any(f in r[l] for l in r)]
    print('Lauf   '+' '.join(f'{f:>7}' for f in faelle)+'       Ø   | nur Gewicht 3   | Antworten')
    for l in sorted(r):
        n=[len([m for m in json.load(open(f'{B}/{l}/{f}/stand.json'))['msgs'] if m['r']=='s']) for f in faelle if f in r[l]]
        print(f'{l:6} '+' '.join(f"{r[l].get(f,float('nan')):7.0f}" for f in faelle)+f"   {sum(r[l].values())/len(r[l]):5.1f}   | {sum(kern[l].values())/len(kern[l]):5.1f}           | {sum(n)/len(n):.0f}")
    if un: print('Prüfer weit auseinander (0 gegen 2):', f'{100*sum(un)/len(un):.1f}% der Fakten')
