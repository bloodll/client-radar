"""Public SPA with real service worker, offline reload and local-only audit."""
import os,shutil,sys
from playwright.sync_api import sync_playwright
base=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8021/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=None if os.environ.get('CI') else shutil.which('chromium'))
    ctx=browser.new_context(viewport={'width':390,'height':865},reduced_motion='reduce')
    p=ctx.new_page()
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.on('console',lambda e: errors.append(e.text[:140]) if e.type=='error' else None)
    ev=p.evaluate
    p.goto(base+'#owners',wait_until='domcontentloaded')
    ev("startupReady")
    p.wait_for_function("scanCurrent?.ownerView===true")
    assert ev("$('#ownersOnly').checked && Radar.nav.current==='s'")
    p.wait_for_function("!!navigator.serviceWorker.controller",timeout=45000)
    assert ev("radarCacheStatus.includes('без интернета')"),ev("radarCacheStatus")
    print('PASS service worker and owners deep link',flush=True)
    ctx.set_offline(True)
    p.reload(wait_until='domcontentloaded')
    ev("startupReady")
    p.wait_for_function("scanCurrent?.ownerView===true")
    assert ev('!!directory&&directions.length>=30')
    ev("goTab('t')")
    data="""<html><title>Студия Демо</title>
      <meta name="viewport" content="width=device-width">
      <script>window.injected=true; const v='https://t.me/ignored_handle'</script>
      <img onerror="window.injected=true" src="https://example.test/hidden">
      <a href="https://api.whatsapp.com/send?phone=%2B79991112233">WA</a>
      <a href="https://vk.com/Demo_Studio">ВК</a>
      <a href="https://t.me/Demo_Studio">TG</a>
      <a href="tel:+74951112233">Телефон</a><p>demo@example.org</p>
      <p>https://evilt.me/should_skip https://vk.com/share.php https://t.me/share/url</p>
      </html>"""
    p.locator('#chkText').evaluate("e=>e.closest('details').open=true")
    p.fill('#chkText',data);p.click('#chkParse')
    values=ev("chk.res.contacts")
    assert values['wa']==['https://wa.me/79991112233'] and values['vk']==['https://vk.com/demo_studio'],values
    assert values['tg']==['https://t.me/demo_studio'] and values['phones']==['+7 495 111-22-33'],values
    assert values['emails']==['demo@example.org'] and not ev('window.injected')
    assert not ev("extractContacts('+7 999 111-22-33').wa.length")
    assert not ev("extractContacts('https://vk.com.evil.example/user evilt.me/other').tg.length")
    assert ev("['127.0.0.1','http://[::1]','https://user:pass@example.org','file:///etc/x','http://a.local'].every(u=>!Radar.audit.publicURL(u))")
    assert ev("Radar.audit.publicURL('example.org/page?secret=test#id')==='https://example.org/page'")
    assert not ev("$('#chkProxy').checked") and not p.locator('#chkResult [data-p]:checked').count()
    p.click('[data-chk=mk]');ev('Radar.store.flush()')
    assert ev("leads.length===1 && Radar.search.leadKeys(leads[0]).length===5"),ev('leads[0].contact')
    assert ev("Radar.audit.compare(chk.res.contacts)[0].count===5")
    ev("Radar.coach.open(leads[0].id)")
    p.wait_for_function("$('#prBody').value.length>0")
    result=ev("async()=>{const doc=await Radar.proposal.build(Radar.coach.documentData());return doc.output('arraybuffer').byteLength;}")
    assert result>10000,result
    p.reload(wait_until='domcontentloaded');ev('startupReady')
    assert ev("leads.length===1")
    assert ev("""async()=>{const keys=(await caches.keys()).filter(k=>k.startsWith('client-radar-static:'));
      const files=await (await caches.open(keys[0])).keys();
      return files.length>25&&!files.some(r=>r.url.includes('/api/')||!r.url.startsWith(location.origin));}""")
    assert not errors,errors
    print('PASS offline search, CRM and PDF, inert contact extraction, public files only')
    browser.close()
