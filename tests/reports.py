"""Verify order dates and cohort conversions independently, including closed/lost leads."""
import os,shutil,sys
from playwright.sync_api import sync_playwright
url=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8021/'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=None if os.environ.get('CI') else shutil.which('chromium'))
    errors=[]
    for width in [390,1440]:
        p=browser.new_page(viewport={'width':width,'height':845},locale='ru-RU',reduced_motion='reduce')
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.set_default_timeout(10000)
        p.goto(url+'#reports',wait_until='domcontentloaded')
        ev=p.evaluate;ev('startupReady')
        assert ev("Radar.nav.current==='r' && Radar.reports.data.clients===0")
        ev("""async()=>{
          const d=day=>new Date('2026-'+day+'T12:00:00').getTime();
          const examples=[
            {name:'А',city:'Москва',manager:'Маша',created:d('01-04'),st:'deal',wonAt:d('01-05'),value:100,orders:[{at:d('03-12'),value:12,label:'Повтор'}]},
            {name:'Б',city:'Самара',manager:'Ваня',created:d('03-02'),st:'deal',wonAt:d('03-06'),value:48,contact:'https://vk.com/example_demo'},
            {name:'В',city:'Самара',manager:'Ваня',created:d('03-05'),st:'dead',contactedAt:d('03-07'),repliedAt:d('03-08'),reason:'Дорого'},
            {name:'Г',city:'Уфа',manager:'Лена',created:d('03-31'),st:'sent',value:26}
          ];
          await Radar.store.bulkInsert(examples.map(norm));renderLeads();
        }""")
        p.fill('#rp-from','2026-03-01');p.fill('#rp-to','2026-03-31');p.locator('#rp-to').dispatch_event('change')
        result=ev("""()=>{const {clients,contacted,replies,wins,conversion,replyRate,income,cycle,countOrders,lost,repeat,check}=Radar.reports.data;
          return [clients,contacted,replies,wins,conversion,replyRate,income,cycle,countOrders,lost,repeat,check];
        }""")
        assert result==[3,3,2,1,33.3,66.7,60,4,2,1,1,30],result
        assert ev("document.documentElement.scrollWidth<=innerWidth && Chart.getChart('rp-income').width>0")
        p.select_option('#rp-by','city')
        assert ev("Radar.reports.rows.length===3&&Radar.reports.rows.some(r=>r.label==='Москва'&&!r.clients&&r.income===12)")
        if not p.is_visible('#rp-manager'):p.click('#rp-filter-toggle')
        p.select_option('#rp-manager','Ваня')
        assert ev("Radar.reports.data.clients===2 && Radar.reports.data.income===48")
        assert 'Дорого' in p.inner_text('#rp-reasons')
        with p.expect_download() as job:p.click('#rp-download')
        assert 'Самара' in job.value.path().read_text()
        p.click('[data-report-row]');p.locator('[data-report-lead]').first.click()
        assert ev("Radar.nav.current==='l' && !!document.querySelector('.det:not(.hide)')")
        p.keyboard.press('Alt+2')
        assert ev("Radar.nav.current==='s'")
        if width<700:
            p.click('#moreNav');p.click('dialog[open] [data-goto=r]')
            assert ev("Radar.nav.current==='r'")
        else:
            p.click('#quickHelp')
            p.wait_for_selector('.driver-popover')
            p.click('.driver-popover-next-btn')
            p.wait_for_function('Radar.nav.tour.getActiveIndex()===1')
            p.keyboard.press('Escape')
            p.wait_for_function('!Radar.nav.tour')
        assert not errors,errors
        print('PASS reports and navigation',width,flush=True)
        p.close()
    browser.close()
