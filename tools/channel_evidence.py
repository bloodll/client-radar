"""Read the public preview of explicitly listed business Telegram channels.
Only retain website/closure flags and the last public post date. No user login.
"""
from collections import Counter
import html
import re

DOMAIN = re.compile(r'(?<![@\w.-])(?:https?://)?((?:(?:[a-z0-9а-яё][a-z0-9а-яё-]{0,62})\.)+(?:ru|com|net|рф|su|org|io|site|biz|online|pro|store|club|cc|me|app|moscow|shop|travel|agency|design|studio|space|fitness|salon|beauty|team|today|expert|info|dev|top|market|fit|school|clinic|dog|pet|life|link|center|page|co|work|city|art|tech|fun|xyz|land|tv))\b',re.I)
PLATFORM = re.compile(r'(^|\.)(telegram\.org|t\.me|telegram\.me|telegram\.dog|telegra\.ph|vk\.ru|vk\.com|vk\.me|whatsapp\.com|wa\.me|ok\.ru|instagram\.com|facebook\.com|youtube\.com|youtu\.be|tiktok\.com|rutube\.ru|max\.ru|dzen\.ru|yandex\.ru|2gis\.ru|2gis\.com|yandex\.com|ya\.ru|google\.com|mail\.ru|gmail\.com|vk\.cc|ozon\.ru|wildberries\.ru|avito\.ru)$',re.I)


def domains(visible):
    return {host.lower().removeprefix('www.') for host in DOMAIN.findall(visible) if not PLATFORM.search(host)}


def content(fragment):
    # Inspect displayed text and explicit anchor destinations, never emoji and image assets.
    anchors=' '.join(re.findall(r'<a\b[^>]*\shref="(https?://[^"]+)"',fragment,re.I))
    return html.unescape(re.sub(r'<[^>]+>',' ',fragment)+' '+anchors)


def inspect_preview(url,page,status):
    slug=url.rsplit('/',1)[1]
    channel=status=='200' and 'tgme_channel_info' in page
    descriptions=re.findall(r'<meta property="og:description" content="([^"]*)"',page)
    text=html.unescape(descriptions[0]) if descriptions else ''
    hosts=domains(text)
    times=[]
    repeats=Counter()
    if channel:
        for msg in page.split('data-post="')[1:]:
            path=msg.split('"')[0]
            if not re.fullmatch(re.escape(slug)+r'/\d+',path,re.I):continue
            times+=re.findall(r'<time [^>]*datetime="([0-9-]{10})',msg)
            post=set()
            for body in re.findall(r'<div class="tgme_widget_message_text[^>]*>(.*?)</div>',msg,re.S):
                post.update(domains(content(body)))
            repeats.update(post)
    repeated={k for k,v in repeats.items() if v>=2}
    dead=bool(re.search('страница удалена|канал (?:закрыт|переехал)|мы закрылись|не работаем с|закрыты навсегда|закрылась навсегда|деятельность прекращена',text,re.I))
    blank=status=='200' and not text.strip() and not times and 'tgme_page_photo' not in page
    return {'tg':url,'status':status,'channel':channel,'site':bool(hosts|repeated),
            'repeat':bool(repeated),'closed':dead,'last':max(times,default=''),'blank':blank}
