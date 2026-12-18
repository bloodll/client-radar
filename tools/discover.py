"""Extract geocoded OSM businesses and populated places."""
import osmium as osm
import json
import re
from pathlib import Path

FIELDS = 'amenity shop craft office leisure tourism healthcare sport club'.split()
PHONE_FIELDS = ('phone','contact:phone','mobile','contact:mobile','phone:mobile',
                'phone:RU','phone_1','phone2','phone3','phone:2','contact:phone2')
EMAIL_FIELDS = ('email','contact:email','contact:mail','email_1','contact:email_2')
LINK_FIELDS = ('website','url','telegram','whatsapp','vk','vkontakte','social_media',
               'contact:website','contact:vk','contact:vkontakte','contact:telegram',
               'contact:whatsapp','contact:social','contact:social_media','contact:telegram:username',
               'contact:telegram_username','contact:vk.com','contact:whatsapp:phone','contact:tg',
               'contact:url','contact:vk_id','tg','website:vk','website:telegram','contact:wa',
               'telegram:username','whatsapp:phone','website:official','official_website')
CONTACT_FIELDS = PHONE_FIELDS + EMAIL_FIELDS + LINK_FIELDS


VETS = 'Ветклиники'
PETS = 'Зоомагазины, груминг и ветаптеки'
OLD_PETS = 'Зоомагазины, груминг и ветеринария'


def vet_name_ok(name):
    # An explicit veterinary service can coexist with an in-house pharmacy.
    if re.search('управлени[ея] ветеринарии|транспортная компания|ветанализ|груминг|groom|pet spa|для животных корм|приют|ветеринарн.{0,4} лаборатори|лаборатори.{0,4} ветеринар|ветлаборатори',name,re.I):
        return False
    return not re.search('аптек|ветапт|ветфарм|зоофарм|зоомагазин',name,re.I) or bool(
        re.search('клиник|лечебниц|веткабинет|ветеринарн.{0,4} кабинет|ветцентр|ветеринарн.{0,4} центр',name,re.I))


def names_vet_service(name):
    return bool(re.search(r'(?<![а-яё])(?:зоо)?вет(?:еринарн[а-яё]{0,3})?[\s-]*(?:клиник|лечебниц|кабинет|госпитал|центр)|клиника ветеринарной медицины',name,re.I)) and vet_name_ok(name)


def veterinary(tags):
    """A vet service is explicitly mapped. Pet stores and pharmacies alone don't qualify."""
    return any('veterinary' in {v.strip() for v in tags.get(k, '').split(';')}
               for k in ('amenity', 'healthcare')) and vet_name_ok(tags.get('name:ru') or tags.get('name',''))


def tagged(obj):
    tagged_fields=dict(obj.tags)
    tagged_fields['_radar_edited']=obj.timestamp.date().isoformat()
    tagged_fields['_radar_version']=str(obj.version)
    return tagged_fields


def discover(path):
    out=[]
    fp=osm.FileProcessor(str(path),osm.osm.NODE|osm.osm.WAY).with_locations('flex_mem').with_filter(osm.filter.KeyFilter(*FIELDS,'place'))
    for obj in fp:
        t=obj.tags
        name=t.get('name:ru') or t.get('name')
        if not name:continue
        place=t.get('place') in ('town','city','village','hamlet','isolated_dwelling')
        if not place and not veterinary(t) and not any(k in t for k in CONTACT_FIELDS):continue
        if obj.is_node():
            x,y=obj.location.lat,obj.location.lon
        else:
            points=[(n.lat,n.lon) for n in obj.nodes if n.location.valid()]
            if not points:continue
            x,y=[sum(v)/len(v) for v in zip(*points)]
        out.append([('node/' if obj.is_node() else 'way/')+str(obj.id),round(x*1e5),round(y*1e5),tagged(obj)])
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
