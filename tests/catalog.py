"""Browser regression test: python tests/catalog.py [URL]. Uses an isolated profile."""
import sys, shutil, os
from playwright.sync_api import sync_playwright

url = sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8021/'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=None if os.environ.get('CI') else shutil.which('chromium'))
    for width in (390,1440):
        page = browser.new_page(viewport={'width':width,'height':860})
        errors = []
        page.route('https://tile.openstreetmap.org/**',lambda route:route.fulfill(status=200,content_type='image/png',body=b''))
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(url,wait_until='domcontentloaded')
        page.evaluate('startupReady')
        assert page.evaluate('directory.stats.contacts>4025')
        page.evaluate("""() => {
            document.querySelector('[data-t=s]').click();
            $('#scanNiche').value=directions[0];
            $('#scanCity').value='Масква';
            updateChoices();
        }""")
        assert 'Москва' in page.locator('#radarSuggestions').inner_text()
        page.locator('#allRussia').click(timeout=5000)
        page.wait_for_function('scanCurrent?.national')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        before=page.evaluate('scanVisible().map(r=>r.id).sort()')
        for priority in ['tg','wa','vk','none','social']:
            page.select_option('#scanPriority',priority)
            assert page.evaluate('scanVisible().map(r=>r.id).sort()')==before
            if priority in ['tg','wa','vk']:
                assert page.evaluate('k=>!!scanVisible()[0].contacts[k]?.length',priority)
                assert page.locator('.scan-row .scan-social').first.evaluate('(a,k)=>a.classList.contains(k)',priority)
        page.select_option('#scanChannel','online')
        assert page.evaluate("scanVisible().every(r=>Object.values(r.contacts).flat().some(u=>!u.startsWith('tel:')))")
        assert not page.locator('#scanResults a[href^="tel:"]').count()
        page.select_option('#scanPriority','vk')
        for channel in ['social','email','phone']:
            page.select_option('#scanChannel',channel)
            assert page.evaluate("""channel=>{
                const rows=scanVisible();
                return rows.length>0&&rows.every(r=>r.city&&(channel==='social'?
                    [r.contacts.vk,r.contacts.tg,r.contacts.wa].some(x=>x.length):
                    r.contacts[channel]?.length));
            }""",channel)
            if channel!='social':
                assert page.locator('#scanResults a[href^="'+('tel:' if channel=='phone' else 'mailto:')+'"]').count()
        city=page.evaluate('scanVisible()[0].city')
        with page.expect_download() as download:
            page.evaluate("$('#scanExport').click()")
        csv=download.value.path().read_text()
        assert 'Телефон' in csv and 'tel:+7' in csv and city in csv
        page.evaluate("document.querySelector('[data-scanadd]').click()")
        page.evaluate('Radar.store.flush()')
        page.reload(wait_until='domcontentloaded')
        page.evaluate('startupReady')
        assert page.input_value("#scanPriority")=="vk"
        assert page.evaluate("city=>leads.some(l=>l.source.includes(city)&&l.contact.includes('tel:+7'))&&scanCurrent.national",city)
        if width==1440:
            counts=page.evaluate('directions.map(n=>nationalResult(n).total)')
            assert len(counts)>=34 and min(counts)>0
            assert page.evaluate("directions.includes('Ветклиники') && directions.every(n=>OF[n.toLowerCase()] && OF[n.toLowerCase()]!=='undefined')")
            print('National results by niche',counts)
        page.evaluate("document.querySelector('[data-t=s]').click()")
        page.locator('[data-all-channel=tg]').click()
        page.wait_for_function("scanCurrent.channel==='tg'")
        assert page.evaluate("scanVisible().length>0 && scanVisible().every(r=>r.contacts.tg.length&&r.city&&r.niche)")
        page.check('#scanRecent')
        assert page.evaluate('scanVisible().length && scanVisible().every(addedRecently)')
        page.locator('#mapToggle').click()
        assert page.evaluate('scanLayer.getLayers().length===scanVisible().length')
        page.evaluate('void scanLayer.getLayers()[0].openPopup()')
        page.locator('.leaflet-popup-content button').click()
        page.locator('#mapToggle').click()
        page.locator('[data-scanverify]').first.click()
        page.locator('#scanReviewDialog [value=no-site]').click()
        page.wait_for_function("scanReviews[document.getElementById('scanReviewDialog').dataset.id]==='no-site'")
        page.select_option('#siteState','verified')
        assert page.evaluate("scanVisible().length===1 && scanReview(scanVisible()[0])==='no-site'")
        page.uncheck('#scanRecent')
        page.select_option('#siteState','any')
        for channel in ['wa','vk']:
            page.locator('[data-all-channel='+channel+']').click()
            page.wait_for_function("scanCurrent.channel==='"+channel+"'")
            assert page.evaluate('scanVisible().length>0&&scanVisible().every(r=>r.contacts[scanCurrent.channel].length)')
        assert not errors,errors
        print('Passed',width)
        page.close()
    browser.close()
