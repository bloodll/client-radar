"""Veterinary deep link, strict age rules, source provenance and CRM transfer."""
import csv
import os
import shutil
import sys
from playwright.sync_api import sync_playwright

base=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8021/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=None if os.environ.get('CI') else shutil.which('chromium'))
    for width in (390,1440):
        page=browser.new_page(viewport={'width':width,'height':865},reduced_motion='reduce')
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.set_default_timeout(12000)
        page.goto(base+'#vet',wait_until='domcontentloaded')
        ev=page.evaluate
        ev('startupReady')
        page.wait_for_function('scanCurrent?.niche==="Ветклиники" && scanCurrent.national')
        assert ev("location.hash==='#vet'&&Radar.nav.current==='s'&&$('#scanCity').value==='Вся Россия'")
        assert ev("document.documentElement.scrollWidth<=innerWidth")
        assert page.input_value('#recency')=='180'
        assert ev("""()=>scanVisible().every(r=>{
          const time=d=>(Math.floor(Date.now()/86400000)-Date.parse(d)/86400000);
          return r.kind==='Ветклиники'&&hasContacts(r)&&time(directory.edited[r.id])<=180&&
              (!r.id.startsWith('ov/')||time(directory.changesSeen[r.id]?.[0])<=180||
               (directory.signals[r.id]||[]).some(d=>time(d)<=180));
        })""")
        normal=ev('scanVisible().length')
        assert normal>0
        assert ev("Radar.search.catalogWindow().strict.vet")==normal
        assert str(normal) in page.locator('#findVets').get_attribute('aria-label')
        assert ev("scanVisible().every(r=>!/груминг|pet spa|транспортная компания|управление ветеринарии/i.test(r.name))")
        assert ev("scanVisible().every(r=>!r.id.startsWith('ov/')||scanRowURL(r).includes('explore.overturemaps.org/?mode=inspect&feature=places.place.'+r.id.slice(3)))")
        assert ev("scanVisible().every(r=>r.id.startsWith('ov/')||scanRowURL(r)==='https://www.openstreetmap.org/'+r.id)")
        for mode in ('30','90','signal','appeared','opened','365'):
            page.select_option('#recency',mode)
            if mode in ('30','90','signal','appeared'):assert ev('scanVisible().length')<=normal
            if mode=='signal':assert ev('scanVisible().every(r=>directory.signals[r.id]?.some(Boolean))')
            if mode=='appeared':assert ev("scanVisible().every(r=>directory.changesSeen[r.id][1]==='new')")
            if mode=='opened':assert ev("scanVisible().every(r=>directory.opened[r.id])")
        full=ev('scanVisible().length')
        assert full>=normal
        assert ev("Radar.search.catalogWindow().vet.contacts")==full
        assert str(full) in page.locator('#findVets').get_attribute('title')
        page.select_option('#scanChannel','online')
        want=ev('scanVisible().length')
        assert want>0
        assert ev("scanVisible().every(r=>Object.values(r.contacts).flat().every(v=>!v.startsWith('tel:')))")
        with page.expect_download() as job:page.click('#scanExport')
        with job.value.path().open('r',encoding='utf-8-sig',newline='') as f:
            data=list(csv.DictReader(f,delimiter=';'))
        assert len(data)==want
        assert all(r['Ниша']=='Ветклиники' and r['Дата записи'] and 'tel:' not in r['Телефон'] for r in data)
        assert any('overturemaps.org' in r['Источник'] and r['Поставщик данных'] for r in data)
        page.click('#findVets')
        assert page.input_value('#scanChannel')=='all' and page.input_value('#recency')=='180'
        assert ev("scanVisible().length")==normal
        first=ev('scanVisible()[0].id')
        page.locator('[data-scanverify]').first.click()
        page.click('#scanReviewDialog [value=closed]')
        page.wait_for_function("id=>scanReviews[id]==='closed'",arg=first)
        assert ev("id=>!scanVisible().some(r=>r.id===id)",first)
        page.reload(wait_until='domcontentloaded')
        ev('startupReady')
        page.wait_for_function("scanCurrent?.niche==='Ветклиники'")
        assert ev('scanVisible().length')==normal-1
        page.click('#hiddenLocal')
        page.locator('#hiddenList button').first.click()
        assert ev('scanVisible().length')==normal
        assert ev("id=>!scanReviews[id]",first)
        page.select_option('#recency','365')
        sel=ev("scanVisible().find(r=>r.id.startsWith('ov/')).id")
        ev("id=>{const r=scanVisible().find(x=>x.id===id);$('#scanFilter').value=r.name;scanRender()}",sel)
        page.locator('[data-scanadd="'+sel+'"]').first.click()
        page.wait_for_function("leads.length===1")
        assert ev("""id=>leads[0].catalogIds.includes(id)&&leads[0].niche==='Ветклиники'&&
                     leads[0].source.startsWith('Overture')&&leads[0].sources[0].includes(id.slice(3))""",sel)
        ev("Radar.store.flush()")
        page.reload(wait_until='domcontentloaded')
        ev('startupReady')
        page.wait_for_function("scanCurrent?.niche==='Ветклиники'")
        assert ev("leads.length===1 && location.hash==='#vet'")
        assert not errors,errors
        print('PASS vet',width,'strict',normal,'annual',full,'without phones',want,flush=True)
        page.close()
    browser.close()
