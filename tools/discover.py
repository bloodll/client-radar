"""Extract geocoded OSM businesses and populated places."""
import osmium as osm
import json
from pathlib import Path

FIELDS = 'amenity shop craft office leisure tourism healthcare sport club'.split()
def discover(path):
    out=[]
    fp=osm.FileProcessor(str(path),osm.osm.NODE|osm.osm.WAY).with_locations('flex_mem').with_filter(osm.filter.KeyFilter(*FIELDS,'place'))
    for obj in fp:
        t=obj.tags
        name=t.get('name:ru') or t.get('name')
        if not name:continue
        place=t.get('place') in ('town','city','village','hamlet','isolated_dwelling')
        if not place and not any(k in t for k in ('phone','email','mobile','website','url','telegram','whatsapp','vk','vkontakte','social_media','contact:website','contact:phone','contact:mobile','contact:email','contact:vk','contact:vkontakte','contact:telegram','contact:whatsapp','contact:social','contact:social_media','contact:telegram:username','contact:telegram_username','contact:vk.com','contact:whatsapp:phone','contact:tg','contact:url','contact:vk_id','tg','website:vk','website:telegram','contact:wa')):continue
        if obj.is_node():
            x,y=obj.location.lat,obj.location.lon
        else:
            points=[(n.lat,n.lon) for n in obj.nodes if n.location.valid()]
            if not points:continue
            x,y=[sum(v)/len(v) for v in zip(*points)]
        out.append([('node/' if obj.is_node() else 'way/')+str(obj.id),round(x*1e5),round(y*1e5),dict(t)])
    return out

if __name__=='__main__':
    import sys
    for url in Path('tools/osm-regions.txt').read_text().splitlines():
        p=Path(sys.argv[1])/url.split('/')[-1]
        dest=Path(sys.argv[2])/(p.stem+'.json')
        if dest.exists():continue
        rows=discover(p)
        dest.write_text(json.dumps(rows,ensure_ascii=False))
        print(dest,len(rows),flush=True)
