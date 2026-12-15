"""Find new companies for the configured sectors and locate them within a region."""
from collections import defaultdict
from math import cos,radians
import json,re,subprocess
from pathlib import Path


def classify(tags):
    proc=subprocess.run(['node','tools/classify.cjs'],input=json.dumps(tags,ensure_ascii=False),
                        capture_output=True,text=True,check=True)
    return json.loads(proc.stdout)


def norm(s):
    return re.sub(r'[^а-яa-z0-9]+','',s.lower().replace('ё','е'))


class Geography:
    def __init__(self):
        self.cells=defaultdict(list)

    def put(self,x,y,city,radius):
        self.cells[x//10000,y//10000].append((x,y,city,radius))

    def nearest(self,x,y):
        scale=cos(radians(x/1e5))
        best,city=1e20,None
        for i in range(x//10000-1,x//10000+2):
            for j in range(y//10000-2,y//10000+3):
                for a,b,name,reach in self.cells.get((i,j),()):
                    dist=(x-a)**2+((y-b)*scale)**2
                    if dist<best and dist<=reach**2:
                        best,city=dist,name
        return city


def add_region(db,raw,focus,sources,ids,date,extra,anchors):
    # Use known city labels as anchors. Mark proximity estimates explicitly.
    labels=defaultdict(list)
    for name in db['cities']:
        labels[norm(name.split(',')[0])].append(name)
    places=Geography()

    lookup={tag:name for name,rules in focus['rules'].items() for tag in rules}
    sizes={'city':9000,'town':4500,'village':2200,'hamlet':1200}
    candidates={}
    for key,x,y,t in raw:
        place=t.get('place')
        if place in sizes:
            places.put(x,y,t.get('name:ru') or t['name'],sizes[place])
            continue
        if key in ids:
            continue
        sector=next((lookup[k+'='+t[k]] for k in ('shop','craft','amenity','healthcare','tourism','leisure','office','club') if k in t and k+'='+t[k] in lookup),None)
        if not sector or t.get('access')=='private' or t.get('disused')=='yes':continue
        if not extra(t) and not any('telegram' in k or 'whatsapp' in k or 'vk' in k or k in ('tg','contact:tg','contact:wa') or any(site in v for site in ('t.me/','vk.com/','vk.ru/','wa.me/','whatsapp.com/','telegram.me/')) for k,v in t.items()):continue
        candidates[key]=(x,y,t,sector)
    contacts=classify({k:v[2] for k,v in candidates.items()})
    added=0
    for key,(x,y,t,sector) in candidates.items():
        if contacts[key] is None or not (contacts[key] or extra(t)):continue
        city=t.get('addr:city','').strip()
        estimated=not city
        anchor=anchors.nearest(x,y)
        if not city:city=anchor or places.nearest(x,y)
        if not city or len(city)>75 or not norm(city):continue
        if anchor and norm(anchor.split(',')[0])==norm(city):city=anchor
        elif len(labels[norm(city)])==1 and anchor:city=labels[norm(city)][0]
        elif not anchor and len(labels[norm(city)])>1:continue
        name=(t.get('name:ru') or t['name']).strip()
        if not name or len(name)>170:continue
        addr=', '.join(filter(None,[t.get('addr:street') or t.get('addr:place'),t.get('addr:housenumber')]))
        flags=int(bool(t.get('brand') or t.get('brand:wikidata')))+4*int(bool(t.get('building')))+8*estimated
        groups=db['cities'].setdefault(city,[date,{}])[1]
        block=groups.setdefault(sector,[0,0,0,0,0,[]])
        block[0]+=1
        block[5].append([key,name,addr,x,y,flags])
        db['added'][key]=date
        ids.add(key)
        sources[key]=(date,t)
        added+=1
    return added
