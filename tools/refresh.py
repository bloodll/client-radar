"""Refresh published contacts for known and newly discovered Radar OSM IDs. Run from repository root."""
import argparse, base64, gzip, json, re, subprocess, tempfile
from pathlib import Path
from collections import Counter
import osmium as osm
from discover import discover
from changes import track, validate
from expand import add_region, classify, Geography

ROOT = 'https://download.openstreetmap.fr/extracts/russia/'
INDEX = Path('index.html')
URLS = Path('tools/osm-regions.txt').read_text().splitlines()


def records(db, kinds):
    for city, (_, groups) in db['cities'].items():
        for kind, block in groups.items():
            if kind in kinds:
                for row in block[5]:
                    yield city, row


def extra(tags):
    result = set()
    for field in ('phone','contact:phone','mobile','contact:mobile','email','contact:email'):
        for value in re.split('[;,\\n]', tags.get(field,'')):
            value = value.strip()
            if field.endswith('email'):
                value = value.removeprefix('mailto:').lower()
                if re.fullmatch(r'[a-z0-9._+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}',value) and '..' not in value and not value.endswith(('@example.com','@example.ru')):
                    result.add('mailto:'+value)
            else:
                number = re.sub(r'[\s().-]','',value)
                if re.fullmatch(r'(?:\+?7|8)[3489][0-9]{9}',number) and len(set(number[-7:]))>1:
                    result.add('tel:+7'+number[-10:])
    return sorted(result)


def extract(path, ids, filt):
    result = {}
    for obj in osm.FileProcessor(str(path)).with_filter(filt):
        key = {'n':'node','w':'way','r':'relation'}[obj.type_str()]+'/'+str(obj.id)
        if key in ids:
            result[key] = dict(obj.tags)
    return result


def read_source(url, ids, filt, cache):
    if not url.startswith(ROOT) or not url.endswith('-latest.osm.pbf'):
        raise ValueError(url)
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(cache or tmp)/url.split('/')[-1]
        if not cache:
            subprocess.run(['curl','-fsSL','--retry','3','--max-time','420','-o',str(path),url],check=True)
        with osm.io.Reader(str(path),osm.osm.NOTHING) as reader:
            date = reader.header().get('osmosis_replication_timestamp')[:10]
        if not re.fullmatch(r'20\d\d-\d\d-\d\d',date):
            raise ValueError('Missing source date: '+url)
        tags = json.loads(path.with_suffix('.json').read_text()) if cache else extract(path,ids,filt)
        raw = json.loads((Path(cache).parent/'more'/path.with_suffix('.json').name).read_text()) if cache else discover(path)
        return date,tags,raw


def refresh(cache,check):
    html = INDEX.read_text()
    match = re.search('id="radarData">([^<]+)</script>',html)
    db = json.loads(gzip.decompress(base64.b64decode(match[1])))
    focus = json.loads(re.search('const focus=(.*);',html)[1])
    groups = focus['groups']
    db.setdefault('added',{})
    anchors=Geography()
    rows = list(records(db,set(sum(groups.values(),[]))))
    ids = {row[0] for _,row in rows}
    initial=set(ids)
    previous={row[0]:row[6:] for _,row in rows if row[6:]}
    for city,row in rows:
        if row[0] not in db['added']:anchors.put(row[3],row[4],city,1000)
    filt = None if cache else osm.filter.IdFilter(sorted(int(k.split('/')[1]) for k in ids))
    sources = {}
    dates = {}
    for url in (URLS[2:3] if check else URLS):
        date,tags,raw = read_source(url,ids,filt,cache)
        dates[url] = date
        if cache:
            tags.update({k:t for k,_,_,t in raw if k in initial and k not in tags})
        new=add_region(db,raw,focus,sources,ids,date,extra,anchors)
        for key,t in tags.items():
            if key in ids and (key not in sources or date>sources[key][0]):
                sources[key] = (date,t)
        print(url.split('/')[-1],len(tags),new,flush=True)
    if check:
        assert sources and any(extra(t) for _,t in sources.values())
        print('OSM smoke test passed')
        return
    rows = list(records(db,set(sum(groups.values(),[]))))
    if len(initial.intersection(sources))<.98*len(initial) or min(dates.values()) < db['stats'].get('refreshStart',''):
        raise ValueError('Incomplete or older snapshot')
    # Reuse the browser rules for sites, closed places and social links.
    social = classify({k:t for k,(_,t) in sources.items()})
    hidden = set()
    by_id = {}
    covered = set()
    for city,row in rows:
        key = row[0]
        if key not in sources or social[key] is None:
            hidden.add(key)
            row[6:] = []
            continue
        date,tags = sources[key]
        links = sorted(set(social[key]+extra(tags)))
        row[6:] = links
        db['newDates'][key] = date
        if links:
            covered.add(city)
            by_id[key] = links
    stats = db['stats']
    if len(by_id)<stats['contacts']*.95:
        raise ValueError('Unusual contact loss')
    channels = Counter()
    for links in by_id.values():
        channels.update({s.split(':')[0] if not s.startswith('https:') else s.split('/')[2] for s in links})
    db['hidden'] = sorted(hidden)
    prefixes={'tg':'https://t.me/','wa':'https://wa.me/','vk':'https://vk.com/','phone':'tel:','email':'mailto:'}
    stats['uniqueChannels']={k:len({url for links in by_id.values() for url in links if url.startswith(prefix)})
                             for k,prefix in prefixes.items()}
    stats.update(cities=len(db['cities']),places=len(ids-hidden),covered=len(covered),contacts=len(by_id),channels=dict(sorted(channels.items())),
                 regions=len(dates),refreshStart=min(dates.values()),refreshEnd=max(dates.values()),
                 uniqueLinks=len({s for links in by_id.values() for s in links}))
    track(db, previous, by_id, initial)
    validate(db, previous, by_id)
    print(stats,'hidden',len(hidden))
    packed = base64.b64encode(gzip.compress(json.dumps(db,ensure_ascii=False,separators=(',',':')).encode(),mtime=0)).decode()
    # Commit only a fully written, round-tripped snapshot. Earlier builds remain in Git.
    scratch = INDEX.with_suffix('.next')
    scratch.write_text(html[:match.start(1)]+packed+html[match.end(1):])
    check_data = re.search('id="radarData">([^<]+)</script>',scratch.read_text())[1]
    if gzip.decompress(base64.b64decode(check_data)) != gzip.decompress(base64.b64decode(packed)):
        raise ValueError('Corrupt catalog')
    scratch.replace(INDEX)


if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache')
    parser.add_argument('--check',action='store_true')
    args = parser.parse_args()
    refresh(args.cache,args.check)
