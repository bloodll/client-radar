import importlib.util
from pathlib import Path

s = importlib.util.spec_from_file_location('provider', Path(__file__).resolve().parents[1] / 'tools' / '2gis-import.py')
m = importlib.util.module_from_spec(s)
s.loader.exec_module(m)

def branch(*contacts, **overrides):
    return {'id':'70000001080000000','type':'branch','name':'Example Barber','address_name':'Example street, 10',
            'contact_groups':[{'contacts': list(contacts)}], **overrides}

bare_phone={'type':'phone','value':'+79991234567'}
wa={'type':'messenger','url':'https://wa.me/message/ABCDE12345EFGH'}
tg={'type':'telegram','value':'https://t.me/examplebarber'}
own={'type':'website','value':'barber-example.ru'}
catalog={'type':'website','value':'book.clients.site'}
assert m.read_branch(branch(bare_phone)) is None
a=m.read_branch(branch(bare_phone, wa, tg, catalog))
assert a['siteStatus']=='not-listed'
assert a['contacts']=={'tg':[tg['value']],'wa':[wa['url']],'vk':[]}
assert m.read_branch(branch(wa,own))['siteStatus']=='has-site'
assert m.read_branch(branch(wa,status='permanently_closed'))['siteStatus']=='closed'
assert m.read_branch({'id':'70000001080000000','type':'branch','name':'X','address_name':'Y'}) is None
assert m.parse_link('https://wa.me@other.example/fake') is None
print('PASS: 2GIS branch format, explicit contacts, closed businesses, own website')

from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
import json

suffix = '141265769336625_f91d4H3777058262347790J0e8g28765'
actual = branch({'type': 'telegram', 'value': '@publicbarber'},
                {'type': 'whatsapp', 'value': '8 (999) 111-22-33'},
                {'type': 'vkontakte', 'value': 'publicbarber'},
                bare_phone, full_address_name='Москва, Тестовая улица, 10')
actual['id'] = suffix
got = m.read_branch(actual)
assert got["sourceUrl"] == "https://2gis.ru/firm/141265769336625"
assert got["contacts"] == {"tg": ["https://t.me/publicbarber"], "wa": ["https://wa.me/79991112233"], "vk": ["https://vk.com/publicbarber"]}
assert m.read_branch({**actual, "flags": {"temporary_closed": "1"}})["siteStatus"] == "closed"
assert m.read_branch({**actual, "is_deleted": True})["siteStatus"] == "closed"
assert m.read_branch({**actual, "dates": {"deleted_at": "2026-01-02T12:00:00Z"}})["siteStatus"] == "closed"
assert m.read_branch(branch(wa, {"type": "website", "value": "см. вывеску"}))["siteStatus"] == "unverified-site"
assert m.read_branch(branch(wa, {"type": "website", "url": "https://link.2gis.ru/redir"}))["siteStatus"] == "unverified-site"

class Resp:
    def __init__(self, value):
        self.payload = value
    def __enter__(self):
        return self
    def __exit__(self, *exc): pass
    def read(self):
        return json.dumps(self.payload).encode()

args=SimpleNamespace(niche='Барбершоп', city_id='1234', region_id='5678', rubric_id='90', only_no_site_in_catalog=True, pages=1)
duplicate={**actual, "id": "141265769336625_other"}
with patch.object(m.urllib.request, 'urlopen', return_value=Resp({"meta":{"code":200},"result":{"total":2,"items":[actual,duplicate]}})) as request:
    rows, checked, pages=m.lookup(args, 'fake-test-key')
    assert (len(rows), checked, pages)==(1,1,1)
    params=parse_qs(urlsplit(request.call_args.args[0].full_url).query)
    assert params['type']==['branch'] and params['has_site']==['false'] and params['rubric_id']==['90']
    assert {'items.contact_groups','items.flags','items.is_deleted'} <= set(params['fields'][0].split(','))
with patch.object(m.urllib.request, 'urlopen', return_value=Resp({"meta":{"code":200},"result":{"total":1,"items":[{k:v for k,v in actual.items() if k != 'contact_groups'}]}})):
    try: m.lookup(args, 'fake-test-key')
    except RuntimeError as e: assert "contact_groups" in str(e)
    else: raise AssertionError("Missing permission must not yield a successful import")
print("PASS: schema ID suffix, contact types, deletion flags, request options and missing contact permission")
