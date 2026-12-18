"""Conservative, offline website checks for both catalog sources."""
from collections import defaultdict
from datetime import date
import math
import re
import unicodedata
from urllib.parse import urlsplit

from discover import EMAIL_FIELDS, PHONE_FIELDS

# A hosted mailbox is not evidence that a business owns the domain.
PUBLIC_MAIL = set('''mail.ru inbox.ru bk.ru list.ru internet.ru mail.ua mail.com
    icloud.com me.com hotmail.com outlook.com live.com msn.com ya.ru yandex.ru yandex.com
    yandex.by yandex.kz yandex.ua yandex.com.tr narod.ru rambler.ru gmail.com googlemail.com
    yahoo.com yahoo.ru proton.me protonmail.com ro.ru vk.com autorambler.ru
    lenta.ru myrambler.ru pm.me qip.ru pochta.ru hotmail.ru'''.split())
SOCIAL_DOMAINS = set('''t.me telegram.me telegram.dog wa.me api.whatsapp.com web.whatsapp.com
    whatsapp.com vk.com vk.ru m.vk.com m.vk.ru new.vk.com vkontakte.ru ok.ru
    odnoklassniki.ru facebook.com instagram.com youtube.com tiktok.com'''.split())
SITE_KEYS = {'website','url','contact:url','contact:website','operator:website','brand:website',
             'website:official','official_website','contact:website2','website2','contact:web','web',
             'website:ru','contact:website:ru','contact:site','website:en','contact:website:en'}
NO_VALUE = {'','no','нет','отсутствует'}
URL_IN_NAME = re.compile(r'(?:https?://|www\.|[\w-]+\.(?:ru|рф|su|com|net|org|biz|site|shop|online|pro|store|clinic|moscow|studio|club|salon|beauty|design|agency|travel|center|space|fit|school|market|life|team|community|company|info|dev|top|work|city|art|tech|fun|xyz|land|tv|app)(?:\b|_))',re.I)
GENERIC = re.compile(r'^(?:ооо|ип|оао|зао|ао|магазин|кафе|ресторан|салонкрасоты|парикмахерская|ветеринарнаяклиника|ветклиника|ветеринарныйкабинет|ветлечебница|аптека|продукты|мастерская|ремонт|студия|автосервис|клиника|стоматология|бар|пекарня|гостиница|отель|зоомагазин|кофейня|цветы|шиномонтаж|автомойка|торговыйцентр|фитнесклуб|ногтеваястудия|салон|ателье|сервисныйцентр|магазинодежды|автозапчасти|груминг|столовая|студиякрасоты|ветеринария|школа)$')
TITLE_PREFIX = re.compile(r'^(?:(?:ооо|ип|оао|зао|ао|ветеринарная клиника|ветеринарный центр|ветеринарный кабинет|ветклиника|салон красоты|студия красоты|кафе|ресторан|фитнес клуб|магазин|зоомагазин|отель|кофейня|парикмахерская|стоматология|клиника|автосервис|барбершоп|аптека)\s+)+')
BAD_NAME = re.compile(r'закрыл(?:ись|ась|ся)|закрыт[аоы]?\b|больше не раб[оа]та|переехал[аи]?($|\s)|ликвидирован|permanently closed|^closed\b|^не работает|сда[её]тся в аренду',re.I)
LEGACY_CHAINS = re.compile(r'^(?:kfc|кфс|mcdonalds|макдоналдс|макдональдс|старбакс|starbucks|икеа|ikea|ростикс|rostics|burgerking|бургеркинг|subway|вкусноиточка|додопицца|dodopizza|ашан|пятерочка|магнит|вкусвилл|связной|вианормосква|lime|леруамерлен|спортмастер|сбербанк|евросеть|zara|hm|adidas|reebok|nike|ozon|wildberries|спар|fixprice|лента|перекресток)$')
PROVIDERS = {'meta','Foursquare','AllThePlaces','Microsoft','Uberall','PinMeTo'}


def date_value(value, maximum):
    try:
        v=date.fromisoformat(str(value)[:10])
    except ValueError:
        return ''
    return v.isoformat() if date(1980,1,1)<=v<=maximum else ''


def key_name(s):
    text=unicodedata.normalize('NFKD',s.casefold().replace('ё','е')).replace('и\u0306','й')
    name=re.sub(r'[^а-яa-z0-9]+',' ',''.join(c for c in text if not unicodedata.combining(c))).strip()
    return TITLE_PREFIX.sub('',name).replace(' ','')


def site_risk(t):
    """Treat landing pages, booking pages and malformed website fields as uncertain."""
    name=t.get('name:ru') or t.get('name') or ''
    if BAD_NAME.search(name) or t.get('access')=='private' or t.get('end_date'):
        return 'closed'
    if URL_IN_NAME.search(name):
        return 'domain'
    for k,v in t.items():
        if not v:continue
        if k not in SITE_KEYS and not re.fullmatch(r'(?:contact:)?website[:_]?\d+',k):continue
        for url in re.split(r'[;,\n]',v):
            raw=url.strip().lower()
            if raw in NO_VALUE:continue
            try:
                u=urlsplit(raw if '://' in raw else 'https://'+raw)
                host=(u.hostname or '').removeprefix('www.')
            except ValueError:
                return 'website'
            if (host not in SOCIAL_DOMAINS or u.username or u.password or u.scheme not in ('http','https')
                or not u.path.strip('/') or host in {'vk.com','vk.ru'} and u.path.startswith('/away')):
                return 'website'
    for field in EMAIL_FIELDS:
        for value in re.split(r'[;,\n]',t.get(field,'')):
            if '@' in value and value.rsplit('@',1)[-1].strip().lower() not in PUBLIC_MAIL:
                return 'domain'
    return ''


def extra(tags):
    result=set()
    for field in PHONE_FIELDS + EMAIL_FIELDS:
        for value in re.split(r'[;,\n]|\s*/\s*(?=\+7)',tags.get(field,'')):
            value=value.strip()
            if field in EMAIL_FIELDS:
                value=value.removeprefix('mailto:').lower()
                if re.fullmatch(r'[a-z0-9._+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}',value) and '..' not in value and not value.endswith(('@example.com','@example.ru')):
                    result.add('mailto:'+value)
            else:
                number=re.sub(r'[\s().-]','',value.removeprefix('tel:'))
                if re.fullmatch(r'(?:\+?7|8)[3489][0-9]{9}',number) and len(set(number[-7:]))>1:
                    result.add('tel:+7'+number[-10:])
    return sorted(result)


def identifiers(t):
    # Also compare messenger URLs from a listing with a site. Do not invent contacts.
    links=set(extra(t))
    for k,v in t.items():
        if k in SITE_KEYS or k in ('social_media','contact:social','contact:social_media','website:vk','website:telegram') or any(s in k for s in ('whatsapp','telegram','vk')) or k in ('contact:wa','contact:tg','tg'):
            for raw in re.split(r'[;,\n]',v):
                raw=raw.strip().lower()
                match=re.fullmatch(r'(?:https?://)?(?:(?:www|m|new)\.)?(t\.me|telegram\.me|vk\.ru|vk\.com|vkontakte\.ru|wa\.me)/(?:s/)?([a-z0-9_.+-]+)(?:/|\?.*)?',raw)
                if match:
                    h,n=match.groups()
                    domain='t.me' if h in ('t.me','telegram.me') else 'wa.me' if h=='wa.me' else 'vk.com'
                    links.add('https://'+domain+'/'+n)
                elif re.fullmatch('@?[a-z][a-z0-9_.-]{3,63}',raw):
                    if 'vk' in k:links.add('https://vk.com/'+raw.lstrip('@'))
                    elif 'telegram' in k or k in ('tg','contact:tg'):links.add('https://t.me/'+raw.lstrip('@'))
                elif 'whatsapp' in k or k=='contact:wa':
                    links.update('https://wa.me/'+u[5:] for u in extra({'phone':raw}))
    return links


class Evidence:
    """Compare exact links and names at close coordinates, independently of niche."""
    def __init__(self):
        self.links=set()
        self.by_name=defaultdict(list)
        self.brands=set()

    def add(self,name,x,y,links,brand=''):
        self.links.update(links)
        key=key_name(name)
        if key:self.by_name[key].append((x,y))
        if brand and len(key_name(brand))>3:self.brands.add(key_name(brand))

    def hits(self,name,x,y,links,brand='',strict=True):
        if not self.links.isdisjoint(links):return 'sameLink'
        key=key_name(name)
        if strict and LEGACY_CHAINS.fullmatch(key):return 'brand'
        if brand and key_name(brand) in self.brands:return 'brand'
        if len(key)>4 and key in self.brands:return 'brand'
        if not key:return ''
        # A generic label such as "Ветклиника" only counts within the same building.
        locations=self.by_name.get(key,())
        generic=GENERIC.fullmatch(key) or len(key)<4
        if strict and not generic and len(key)>=5 and len(locations)>=4:return 'brand'
        radius=38 if generic else (220 if len(key)<7 else 550)
        if strict and not generic:radius=3500 if len(key)<7 else 25000
        scale=math.cos(math.radians(x/1e5))
        for a,b in locations:
            if abs(a-x)<=radius and (a-x)**2+((b-y)*scale)**2<=radius**2:
                return 'samePlace'
        return ''
