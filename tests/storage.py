"""Migration, conflict and backup tests. Synthetic data only."""
import os,shutil,sys
from playwright.sync_api import sync_playwright
url=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8021/'
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=None if os.environ.get('CI') else shutil.which('chromium'))
    ctx=b.new_context(reduced_motion='reduce')
    errors=[]
    def new():
        p=ctx.new_page()
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.set_default_timeout(12000)
        return p
    p=new()
    p.add_init_script("""if(!localStorage.getItem('seed-once')){
      localStorage.setItem('seed-once','1');
      localStorage.setItem('radar-leads', JSON.stringify([{
       id:1710000000000, name:'Старая карточка', contact:'https://t.me/legacy_test', value:39000,
       st:'talk', source:'OpenStreetMap · Москва', note:'Моя заметка',
       history:[{v:'Статус: Написал → Переговоры',t:1710100000000}],
       proofs:[{id:'node/777',company:'Старая карточка',city:'Москва',url:'https://t.me/legacy_test',kind:'tg',source:'https://example.org/',at:Date.now(),basis:'тестовые данные'}]
      }]));
    }""")
    p.goto(url,wait_until='domcontentloaded')
    ev=p.evaluate
    ev('startupReady')
    assert ev("leads.length===1 && leads[0].city==='Москва' && leads[0].proofs.length===1 && !!leads[0].repliedAt")
    assert ev("Radar.db.snapshots.count()")==1
    assert ev("!Radar.store.localFallback")
    assert ev("""async()=>{
      const doc=await Radar.store.exportData();
      const sealed=await Radar.store.seal(doc,'example pass 42');
      if(JSON.stringify(sealed).includes('Старая карточка'))return false;
      let failed=false;try{await Radar.store.unseal(sealed,'wrong pass');}catch{failed=true;}
      const actual=await Radar.store.unseal(sealed,'example pass 42');
      return failed && actual.leads[0].history[0].v===leads[0].history[0].v;
    }""")
    assert ev("""()=>{
      const csv=Radar.store.exportLeads();
      const l=Radar.store.csvRows(csv);
      const test=Radar.store.mergePlan(l.map(norm),leads,false);
      return l[0].name===leads[0].name&&l[0].value==='39000'&&test.dups.length===1;
    }""")
    ev("addLead({name:'<img src=x onerror=alert(1)>',contact:'=2+2',id:'bad\\\" key'})")
    assert ev("""()=>!document.querySelector('.lead img')&&Radar.store.exportLeads().includes("'=2+2")&&leads[0].id!=='bad" key'""")
    p.reload(wait_until='domcontentloaded');ev('startupReady')
    assert ev("leads.length===2 && !localStorage.getItem('radar-leads')")
    q=new()
    q.goto(url,wait_until='domcontentloaded');q.evaluate('startupReady')
    q.evaluate("Radar.modal('Тест конфликта','<input autofocus>'); true")
    ev("addLead({name:'Меня видно из другой вкладки'})")
    q.wait_for_selector('#storageWarning',state='attached')
    assert q.evaluate("async()=>{leads[0].name='Я не должен затереть изменения';return !await saveLeads()}")
    q.reload(wait_until='domcontentloaded');q.evaluate('startupReady')
    assert q.evaluate("leads[0].name==='Меня видно из другой вкладки'")
    q.close()
    ev("""async()=>{window.savedBackup=await Radar.store.exportData();
         leads=[];await saveLeads({snapshot:true,why:'Тест очистки'});renderLeads();
         await Radar.store.preview(savedBackup)}""")
    p.click('[data-restore]');p.wait_for_function('leads.length===3 && Radar.store.pending===0')
    assert ev("leads.some(l=>l.note==='Моя заметка')")
    ev("""async()=>{let arr=Array.from({length:5100},(_,i)=>norm({name:'Тестовая компания '+i,note:'Синтетика '.repeat(60)}));
       await Radar.store.bulkInsert(arr)}""")
    assert ev("leads.length===5103 && savedLeadData.length>5000000")
    p.reload(wait_until='domcontentloaded');ev('startupReady')
    assert ev("leads.length===5103&&leads.at(-1).note==='Моя заметка'")
    print('PASS storage, 5103 records, encrypted backup, cross-tab conflict',flush=True)
    assert not errors,errors
    b.close()
