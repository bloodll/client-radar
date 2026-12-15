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
print('PASS: discovery, approximate location, exclusions, repeat import')
