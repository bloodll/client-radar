"""Refresh published contacts for known and newly discovered Radar OSM IDs. Run from repository root."""
import argparse, base64, gzip, json, re, subprocess, tempfile
from pathlib import Path
import osmium as osm
from discover import discover, tagged
from quality import extra, Evidence
from curate import record_conflicts, curate
from expand import add_region, Geography, split_vets, remember_ambiguous

ROOT = 'https://download.openstreetmap.fr/extracts/russia/'
INDEX = Path('index.html')
URLS = Path('tools/osm-regions.txt').read_text().splitlines()


def pack_places(db):
    """Keep long Overture identifiers only once across the four date/source maps."""
    meta={}
    for key,provider in db.pop('providers',{}).items():
        stamp=db['newDates'].pop(key)
        added=db['added'].pop(key,'')
        info=[provider,db['edited'].pop(key)]
        if added!=stamp:info.append(added)
        meta[key]=info
    db['placesInfo']=meta


def unpack_places(db):
    for key,info in db.pop('placesInfo',{}).items():
        db.setdefault('providers',{})[key]=info[0]
        db['edited'][key]=info[1]
        db['newDates'][key]=db['placesSource']['release']
        added=info[2] if len(info)>2 else db['newDates'][key]
        if added:db['added'][key]=added


def records(db, kinds):
    for city, (_, groups) in db['cities'].items():
        for kind, block in groups.items():
            if kind in kinds:
                for row in block[5]:
                    yield city, row


def extract(path, ids, filt):
    result = {}
    for obj in osm.FileProcessor(str(path)).with_filter(filt):
        key = {'n':'node','w':'way','r':'relation'}[obj.type_str()]+'/'+str(obj.id)
        if key in ids:
            result[key] = tagged(obj)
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
        if cache:
            sidecar=Path(cache).parent/'dates'/path.with_suffix('.json').name
            if sidecar.exists():
                edits=json.loads(sidecar.read_bytes())
                for k,t in tags.items():
                    t['_radar_edited']=edits[k][0]
                    t['_radar_version']=str(edits[k][1])
                for k,_,_,t in raw:
                    if k in edits:
                        t['_radar_edited']=edits[k][0]
                        t['_radar_version']=str(edits[k][1])
        return date,tags,raw


def refresh(cache,check,places=None,telegram=None,output=INDEX):
    html = INDEX.read_text()
    match = re.search('id="radarData">([^<]+)</script>',html)
    db = json.loads(gzip.decompress(base64.b64decode(match[1])))
    unpack_places(db)
    focus = json.loads(re.search('const focus=(.*);',html)[1])
    groups = focus['groups']
    remember_ambiguous(db)
    db.setdefault('added',{})
    anchors=Geography()
    rows = list(records(db,set(sum(groups.values(),[]))))
    initial={row[0] for _,row in rows}
    ids={k for k in initial if not k.startswith('ov/')}
    osm_initial=set(ids)
    evidence=Evidence()
    previous={row[0]:row[6:] for _,row in rows if row[6:]}
    for city,row in rows:
        if row[0] in ids and (row[0] not in db['added'] or not row[5]&8):anchors.put(row[3],row[4],city,1000)
    filt = None if cache else osm.filter.IdFilter(sorted(int(k.split('/')[1]) for k in ids))
    sources = {}
    dates = {}
    for url in (URLS[2:3] if check else URLS):
        date,tags,raw = read_source(url,ids,filt,cache)
        dates[url] = date
        if cache:
            tags.update({k:t for k,_,_,t in raw if k in initial and k not in tags})
        record_conflicts(evidence,raw)
        new=add_region(db,raw,focus,sources,ids,date,extra,anchors)
        for key,t in tags.items():
            if key in ids and (key not in sources or date>sources[key][0]):
                sources[key] = (date,t)
        print(url.split('/')[-1],len(tags),new,flush=True)
    if check:
        assert sources and any(extra(t) for _,t in sources.values())
        print('OSM smoke test passed')
        return
    split_vets(db, sources)
    if len(osm_initial.intersection(sources))<.98*len(osm_initial) or min(dates.values()) < db['stats'].get('refreshStart',''):
        raise ValueError('Incomplete or older snapshot')
    curate(db,focus,sources,dates,anchors,evidence,places,telegram,initial,previous)
    pack_places(db)
    packed = base64.b64encode(gzip.compress(json.dumps(db,ensure_ascii=False,separators=(',',':')).encode(),mtime=0)).decode()
    # Commit only a fully written, round-tripped snapshot. Earlier builds remain in Git.
    scratch = output.with_suffix('.next')
    scratch.write_text(html[:match.start(1)]+packed+html[match.end(1):])
    check_data = re.search('id="radarData">([^<]+)</script>',scratch.read_text())[1]
    if gzip.decompress(base64.b64decode(check_data)) != gzip.decompress(base64.b64decode(packed)):
        raise ValueError('Corrupt catalog')
    scratch.replace(output)


if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache')
    parser.add_argument('--check',action='store_true')
    parser.add_argument('--places',type=Path,help='Output directory from tools/overture.py')
    parser.add_argument('--telegram',type=Path,help='Optional public channel checks in NDJSON')
    parser.add_argument('--output',type=Path,default=INDEX)
    args = parser.parse_args()
    refresh(args.cache,args.check,args.places,args.telegram,args.output)
