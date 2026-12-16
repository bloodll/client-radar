"""Client lifecycle tests. Local synthetic records only."""
import os,shutil,sys
from playwright.sync_api import sync_playwright
url=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8021/'
def check(b,width):
    p=b.new_page(viewport={'width':width,'height':897},reduced_motion='reduce',has_touch=width<700)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.on('dialog',lambda dlg:dlg.accept())
    p.set_default_timeout(10000)
    p.goto(url,wait_until='domcontentloaded')
    ev=p.evaluate
    ev('startupReady')
    ev("goTab('l')")
    def save():
        ev('Radar.store.flush()')
        assert ev('!Radar.store.pending')
    def snap(name):
        if os.environ.get('SHOTS'):p.screenshot(path=os.environ['SHOTS']+'/'+str(width)+name+'.png')
        assert ev('document.documentElement.scrollWidth<=innerWidth'),(name,width)
    p.click('#leadAddPanel summary')
    p.fill('#f-name','Север')
    p.fill('#f-contact','info@example.org')
    p.fill('#f-value','43000')
    p.fill('#f-manager','Мария')
    p.fill('#f-city','Казань')
    p.click('#add');save()
    ev("""async()=>{await addLead({name:'Мастерская',city:'Москва',manager:'Марта',value:15000,niche:'Тест',source:'Справочник'});
     await addLead({name:'Цветочный дом',city:'Самара',value:12000,niche:'Тест',source:'Карта'});}""")
    p.click('#leadPage')
    p.click('#leadBulk');p.select_option('#bulkMode','manager');p.fill('dialog [data-f=manager]','Мария')
    p.click('[data-bulk-save]');save()
    assert ev("leads.length===3&&leads.every(l=>l.manager==='Мария')")
    p.click('#leadPage');p.click('#leadBulk');p.select_option('[data-f=st]','sent');p.click('[data-bulk-save]');save()
    assert ev("leads.every(l=>l.fu&&l.st==='sent'&&l.contactedAt)")
    p.select_option('#leadTown','Казань')
    assert p.locator('[data-lead]').count()==1
    p.select_option('[data-st]','reply');save()
    p.click('[data-a=more]')
    p.fill('[data-f=task]','Позвонить в 13 часов')
    p.fill('[data-f=fu]',ev('today()'))
    p.fill('[data-f=tags]','клиент, тест, тест')
    p.fill('[data-f=note]','Заметка о встрече')
    p.select_option('[data-f=siteCheck]','no-site')
    p.click('[data-a=save]');save()
    assert ev("leads.at(-1).siteChecked && leads.at(-1).tags.length===2 && isDue(leads.at(-1)) && leads.at(-1).repliedAt")
    p.fill('[data-h]','Комментарий к проекту')
    p.click('[data-a=hadd]');save()
    p.locator('[data-lead]').first.scroll_into_view_if_needed();snap('details')
    p.click('#crmTools [data-agenda]')
    p.click('dialog [data-day="'+ev('today()')+'"]')
    p.click('dialog [data-done]');save()
    p.click('dialog [data-close]')
    assert ev("!leads.at(-1).fu&&!leads.at(-1).task")
    p.select_option('[data-st]','deal');save()
    p.click('[data-order]');p.fill('dialog [data-f=label]','Поддержка')
    p.fill('dialog [data-f=value]','6000');p.click('dialog[open] button.b');save()
    assert ev("Radar.crm.sales(leads.at(-1)).length===2 && Radar.crm.sales(leads.at(-1)).reduce((a,b)=>a+b.value,0)===49000")
    p.select_option('#leadTown','Москва')
    p.select_option('[data-st]','dead')
    p.select_option('dialog [data-f=reason]','Просьба не писать')
    p.click('[data-bulk-save]');save()
    assert ev("leads[1].noContact && !leads[1].fu && leadScore(leads[1])===0")
    assert not p.locator('[data-a=pitch]').count()
    p.click('#clearLeadFilters')
    assert p.locator('[data-lead]').count()==3
    p.reload(wait_until='domcontentloaded');ev('startupReady')
    assert ev("leads[1].reason==='Просьба не писать' && leads.at(-1).orders[0].value===6000 && leads.at(-1).history.some(h=>h.kind==='comment')")
    assert ev("Radar.nav.current==='l'"),'Последняя вкладка после перезагрузки'
    ev("goTab('d')")
    assert '49' in p.inner_text('#goalProgress')
    if width>1000:
        item=p.locator('[data-stage=sent] [data-draglead]').first
        target=p.locator('[data-stage=talk] .r-lane').first
        item.scroll_into_view_if_needed()
        a=item.bounding_box();t=target.bounding_box()
        p.mouse.move(a['x']+16,a['y']+12);p.mouse.down()
        p.mouse.move(t['x']+18,t['y']+24,steps=24)
        p.wait_for_timeout(350);p.mouse.up()
        save()
        assert ev("leads[0].st==='talk'"),ev("leads[0].st")
    assert not errors,errors
    print('PASS lifecycle',width,flush=True)
    p.close()

if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=None if os.environ.get('CI') else shutil.which('chromium'))
        for width in [1360,390]:check(browser,width)
        browser.close()
