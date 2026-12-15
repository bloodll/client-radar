"""Browser regression test: python tests/catalog.py [URL]. Uses an isolated profile."""
import sys, shutil, os
from playwright.sync_api import sync_playwright

url = sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8021/'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=None if os.environ.get('CI') else shutil.which('chromium'))
    for width in (390,1440):
        page = browser.new_page(viewport={'width':width,'height':860})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(url,wait_until='domcontentloaded')
        page.evaluate('catalogReady')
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
        page.reload(wait_until='domcontentloaded')
        page.evaluate('catalogReady')
        assert page.evaluate("city=>leads.some(l=>l.source.includes(city)&&l.contact.includes('tel:+7'))&&scanCurrent.national",city)
        if width==1440:
            counts=page.evaluate('directions.map(n=>nationalResult(n).total)')
            assert len(counts)==10 and min(counts)>0
            print('National results by niche',counts)
        assert not errors,errors
        print('Passed',width)
        page.close()
    browser.close()
