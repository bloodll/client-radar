"""Count genuinely new OSM links once, across branches and channels."""
from datetime import date

PREFIXES={'tg':'https://t.me/','wa':'https://wa.me/','vk':'https://vk.com/','phone':'tel:','email':'mailto:'}

def track(db, previous, current, previous_places):
    """Use the date of the source extract, never infer an opening or verified owner."""
    before={s for links in previous.values() for s in links}
    present={}
    for key,links in current.items():
        stamp=db['newDates'][key]
        for s in links:
            present[s]=min(stamp,present.get(s,stamp))
    delta=set(present)-before
    release=date.fromisoformat(db['stats']['refreshEnd'])
    stamps={s:d for s,d in db.get('contactAdded',{}).items() if s in present}
    stamps.update({s:present[s] for s in sorted(delta)})
    db['contactAdded']={s:d for s,d in stamps.items() if 0<=(release-date.fromisoformat(d)).days<30}
    gained=set(current)-set(previous)
    removed=set(previous)-set(current)
    info={'links':len(delta),'lostLinks':len(before-set(present)),
          'byChannel':{k:sum(s.startswith(p) for s in delta) for k,p in PREFIXES.items()},
          'gained':len(gained),'lost':len(removed),
          'places':len(set(current)-previous_places),'through':release.isoformat()}
    # A repeat build of the same inputs must not erase the last real change.
    if delta or info['lostLinks'] or gained or removed or 'changes' not in db['stats']:
        db['stats']['changes']=info
    db['stats']['recentLinks']=len(db['contactAdded'])

def validate(db, previous, current, *, rebase=False):
    if not previous or not current:raise ValueError('Empty contact snapshot')
    if not rebase and len(current)<len(previous)*.95:
        raise ValueError('Unusual contact loss')
    links={s for group in current.values() for s in group}
    if db['stats']['uniqueLinks']!=len(links) or len(current)!=db['stats']['contacts']:
        raise ValueError('Contact statistics mismatch')
    if set(current).intersection(db['hidden']):
        raise ValueError('Hidden contacts leaked')
    if any(not s.startswith(tuple(PREFIXES.values())) for s in links):
        raise ValueError('Unknown contact channel')
    for prefix in PREFIXES.values():
        old={s for group in previous.values() for s in group if s.startswith(prefix)}
        new={s for s in links if s.startswith(prefix)}
        if not rebase and len(old)>50 and len(old & new)<.9*len(old):
            raise ValueError('Large contact loss for '+prefix)
    if not set(db['contactAdded']).issubset(links):
        raise ValueError('Orphan contact timestamps')
