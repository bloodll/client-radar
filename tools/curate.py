"""Assemble the public catalog. This module never reads the user's CRM."""
from collections import Counter, defaultdict
from datetime import date
import gzip
import hashlib
import json
from pathlib import Path
import re

from changes import PREFIXES, track, validate
from discover import VETS, PETS, vet_name_ok, names_vet_service
from expand import classify, norm
from quality import Evidence, date_value, extra, identifiers, site_risk

MAX_AGE = 365
ACTIVE_POST = 180
CITY_ALIAS = {
    'moscow':'Москва','moskva':'Москва','saintpetersburg':'Санкт-Петербург',
    'stpetersburg':'Санкт-Петербург','sanktpeterburg':'Санкт-Петербург',
    'ekaterinburg':'Екатеринбург','yekaterinburg':'Екатеринбург','sochi':'Сочи',
    'novosibirsk':'Новосибирск','samara':'Самара','kazan':'Казань','krasnodar':'Краснодар',
    'rostovondon':'Ростов-на-Дону','vladivostok':'Владивосток','kaliningrad':'Калининград',
    'voronezh':'Воронеж','krasnoyarsk':'Красноярск','nizhnynovgorod':'Нижний Новгород',
    'perm':'Пермь','chelyabinsk':'Челябинск','omsk':'Омск','ufa':'Уфа','irkutsk':'Иркутск',
    'tyumen':'Тюмень','tula':'Тула','барнаул':'Барнаул','мск':'Москва','спб':'Санкт-Петербург'
}


def json_lines(path):
    with gzip.open(path,'rt') as f:
        for line in f:yield json.loads(line)


def record_conflicts(evidence, raw):
    for _,x,y,t in raw:
        if t.get('place') and not t.get('amenity') and not t.get('shop'):continue
        if site_risk(t) or t.get('status') in ('closed','permanently_closed','temporarily_closed','disused','abandoned') or t.get('opening_hours') in ('off','closed'):
            evidence.add(t.get('name:ru') or t.get('name',''),x,y,identifiers(t),t.get('brand',''))


def telegram_state(previous, report, release):
    state=dict(previous)
    if report:
        for line in Path(report).read_text().splitlines():
            item=json.loads(line)
            if item.get('status') not in ('200','404','410'):continue
            u=item['tg']
            if not re.fullmatch('https://t.me/[a-z][a-z0-9_]{3,31}',u):continue
            token=hashlib.sha256(u.encode()).hexdigest()[:20]
            last=date_value(item.get('last'),release)
            if item.get('closed') or item.get('site') or item.get('blank') or item['status']!='200':
                state[token]='blocked'
            elif last:state[token]=last
    return state


def fresh(value,release,days=MAX_AGE):
    return bool(value and 0<=(release-date.fromisoformat(value)).days<=days)


def registered_city(city,x,y,anchors,cities):
    city=re.sub(r'^(?:г\.?\s+|г\.|город\s+|пос[её]лок\s+|село\s+|деревня\s+)','',city.strip(),flags=re.I)
    city=CITY_ALIAS.get(norm(city),city)
    anchor=anchors.nearest(x,y)
    if anchor and norm(anchor.split(',')[0])==norm(city):return anchor,False
    if not re.search('[а-яА-ЯёЁ]',city) or re.search(r'[0-9]{5}|https?://|[^ ,а-яА-ЯёЁа-яA-Za-z0-9.()–\-]',city):
        return anchor,True
    if len(city)<2 or len(city)>75 or re.search('област[ьи]|район|россия|республика|край$|федеральный округ',city,re.I):
        return anchor,True
    if len(cities.get(norm(city),()))==1:return next(iter(cities[norm(city)])),False
    if len(cities.get(norm(city),()))>1:return (anchor,True) if anchor else (None,True)
    return city,False


def overture_rows(path,focus,anchors,labels):
    def convert(batch):
        classified=classify({r[0]:r[6] for r in batch})
        for key,kind,city,addr,x,y,t,modified,provider in batch:
            if kind not in focus['groups']:raise ValueError('Unmapped sector '+kind)
            if classified[key] is None or site_risk(t):continue
            links=sorted(set(classified[key]+extra(t)))
            if not links:continue
            city,estimated=registered_city(city,x,y,anchors,labels)
            if not city:continue
            flags=int(bool(t.get('brand')))+8*int(estimated)
            yield city,kind,[key,t['name'],addr,x,y,flags,*links],modified,provider,t.get('brand','')
    batch=[]
    for r in json_lines(path/'candidates.jsonl.gz'):
        batch.append(r)
        if len(batch)>=12000:
            yield from convert(batch)
            batch=[]
    if batch:yield from convert(batch)


def curate(db,focus,sources,dates,anchors,evidence,places,telegram,initial,previous):
    first=not db.get('edited')
    release=date.fromisoformat(max(dates.values()))
    report=Counter()
    channels=Counter()
    kinds=set(sum(focus['groups'].values(),[]))
    labels=defaultdict(set)
    for name in db['cities']:
        labels[norm(name.split(',')[0])].add(name)
    ov=db.get('placesSource',{})
    if places:
        places=Path(places)
        meta=json.loads((places/'release.json').read_text())
        if not date_value(meta['release'],release) or meta['release']<ov.get('release',''):
            raise ValueError('Invalid or older Places snapshot')
        ov=meta
        for record in json_lines(places/'conflicts.jsonl.gz'):
            evidence.add(*record)
    states=telegram_state(db.get('tgChecks',{}),telegram,release)
    blocked=set() if places else set(db.get('siteBlocks',[]))
    signal={}
    opened={}
    edited={}
    providers={}
    output={}
    known=set()
    by_id={}
    covered=set()
    links_seen=set()
    accepted=Evidence()
    source_counts=Counter()
    original_added=db.get('added',{})
    added={}
    vet_counts=Counter()
    old_ids=set(initial)
    dates_by_id={}
    old_ov=[]
    strict_links=set()
    strict_cities=set()
    strict=Counter()
    comparison=db.get('changesSeen',{})
    prior_sites=set()
    if places:
        archive=places/'comparison.json'
        if not archive.is_file():raise ValueError('Run compare_places.py for this release first')
        history=json.loads(archive.read_text())
        comparison=history['changes']
        prior_sites=set(history['priorSites'])
    observed={}
    keys=set()

    def include(city,kind,row,stamp,modified,brand='',provider='',checked='',opening='',first_version=False):
        key,name,addr,x,y,flags,*raw_links=row
        links=[link for link in raw_links if not re.match(
            r'https://(?:t\.me/(?:.*bot$|\+)|vk\.com/(?:event\d+|market-|wall-|away\b))',link,re.I)]
        if raw_links and not links:
            report['indirectOnly']+=1
            return
        row[6:]=links
        if key in known:return
        known.add(key)
        if key in prior_sites:
            report['priorConflict']+=1
            return
        if provider and kind in (PETS,'Клиники и стоматологии','Магазины, торговые центры и рынки') and names_vet_service(name):
            kind=VETS
        if kind==VETS and not vet_name_ok(name):
            report['wrongCategory']+=1
            return
        if re.search(r'^(?:фгбу|гбу\b|гбук\b|гку\b|гбуз\b|мбу\b|фгуп|гуп\b|муп\b|государственн|администрация\b|министерство\b|главное управление\b)',name,re.I):
            report['publicInstitution']+=1
            return
        reason=evidence.hits(name,x,y,links,brand)
        if reason or key in blocked:
            if reason and not provider:blocked.add(key)
            report[reason or 'previousConflict']+=1
            return
        recent=''
        for link in links:
            if not link.startswith('https://t.me/'):continue
            token=hashlib.sha256(link.encode()).hexdigest()[:20]
            value=states.get(token,'')
            if value=='blocked' or value and not fresh(value,release,ACTIVE_POST):
                report['telegram']+=1
                return
            recent=max(value,recent)
        if not fresh(modified,release):
            report['stale']+=1
            return
        if opening and not fresh(opening,release,MAX_AGE):opening=''
        if provider and (not links or accepted.hits(name,x,y,links,brand,strict=False)):
            report['duplicate']+=1
            return
        if links and set(links).issubset(links_seen):
            report['duplicate']+=1
            return
        unique=(norm(city),norm(name),norm(addr))
        if links and addr and unique in keys:
            report['duplicate']+=1
            return
        if links:
            keys.add(unique)
            accepted.add(name,x,y,links)
            links_seen.update(links)
            by_id[key]=links
            covered.add(city)
            channels.update({s.split(':')[0] if not s.startswith('https:') else s.split('/')[2] for s in links})
            source_counts['places' if provider else 'osm']+=1
        if kind==VETS:
            vet_counts['cards']+=1
            if links:vet_counts['contacts']+=1
        groups=output.setdefault(city,[stamp,{}])[1]
        block=groups.setdefault(kind,[0,0,0,0,0,[]])
        block[0]+=1
        block[5].append(row)
        edited[key]=modified
        dates_by_id[key]=stamp
        if provider:providers[key]=provider
        if first_version:observed[key]=[modified,'new']
        elif provider and key in comparison:observed[key]=comparison[key]
        if checked or recent:signal[key]=[recent,checked]
        if opening:opened[key]=opening
        when=max(checked,recent,modified if not provider else '',observed.get(key,[''])[0])
        if links and fresh(modified,release,ACTIVE_POST) and fresh(when,release,ACTIVE_POST):
            strict['contacts']+=1
            strict['vet']+=int(kind==VETS)
            strict_cities.add(city)
            strict_links.update(links)
        if key in original_added:added[key]=original_added[key]
        elif key not in old_ids:added[key]=stamp

    social=classify({k:t for k,(_,t) in sources.items()})
    for city,(_,groups) in db['cities'].items():
        for kind,b in groups.items():
            if kind not in kinds:continue
            for row in b[5]:
                key=row[0]
                if key.startswith('ov/'):
                    if not places:
                        old_ov.append((city,kind,row,db['edited'][key],db['providers'][key],''))
                    continue
                if key not in sources:
                    report['missing']+=1
                    continue
                stamp,t=sources[key]
                reason=site_risk(t)
                if reason or social.get(key) is None:
                    report[reason or 'closedOrSite']+=1
                    continue
                name=(t.get('name:ru') or t.get('name') or '').strip()
                if not name or len(name)>170:continue
                addr=', '.join(filter(None,[t.get('addr:street') or t.get('addr:place'),t.get('addr:housenumber')]))
                row[1]=name
                row[2]=addr or t.get('addr:full') or row[2]
                row[5]=(row[5]&12)|int(bool(t.get('brand') or t.get('network') or t.get('brand:wikidata')))
                row[6:]=sorted(set(social[key]+extra(t)))
                modified=date_value(t.get('_radar_edited'),release)
                checked=max(date_value(t.get(k),release) for k in ('check_date','survey:date','contact:check_date'))
                opening=date_value(t.get('opening_date') or (not t.get('building') and t.get('start_date')),release)
                include(city,kind,row,stamp,modified,t.get('brand',''),checked=checked,opening=opening,
                        first_version=t.get('_radar_version')=='1')

    for city,kind,row,modified,provider,brand in (overture_rows(places,focus,anchors,labels) if places else old_ov):
        include(city,kind,row,ov['release'],modified,brand,provider)
    if not output or not source_counts['osm'] or not source_counts['places'] or not vet_counts['contacts']:
        raise ValueError('Insufficient coverage')
    stats=db['stats']
    start,end=min(dates.values()),max(dates.values())
    stats.update(cities=len(output),contacts=len(by_id),places=len(edited),covered=len(covered),
                 channels=dict(sorted(channels.items())),regions=len(dates),start=start,end=end,refreshStart=start,refreshEnd=end,
                 uniqueLinks=len(links_seen),uniqueChannels={k:sum(u.startswith(p) for u in links_seen) for k,p in PREFIXES.items()},
                 maxAge=MAX_AGE,bySource=dict(source_counts),vet=dict(vet_counts),excluded=dict(report))
    stats['strict']={**strict,'days':ACTIVE_POST,'covered':len(strict_cities),
                     'channels':{k:sum(u.startswith(p) for u in strict_links) for k,p in PREFIXES.items()}}
    db.update(cities=output,hidden=[],siteBlocks=sorted(blocked),newDates=dates_by_id,added=added,edited=edited,
              signals=signal,opened=opened,tgChecks=states,providers=providers,placesSource=ov,changesSeen=observed)
    db['license']='OSM © OpenStreetMap contributors · ODbL 1.0. Overture Maps Places · '+ov['release']+' · CDLA-Permissive-2.0, Apache-2.0, CC0. See licenses/places.txt'
    track(db,previous,by_id,old_ids)
    validate(db,previous,by_id,rebase=first)
    if sum(source_counts.values())!=stats['contacts'] or set(edited)!=set(dates_by_id):
        raise ValueError('Source coverage mismatch')
    print(stats,flush=True)
    return db
