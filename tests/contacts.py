from refresh import extra
assert extra({'phone':'8 (495) 123-45-67; +7 495 1234567','contact:mobile':'+79991234567'}) == ['tel:+74951234567','tel:+79991234567']
assert extra({'contact:email':'Sales@Cafe.TEST;invalid','phone':'123-45-67'}) == ['mailto:sales@cafe.test']
assert not extra({'phone':'+7 999 000 00 00','email':'abc@test.ru?cc=user@test.ru','whatsapp':'+79991234567'})
print('PASS: regional numbers, invalid contacts, duplicates and mail')

from expand import Geography, add_region
geo=Geography()
geo.put(5575000,3760000,'Москва',1000)
db={'cities':{'Москва':['2026-01-01',{}]},'added':{}}
focus={'rules':{'Кафе':['amenity=cafe']}}
ids=set()
sources={}
raw=[['node/'+str(i),5575000,3760000,{'name':'Тест','amenity':'cafe',**t}] for i,t in enumerate([
    {'contact:tg':'@CafeTest'},
    {'contact:telegram':'@CafeTest','website':'https://example.org'},
    {'contact:whatsapp':'+7 999 1234567','status':'closed'},
    {'phone':'123'},
    {'phone':'+79991234567','access':'private'}])]
assert add_region(db,raw,focus,sources,ids,'2026-01-01',extra,geo)==1
assert ids=={'node/0'}
assert add_region(db,raw,focus,sources,ids,'2026-01-02',extra,geo)==0
assert db['cities']['Москва'][1]['Кафе'][5][0][5]&8
from expand import remember_ambiguous
homonyms={'cities':{'Горный, Саратовская область':['2026-01-01',{}],
                    'Горный, Забайкальский край':['2026-01-01',{}]},'added':{}}
remember_ambiguous(homonyms)
homonyms['cities'].clear()
remember_ambiguous(homonyms)
unresolved=[['node/9',5400000,8420000,{'name':'Тест','amenity':'cafe','addr:city':'Горный','phone':'+79001234567'}]]
assert add_region(homonyms,unresolved,focus,{},set(),'2026-12-17',extra,Geography())==0
print('PASS: discovery, approximate location, exclusions, repeat import')

from datetime import date
from quality import Evidence, site_risk, identifiers, date_value
from discover import VETS, PETS, OLD_PETS, veterinary
from expand import business_sector, split_vets
from curate import fresh, telegram_state
from overture import sector
from channel_evidence import inspect_preview
from refresh import pack_places, unpack_places

assert extra({'phone:mobile':'tel:+7 900 123-45-67', 'phone2':'+7 900 1234567','contact:mail':'foo@EXAMPLE.TEST'})==['mailto:foo@example.test','tel:+79001234567']
assert site_risk({'website':'vk.com/demo-cafe;example.org'})=='website'
assert site_risk({'contact:website':'https://example.org','contact:vk':'cafe'})=='website'
assert site_risk({'name':'Сервис.рф'})=='domain'
assert site_risk({'contact:email':'admin@private.example'})=='domain'
assert site_risk({'website':'https://t.me.evil.org/foo'})=='website'
assert site_risk({'operator:website':'https://example.org'})=='website'
assert site_risk({'website':'https://salon.clients.site/'})=='website'
assert not site_risk({'website':'https://vk.com/demo_shop','email':'demo@mail.ru'})
assert not site_risk({'website':'no','contact:telegram':'shopdemo'})
assert site_risk({'website':'unknown'})=='website'
assert site_risk({'name':'Кафе (закрыто)'})=='closed'
assert identifiers({'website':'https://m.vk.com/MyClub'})=={'https://vk.com/myclub'}
e=Evidence()
e.add('Ветеринарный центр «Добролап»',5575000,3760000,['tel:+74951234567'])
assert e.hits('Другой филиал',6120000,8700000,['tel:+74951234567'])=='sameLink'
assert e.hits('Добролап',5575002,3760001,[])=='samePlace'
assert not e.hits('Совсем другая компания',5575002,3760001,[])
assert e.hits('KFC',5575002,3760001,[])=='brand'
assert veterinary({'healthcare':'veterinary','shop':'pet','name':'Лапки'})
assert not veterinary({'shop':'pet','name':'Зоо'})
assert not veterinary({'amenity':'veterinary_pharmacy'})
assert not veterinary({'amenity':'veterinary','name':'Ветеринарная аптека'})
assert not veterinary({'amenity':'veterinary','name':'Pet SPA'})
lookup={'amenity=veterinary':VETS,'shop=pet':PETS,'amenity=veterinary_pharmacy':PETS}
assert business_sector({'amenity':'veterinary;animal_boarding','shop':'pet'},lookup)==VETS
assert sector('veterinarian','animal_or_pet_service','Транспортная компания') is None
test_db={'cities':{'Уфа':['2026-01-01',{OLD_PETS:[2,0,0,0,0,[['node/2'],['node/1']]]}]}}
sources={'node/1':('',{'amenity':'veterinary'}),'node/2':('',{'shop':'pet'})}
split_vets(test_db,sources)
split_vets(test_db,sources)
kinds=test_db['cities']['Уфа'][1]
assert kinds[VETS][5]==[['node/1']] and kinds[PETS][5]==[['node/2']] and OLD_PETS not in kinds
now=date(2026,12,17)
assert fresh('2025-12-17',now) and not fresh('2025-12-16',now)
assert not fresh('2026-12-18',now) and not fresh('',now)
assert not date_value('2026-02-29',now) and not date_value('2027-01-01',now)
assert date_value('2026-12-17T04:00:00Z',now)=='2026-12-17'
url='https://t.me/my_example'
post='<div data-post="my_example/1"><div class="tgme_widget_message_text"><img src="https://telegram.org/emoji/1">HELLO</div><time datetime="2026-12-12T00:00:00Z"></time></div>'
page='<div class="tgme_channel_info"></div>'+post+post.replace('/1','/2')
q=inspect_preview(url,page,'200')
assert not q['site'] and q['last']=='2026-12-12'
assert inspect_preview(url,page.replace('HELLO','<a href="https://vet-example.ru/">Запись</a>'),'200')['site']
assert inspect_preview(url,'<meta property="og:description" content="www.example.ru">','200')['site']
db={'providers':{'ov/1':'meta','ov/2':'Foursquare'},'newDates':{'ov/1':'2026-12-16','ov/2':'2026-12-16'},
    'edited':{'ov/1':'2026-11-05','ov/2':'2026-09-10'},'placesSource':{'release':'2026-12-16'},'added':{'ov/1':'2026-12-16','ov/2':'2026-11-14'}}
import copy
before=copy.deepcopy(db)
pack_places(db)
unpack_places(db)
assert before==db
print('PASS: vet services, pharmacies, contact evidence, conflicting website, dated records and Telegram previews')

from changes import validate
older={str(i):['tel:+7900000%04d'%i] for i in range(100)}
newer=dict(list(older.items())[:94])
stats={'stats':{'uniqueLinks':94,'contacts':94},'hidden':[],'contactAdded':{}}
try:
    validate(stats,older,newer)
except ValueError as exc:
    assert str(exc)=='Unusual contact loss'
else:
    raise AssertionError('A regular update must stop on >5% card loss')
validate(stats,older,newer,rebase=True)
