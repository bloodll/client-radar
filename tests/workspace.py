"""Offline workspace regression. Run against a local copy with a throwaway browser profile."""
import os, shutil, sys
from playwright.sync_api import sync_playwright

url=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8021/'
errors=[]
def check(browser,width):
    p=browser.new_page(viewport={'width':width,'height':845},reduced_motion='reduce')
    p.on('pageerror',lambda ex:errors.append(str(ex)))
    p.on('console',lambda msg:errors.append(msg.text[:240]) if msg.type=='error' else None)
    p.set_default_timeout(10000)
    p.goto(url,wait_until='domcontentloaded')
    ev=p.evaluate
    ev('startupReady')
    ev("goTab('s')")
    def capture(name):
        if os.environ.get('SHOTS'):
            p.screenshot(path=os.environ['SHOTS']+'/'+str(width)+name+'.png')
        assert ev('document.documentElement.scrollWidth<=innerWidth'),(name,width)
    capture('search')
    p.click('#ownerDirectory')
    p.wait_for_function('scanCurrent?.ownerView===true')
    expected=ev('Radar.people.publishedIds')
    ids=ev("scanVisible().map(x=>x.id)")
    assert set(ids)<=set(expected)
    # A role cannot restore a business excluded from the current catalog.
    assert ev("scanVisible().every(r=>!r.snapshot||Object.hasOwn(directory.edited,r.id))")
    if not ev('!!directory.edited["node/6551067086"]'):
        assert 'node/6551067086' not in ids,ids
    if ids:
        p.locator('#scanResults').scroll_into_view_if_needed()
        capture('owners')
        assert ev("scanVisible().every(r=>Object.values(r.contacts).flat().every(u=>Radar.people.proofs(r).some(x=>x.url===u)))")
    p.click('#clearFilters')
    ev("scanSetFields(directions[0],'Москва')")
    p.click('#chooseCities')
    p.fill('#cityQuery','Казань')
    p.click('[data-star="Казань"]')
    p.check('[data-choose="Казань"]')
    capture('city')
    p.click('#cityApply')
    assert set(ev("scanVisible().map(x=>x.city)"))=={'Казань','Москва'}
    p.check('#freshContacts')
    assert ev("scanVisible().length && scanVisible().every(r=>Object.values(r.contacts).flat().every(u=>directory.contactAdded[u]))")
    p.uncheck('#freshContacts')
    p.select_option('#scanChannel','social')
    assert ev("scanVisible().length && scanVisible().every(r=>Object.values(r.contacts).flat().every(u=>u.startsWith('https://')))")
    p.locator('#searchBulk').scroll_into_view_if_needed()
    capture('results')
    p.locator('[data-select-row]').nth(0).check()
    p.locator('[data-select-row]').nth(1).check()
    p.click('#saveFolder')
    p.fill('#folderForm input','Демонстрационная подборка')
    p.click('#folderForm .b')
    p.wait_for_function('Radar.search.folders.size===1')
    p.click('#pickCRM')
    p.click('[data-confirm]')
    p.wait_for_function('leads.length===2')
    assert ev("leads.every(l=>l.city&&l.catalogIds.length&&l.sources.length&&!l.contact.includes('tel:'))")
    p.reload(wait_until='domcontentloaded');ev('startupReady');ev("goTab('s')")
    assert ev('leads.length===2 && scanCurrent.cities.length===2 && Radar.search.folders.size===1')
    p.click('#showFolders');p.click('[data-folder]')
    p.wait_for_function('!!scanCurrent.folder')
    assert ev('scanVisible().length===2 && scanVisible().every(r=>scanSaved(r))')
    p.check('#hideViewed');assert ev('!scanVisible().length')
    p.uncheck('#hideViewed')
    # Deliberately use fictional business material. Never rely on a remote profile in this test.
    ev("""() => {
      Radar.search.clearFilters();
      const test={id:'external:test',name:'Демо «Мята»',addr:'Тестовая 7',city:'Москва',external:true,
        niche:directions[0],sourceUrl:'https://example.org/account',contacts:{tg:['https://t.me/example_owner'],wa:['https://wa.me/79991234567'],vk:['https://vk.com/club123456'],phone:['tel:+79991234567']}};
      scanSetCurrent({city:test.city,niche:test.niche,rows:[test],at:Date.now()})
    }""")
    p.locator('[data-proof]').first.click()
    p.fill('#proofForm [name=source]','https://example.org/source')
    p.fill('#proofForm [name=basis]','Вымышленная запись для проверки приложения.')
    p.check('#proofForm [name=confirmed]')
    p.click('#proofForm .b')
    p.wait_for_function('Radar.people.reviews.size===1')
    p.check('#ownersOnly')
    assert ev("scanVisible().length===1 && Object.values(scanVisible()[0].contacts).flat().join()==='https://t.me/example_owner'")
    with p.expect_download() as job:p.click('#scanExport')
    exported=job.value.path().read_text()
    assert 'example_owner' in exported and 'example.org/source' in exported and '7999' not in exported and 'club123456' not in exported
    p.click('[data-scanadd]')
    p.wait_for_function('leads.length===3')
    assert ev("leads[0].contact==='https://t.me/example_owner' && leads[0].proofs.length===1")
    assert ev("""()=>{const r=scanCurrent.rows[0];const item=Radar.people.reviews.get(r.id);
     return !Radar.people.restrict({...r,name:'Чужая'})&&!Radar.people.restrict({...r,contacts:{tg:['https://t.me/different']}})&&
       !Radar.people.isFresh(item,Date.now()+91*86400000)&&!Radar.people.direct('https://vk.com/club123456')&&!Radar.people.direct('https://t.me/testbot');
    }""")
    p.locator('[data-proof]').first.click()
    p.click('[data-reject]')
    p.wait_for_function('!scanVisible().length')
    assert not errors,errors
    print('PASS workspace',width,flush=True)
    p.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=None if os.environ.get('CI') else shutil.which('chromium'))
        for width in [1360,390]:check(browser,width)
        browser.close()
