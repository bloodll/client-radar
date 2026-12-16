"""Local messages, opt-out, personalization, persistence and Cyrillic PDF."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import os,shutil,sys
url=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8021/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=None if os.environ.get('CI') else shutil.which('chromium'))
    errors=[]
    for width in [1360,390]:
        p=browser.new_page(viewport={'width':width,'height':873},locale='ru-RU',reduced_motion='reduce')
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.set_default_timeout(12000)
        p.goto(url,wait_until='domcontentloaded')
        ev=p.evaluate;ev('startupReady')
        ev("""async()=>{await addLead({name:'Демо Клевер',city:'Казань',contact:'https://vk.com/example_demo',niche:directions[0]});
         await addLead({name:'Демо Цветы',city:'Самара',contact:'https://t.me/flower_demo',niche:directions[5]});
         await Radar.coach.open(leads[0].id)}""")
        assert 'Демо Цветы' in p.input_value('#coachDraft') and 'достав' in p.input_value('#coachDraft')
        assert ev("directions.every(n=>Radar.advice.scenarios.some(x=>x[0].test(n)))"),ev("directions.filter(n=>!Radar.advice.scenarios.some(x=>x[0].test(n)))")
        assert ev("Radar.advice.classify('Менеджер: Дорого?\\nКлиент: Пришлите КП').key==='proposal'")
        assert ev("Radar.advice.classify('Клиент: не пишите больше!').key==='stop'")
        p.fill('#coachChat','Клиент: Это дорого. Мы не готовы.')
        p.click('#coachAnalyze')
        assert 'бюджет' in p.input_value('#coachDraft')
        p.fill('#coachChat','Клиент: Прошу больше не писать')
        assert p.is_disabled('#coachCopy') and not p.input_value('#coachDraft')
        p.fill('#coachChat','')
        p.select_option('#coachScene','first')
        p.fill('#coachAuthor','Студия «Пример»')
        p.click('#coachGenerate');p.click('#coachTemplate')
        p.fill('dialog[open] input','Начало разговора')
        p.click('dialog[open] button.b');p.wait_for_function("$('#templateSelect').options.length>1")
        p.click('#coachSave')
        p.wait_for_function("$('#draftStatus').textContent.includes('Сохранено')")
        p.select_option('#coachLead',ev("leads[1].id"));p.select_option('#templateSelect','0')
        assert 'Демо Клевер' in p.input_value('#coachDraft') and 'Демо Цветы' not in p.input_value('#coachDraft')
        p.click('#openPricing')
        p.select_option('#ct',index=1);p.select_option('#csm',index=1)
        p.locator('#ce input').nth(1).check()
        p.click('#pricingBack')
        assert '57' not in p.input_value('#prPrice')
        assert p.input_value('#prPrice').replace('\xa0',' ')=='48 000 - 68 000 ₽'
        p.fill('#prTerms','14 рабочих дней после получения материалов')
        p.fill('#coachAuthor','Демо-студия')
        p.fill('#prContact','studio@example.org')
        assert ev('document.documentElement.scrollWidth<=innerWidth')
        if width==1360:
            with p.expect_download(timeout=25000) as job:p.click('#prPdf')
            assert job.value.path().read_bytes().startswith(b'%PDF')
            if os.environ.get('PDF_DIR'):job.value.save_as(Path(os.environ['PDF_DIR'])/'example.pdf')
            p.fill('#prBody', ('# Что входит в проект\nПроверяем отображение длинного текста на страницах сайта и на телефонах.\n')*41)
            with p.expect_download(timeout=25000) as job:p.click('#prPdf')
            if os.environ.get('PDF_DIR'):job.value.save_as(Path(os.environ['PDF_DIR'])/'long.pdf')
        p.click('#prSave');p.wait_for_function("$('#draftStatus').textContent.includes('Сохранено')")
        ev("goTab('l')")
        p.reload(wait_until='domcontentloaded');ev('startupReady')
        ev('Radar.coach.open(leads[1].id)')
        p.wait_for_function("$('#prTerms').value.includes('14')")
        assert p.input_value('#coachChat')==''
        assert not errors,errors
        print('PASS assistant',width,flush=True)
        p.close()
    browser.close()
