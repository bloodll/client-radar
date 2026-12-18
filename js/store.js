'use strict';
/* Local CRM. All writes originate on the device. Shared workspaces use the
   separate authenticated team API and never replace this local database. */
Radar.store=(()=>{
  const {db,modal,icon,emit,uid}=Radar;
  const key='local-crm', maxSnapshots=12,day=86400000;
  let revision=0,local=true,initialized=false,changes,notifyTimer;
  let chain=Promise.resolve(),pending=0,remoteChanged=false,mode='local';
  const flush=()=>chain;
  const formatMoney=n=>Number.isFinite(+n)?Math.max(0,Math.min(+n,1e13)):0;
  const time=(v,fallback=0)=>Number.isFinite(+v)&&+v>0&&+v<=8640000000000000?Math.trunc(+v):fallback;
  const validDate=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
  const plain=(v,n=500)=>typeof v==='string'||typeof v==='number'?String(v).slice(0,n):'';
  const recordId=id=>/^[A-Za-z0-9._-]{1,128}$/.test(String(id??''))?String(id):uid();
  function normalize(l={}){
    const id=recordId(l.id);
    const created=time(l.created,time(+id>=946684800000&&+id<=Date.now()+day?id:0,Date.now()));
    const history=Array.isArray(l.history)?l.history.filter(h=>h&&h.v).map(h=>({
      t:time(h.t,created),v:plain(h.v,16000),kind:plain(h.kind,28),author:plain(h.author,120),
      stage:Object.hasOwn(ST,h.stage)?h.stage:''
    })):[];
    const st=Object.hasOwn(ST,l.st)?l.st:'new';
    const oldTransition=re=>history.find(h=>re.test(h.v))?.t||0;
    const sources=Array.isArray(l.sources)?[...new Set(l.sources.filter(u=>typeof u==='string'&&Radar.safeURL(u)))]:[];
    const orders=Array.isArray(l.orders)?l.orders.filter(o=>o&&time(o.at)&&+o.value>0).map(o=>({
      id:recordId(o.id),at:time(o.at),value:formatMoney(o.value),label:plain(o.label,250)
    })):[];
    const proofs=Array.isArray(l.proofs)?l.proofs.filter(p=>p&&Radar.safeURL(p.source)&&Radar.people.direct(p.url)).map(p=>({
      id:plain(p.id),company:plain(p.company),city:plain(p.city),url:p.url,source:Radar.safeURL(p.source),at:time(p.at),
      kind:Radar.people.direct(p.url),basis:plain(p.basis,450),public:!!p.public
    })):[];
    const base=plain(l.source,3000);
    const city=l.city||(/^(OpenStreetMap|Публичная карточка|Ручная проверка|Wikidata) · /.test(base)?base.split(' · ')[1]:'');
    return {
      id,created,updated:time(l.updated,history[0]?.t||created),favorite:!!l.favorite,
      name:plain(l.name,600),contact:plain(l.contact,16000),site:plain(l.site,2500),niche:plain(l.niche,500),
      source:base,city:plain(city,200),addr:plain(l.addr,750),note:plain(l.note,100000),
      st,history,value:formatMoney(l.value),fu:validDate(l.fu)?l.fu:'',
      probs:Array.isArray(l.probs)?[...new Set(l.probs.filter(p=>Object.hasOwn(PROBS,p)))]:[],
      siteCheck:['no-site','site'].includes(l.siteCheck)?l.siteCheck:'',siteChecked:time(l.siteChecked),
      sources,catalogIds:Array.isArray(l.catalogIds)?[...new Set(l.catalogIds.filter(k=>typeof k==='string'&&k.length<1000))]:[],proofs,
      manager:plain(l.manager,120),assignee:plain(l.assignee,200),task:plain(l.task,500),reason:plain(l.reason,500),
      noContact:!!l.noContact,orders,
      contactedAt:time(l.contactedAt,oldTransition(/→ (Написал|Ответил|Переговоры|Сделка)/)||(['sent','reply','talk','deal'].includes(st)?created:0)),
      repliedAt:time(l.repliedAt,oldTransition(/→ (Ответил|Переговоры|Сделка)/)||(['reply','talk','deal'].includes(st)?created:0)),
      wonAt:st==='deal'?time(l.wonAt,oldTransition(/→ Сделка|Создана сделка/)||created):0,
      lostAt:st==='dead'?time(l.lostAt,oldTransition(/→ Отказ/)||created):0,
      tags:Array.isArray(l.tags)?[...new Set(l.tags.map(x=>plain(x,60).trim()).filter(Boolean))].slice(0,40):[],
      revision:Math.max(0,Math.trunc(+l.revision||0))
    };
  }
  function clean(arr){
    if(!Array.isArray(arr))throw Error('Файл не содержит массива лидов');
    const ids=new Set();
    return arr.map(o=>{
      if(!o||typeof o!=='object'||Array.isArray(o))throw Error('Повреждённая карточка');
      const l=normalize(o);
      if(!l.name.trim()&&!l.contact.trim()&&!l.site.trim())throw Error('У карточки нет названия и контактов');
      if(ids.has(l.id))l.id=uid();
      ids.add(l.id);return l;
    });
  }
  async function snapshot(data,why,force=false){
    if(local||mode!=='local'||!data||data==='[]')return;
    const last=await db.snapshots.orderBy('at').last();
    if(last?.data===data||!force&&last&&Date.now()-last.at<4*3600000)return;
    await db.snapshots.add({data,why,at:Date.now(),count:JSON.parse(data).length});
    const excess=await db.snapshots.orderBy('at').reverse().offset(maxSnapshots).primaryKeys();
    if(excess.length)await db.snapshots.bulkDelete(excess);
  }
  async function fetchHead(){
    return local?{key,revision:0,data:localStorage.getItem('radar-leads')||'[]'}:await db.state.get(key);
  }
  function loadHead(doc){
    const data=JSON.parse(doc?.data||'[]');
    if(!Array.isArray(data))throw Error('Не удалось открыть хранилище лидов');
    revision=doc?.revision||0;
    leads=data.map(normalize);savedLeadData=JSON.stringify(leads);remoteChanged=false;
    selectedLeadId=null;openSet.clear();pLead=null;
    $('#pitchBox').style.display='none';
    $('#storageWarning')?.remove();
    if(initialized){
      Radar.crm?.resetList();
      renderLeads();if(!$('#s').classList.contains('hide'))scanRender();
      emit('saved',{remote:true});
    }
  }
  function warning(text){
    let el=$('#storageWarning');
    if(!el){
      el=document.createElement('div');el.id='storageWarning';el.className='r-hint r-line';
      el.setAttribute('role','alert');
      document.querySelector('.page-intro').before(el);
    }
    el.innerHTML='<span>'+esc(text)+'</span><button class="g">Загрузить актуальные данные</button>';
    el.querySelector('button').onclick=async()=>{
      if(mode==='local'&&confirm('Загрузить сохранённую версию? Несохранённые поля будут сброшены.'))loadHead(await fetchHead());
    };
  }
  async function reloadIfChanged(){
    if(mode!=='local'||!initialized)return;
    const doc=await fetchHead();
    if(!doc||(!local&&doc.revision===revision||local&&doc.data===savedLeadData))return;
    if(pending||document.querySelector('dialog[open],.det:focus-within,#leadAddPanel[open],#spotHistory:focus,[data-dirty]')){
      remoteChanged=true;warning('Другая вкладка изменила CRM. Сохрани текст перед обновлением.');return;
    }
    loadHead(doc);
    toast('CRM обновлена из другой вкладки');
  }
  function scheduleReload(){
    clearTimeout(notifyTimer);notifyTimer=setTimeout(()=>reloadIfChanged().catch(()=>warning('Проверь доступ к памяти браузера.')),180);
  }
  async function persist(data,options){
    if(!initialized)return false;
    if(mode==='team')return Radar.team.persist(data,options);
    if(remoteChanged)throw Error('В другой вкладке есть изменения. Обнови данные перед сохранением.');
    if(local){
      const current=localStorage.getItem('radar-leads');
      if(current&&JSON.stringify(JSON.parse(current).map(normalize))!==savedLeadData)throw Error('Данные другой вкладки новее.');
      localStorage.setItem('radar-leads',data);
    }else{
      await db.transaction('rw',db.state,db.snapshots,async()=>{
        const doc=await db.state.get(key);
        if(doc&&doc.revision!==revision)throw Error('Данные другой вкладки новее.');
        if(doc)await snapshot(doc.data,options.why||'До изменения',options.snapshot);
        await db.state.put({key,data,at:Date.now(),revision:revision+1});
      });
      revision++;
    }
    savedLeadData=data;
    changes?.postMessage({revision});
    emit('saved',{options});return true;
  }
  let failures=0;
  function save(options={}){
    const data=JSON.stringify(leads),current=failures;
    if(!initialized){toast('CRM ещё загружается');return Promise.resolve(false);}
    if(!pending&&data===savedLeadData)return Promise.resolve(true);
    pending++;
    const run=async()=>{
      try{
        if(current!==failures)return false;
        const ok=await persist(data,options);
        if(!ok){failures++;leads=JSON.parse(savedLeadData);renderLeads();}
        return ok;
      }catch(e){
        failures++;
        if(mode==='local'&&!local&&/вкладк/.test(e.message)){
          await snapshot(data,'Конфликт двух вкладок',true).catch(()=>{});
          remoteChanged=true;
          warning('Обнаружен конфликт двух вкладок. Твоя версия доступна в резервных копиях.');
        }
        leads=JSON.parse(savedLeadData);renderLeads();
        toast('Изменения не сохранены. '+(/вкладк/.test(e.message)?e.message:'Проверь доступ к хранилищу и свободное место.'));
        return false;
      }finally{pending--;}
    };
    chain=chain.then(run,run);
    return chain;
  }
  async function bulkInsert(rows){
    if(!rows.length)return false;
    leads=rows.concat(leads);
    return save({snapshot:rows.length>1,why:'Перед импортом из поиска'});
  }
  async function activateTeam(rows){
    await flush();
    mode='team';
    loadHead({data:JSON.stringify(rows),revision});
    $('#storageWarning')?.remove();
    emit('workspace',mode);
  }
  async function activateLocal(){
    await flush();const doc=await fetchHead();mode='local';loadHead(doc);
    emit('workspace',mode);
  }
  const inTeam=()=>mode==='team';
  function exportLeads(){
    const headers=['Название','Ниша','Город','Адрес','Источник','Контакт','Сайт','Статус','Проблемы','Потенциал','Заметка','Написать снова','Создан','Менеджер','Следующий шаг','Причина отказа','Не писать','Метки','Проверка сайта','Повторные продажи'];
    return Radar.csv([headers,...leads.map(l=>[l.name,l.niche,l.city,l.addr,l.source,l.contact,l.site,ST[l.st],l.probs.map(p=>PROBS[p]?.[0]).join(', '),l.value,l.note,l.fu,new Date(l.created).toISOString(),
      l.manager,l.task,l.reason,l.noContact?'Да':'',l.tags.join(', '),l.siteCheck,l.orders.reduce((s,o)=>s+o.value,0)])]);
  }
  async function exportData(){
    await flush();
    const data={app:'client-radar',v:4,exported:new Date().toISOString(),leads:JSON.parse(savedLeadData)};
    if(!inTeam()){
      const [evidence,folders,viewed,research]=await Promise.all(['evidence','folders','viewed','research'].map(k=>Radar.load(k)));
      data.workspace={evidence,folders,viewed,research:research.filter(r=>r.id?.startsWith("local:")),sites:scanReviews,reviewTimes:LS.get('radar-check-times',{}),
        towns:LS.get('radar-favorite-towns',[]),priority:scanPriority.value,monthlyGoal:ui.monthlyGoal,monthlyRevenue:ui.monthlyRevenue,
        cities:LS.get(BASE_KEY,[]),excluded:[...knownSites],history:LS.get(SCAN_KEY,[])};
    }
    return data;
  }
  function bytesToString(bytes){
    let v='';for(let i=0;i<bytes.length;i+=32000)v+=String.fromCharCode(...bytes.slice(i,i+32000));
    return btoa(v);
  }
  function decode(v){return Uint8Array.from(atob(v),c=>c.charCodeAt(0));}
  async function derive(password,salt){
    const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},key,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  async function seal(data,password){
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
    const key=await derive(password,salt);
    const enc=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(data)));
    return {format:'client-radar-aesgcm-1',salt:bytesToString(salt),iv:bytesToString(iv),data:bytesToString(new Uint8Array(enc))};
  }
  async function unseal(data,password){
    if(data?.format!=='client-radar-aesgcm-1')throw Error('Неизвестный формат копии');
    const key=await derive(password,decode(data.salt));
    const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(data.iv)},key,decode(data.data));
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  function permitted(){
    if(inTeam()&&!Radar.team?.canExport()){
      toast('Экспорт общей базы доступен владельцу команды');return false;
    }
    return true;
  }
  async function backup(password=''){
    if(!permitted())return false;
    const doc=await exportData();
    const content=password?await seal(doc,password):doc;
    downloadFile('radar-'+mode+'-'+today()+(password?'-secure':'')+'.json',JSON.stringify(content));
    LS.set('radar-backup-at',Date.now());info();toast('Копия подготовлена');return true;
  }
  function passwordDialog(data){
    const dlg=modal(data?'Открыть зашифрованную копию':'Защитить резервную копию',`
      <form class="r-stack">
       <div class="r-quiet">AES-256-GCM · пароль не сохраняется. Без него восстановить файл не получится.</div>
       <label class="r-field">Пароль<input type="password" name="password" minlength="10" autocomplete="${data?'current-password':'new-password'}" placeholder="Не короче 10 символов" required></label>
       ${data?'':'<label class="r-field">Повтори пароль<input type="password" name="repeat" autocomplete="new-password" required></label>'}
       <div class="r-notice" role="status"></div>
       <div class="r-line"><button class="b">${data?'Открыть':'Скачать'}</button><button type="button" class="g" data-close>Отмена</button></div></form>`);
    dlg.querySelector('form').onsubmit=async e=>{
      e.preventDefault();
      const f=new FormData(e.target),pw=f.get('password'),submit=e.target.querySelector('.b');
      if(!data&&pw!==f.get('repeat'))return Radar.notice('Пароли различаются');
      submit.disabled=true;
      try{
        if(data){
          const plain=await unseal(data,pw);dlg.close();await preview(plain);
        }else if(await backup(pw))dlg.close();
      }catch{Radar.notice(data?'Проверь пароль и целостность файла.':'Шифрование недоступно. Открой приложение через HTTPS.');}
      finally{submit.disabled=false;}
    };
  }

  function csvRows(text){
    const data=Papa.parse(text.replace(/^\uFEFF/,''),{header:true,skipEmptyLines:'greedy',transformHeader:h=>h.trim().toLowerCase()});
    const names=data.meta.fields||[];
    if(!names.some(n=>['название','компания','name','company'].includes(n)))throw Error('Нужна колонка «Название» или «Компания».');
    if(data.errors.length)throw Error('Проверь разделитель CSV и число полей в строках.');
    const extract=(r,...list)=>{
      const s=list.map(k=>r[k]).find(x=>x!=null&&String(x).trim());
      return String(s||'').trim().replace(/^'(?=[+@=-])/,'');
    };
    return data.data.map(r=>{
      const g=(...keys)=>extract(r,...keys);
      const st=g('статус','status').toLowerCase();
      const names=g('проблемы').split(',').map(p=>p.trim());
      const contacts=['контакт','contact','telegram','vk','whatsapp','телефон','email','e-mail'].map(k=>g(k)).filter(Boolean);
      return {name:g('название','компания','name','company'),city:g('город','city'),addr:g('адрес','address'),contact:[...new Set(contacts)].join(', '),
        niche:g('ниша','niche'),site:g('сайт','site','website'),source:g('источник','source')||'CSV',
        note:g('заметка','заметки','note'),value:g('потенциал','сумма','value').replace(/\s|₽/g,'').replace(',','.'),
        st:Object.keys(ST).find(k=>k===st||ST[k].toLowerCase()===st)||'new',
        manager:g('менеджер','manager'),task:g('следующий шаг','task'),reason:g('причина отказа','reason'),
        created:Date.parse(g('создан','created')),tags:g('метки','tags').split(','),noContact:/^(да|yes|1)$/i.test(g('не писать')),
        siteCheck:g('проверка сайта'),fu:g('написать снова','fu'),probs:Object.keys(PROBS).filter(k=>names.includes(PROBS[k][0]))};
    });
  }
  function mergePlan(rows,existing,replaceIds){
    const merged=new Map(existing.map(l=>[l.id,l])), seen=new Set(),dups=[];
    let updated=0,added=0;
    function keys(l){
      const ids=[...Radar.search.leadKeys(l),...l.catalogIds.map(k=>'ref:'+k)];
      if(l.name&&l.addr&&l.city)ids.push('place:'+scanNorm([l.city,l.name,l.addr].join(' ')));
      if(l.site&&Radar.safeURL(siteUrl(l.site)))ids.push('site:'+dom(l.site)+'|'+scanNorm(l.name));
      return ids;
    }
    for(const l of existing)for(const k of keys(l))seen.add(k);
    for(const l of rows){
      const has=merged.has(l.id),ids=keys(l);
      if(has?(!replaceIds||!existing.some(x=>x.id===l.id)):ids.some(k=>seen.has(k))){dups.push(l.name);continue;}
      if(has)updated++;else added++;
      merged.set(l.id,l);ids.forEach(k=>seen.add(k));
    }
    return {added,updated,dups,rows:[...merged.values()].sort((a,b)=>b.created-a.created)};
  }
  function validateRow(r){
    if(!r||typeof r!=='object'||!r.id||typeof r.id!=='string'||typeof r.name!=='string'||!r.name.trim()||!r.contacts)return null;
    const osm=/^(node|way|relation)\/\d+$/.test(r.id);
    const sourceUrl=scanImportURL(r.sourceUrl);
    if(!osm&&!sourceUrl)return null;
    const contacts={tg:[],wa:[],vk:[]};
    for(const k of ['tg','wa','vk','phone','email']){
      if(!Array.isArray(r.contacts[k]))continue;
      contacts[k]=r.contacts[k].filter(u=>typeof u==='string'&&(directKind(u)===k||Object.hasOwn(scanNames,k)&&scanContact(k,u)===u)).slice(0,40);
    }
    const point=Number.isFinite(r.point?.lat)&&Number.isFinite(r.point?.lon)&&Math.abs(r.point.lat)<=90&&Math.abs(r.point.lon)<=180?{lat:r.point.lat,lon:r.point.lon}:null;
    const sources=Array.isArray(r.sources)?r.sources.map(scanImportURL).filter(Boolean):[];
    const ids=Array.isArray(r.ids)?r.ids.filter(k=>typeof k==='string'&&k.length<1000):[];
    return {id:r.id,name:r.name,city:plain(r.city),niche:plain(r.niche),kind:plain(r.kind),sourceUrl,external:!osm,
      estimated:!!r.estimated,landing:!!r.landing,brand:!!r.brand,building:!!r.building,snapshot:plain(r.snapshot,24),addr:plain(r.addr,750),
      point,contacts,...(sources.length?{sources}:{}),...(ids.length?{ids}:{}),unknownSite:!!r.unknownSite,website:!!r.website};
  }
  function validatedWorkspace(w){
    if(!w||typeof w!=='object')throw Error('Нет локальных данных');
    const arr=v=>Array.isArray(v)?v:[];
    const evidence=[];
    for(const item of arr(w.evidence)){
      if(!item||typeof item.id!=='string')continue;
      if(item.rejected){evidence.push({id:item.id,at:time(item.at),rejected:true});continue;}
      const links=arr(item.links||[item]).filter(p=>p&&p.id===item.id&&Radar.people.direct(p.url)&&scanImportURL(p.source)&&p.basis?.length>=12&&time(p.at))
        .map(p=>({id:item.id,at:time(p.at),company:plain(p.company),city:plain(p.city),kind:Radar.people.direct(p.url),url:p.url,source:scanImportURL(p.source),basis:plain(p.basis,450)})).slice(0,20);
      if(links.length)evidence.push({...links[0],links});
    }
    return {
      evidence,
      folders:arr(w.folders).filter(f=>f?.id&&f.name&&Array.isArray(f.rows)).map(f=>({id:recordId(f.id),name:plain(f.name,90),updated:time(f.updated),owners:!!f.owners,rows:f.rows.map(validateRow).filter(Boolean)})),
      viewed:arr(w.viewed).filter(v=>v&&typeof v.id==='string'&&time(v.at)).map(v=>({id:v.id,at:time(v.at)})),
      research:arr(w.research).filter(r=>r&&typeof r.id==='string'&&r.id.startsWith('local:')&&time(r.at)).map(r=>({id:r.id,at:time(r.at),text:plain(r.text,2000000),facts:plain(r.facts,16000),proposal:plain(r.proposal,150000)})),
      towns:arr(w.towns).map(t=>resolveCity(t)).filter(Boolean),priority:['social','none','tg','wa','vk'].includes(w.priority)?w.priority:'social',
      goal:Math.max(1,Math.floor(+w.monthlyGoal||10)),revenue:formatMoney(w.monthlyRevenue),
      sites:Object.fromEntries(Object.entries(w.sites||{}).filter(([,v])=>['site','no-site','closed'].includes(v))),
      reviewTimes:Object.fromEntries(Object.entries(w.reviewTimes||{}).filter(([,v])=>time(v))),
      cities:arr(w.cities).filter(x=>x?.niche&&x.city&&validateRow(x.row)).map(x=>({city:plain(x.city),niche:plain(x.niche),row:validateRow(x.row),at:time(x.at)})),
      excluded:arr(w.excluded).filter(p=>Array.isArray(p)&&typeof p[0]==='string'&&time(p[1])),
      history:arr(w.history).slice(0,30)
    };
  }
  async function restoreExtras(w){
    if(local||mode!=='local')throw Error('Для восстановления нужен доступ к локальной базе.');
    const data=validatedWorkspace(w);
    const tables=['folders','viewed','research','evidence'];
    await db.transaction('rw',tables.map(k=>db[k]),async()=>{
      for(const k of tables)if(data[k].length)await db[k].bulkPut(data[k]);
    });
    const combined=new Map(baseIndex);
    for(const c of data.cities)combined.set(companyKey(c.city,c.niche,c.row),c);
    const values={
      'radar-favorite-towns':[...new Set([...LS.get('radar-favorite-towns',[]),...data.towns])],
      'radar-channel-priority':data.priority,'radar-check-times':{...LS.get('radar-check-times',{}),...data.reviewTimes},
      'radar-scan-review-v1':{...scanReviews,...data.sites},
      [BASE_KEY]:[...combined.values()],[blockKey]:Object.fromEntries([...knownSites,...data.excluded])
    };
    for(const [k,v] of Object.entries(values))localStorage.setItem(k,JSON.stringify(v));
    ui.monthlyGoal=data.goal;ui.monthlyRevenue=data.revenue;saveUi();
    if(data.history.length){
      loadBase();restoreSearchHistory(data.history);
    }
  }
  async function preview(data){
    if(inTeam())throw Error('Сначала переключись в личную CRM.');
    const incoming=clean(Array.isArray(data)?data:data?.leads);
    const extras=data?.app==='client-radar'&&data?.v===4&&data?.workspace;
    if(!incoming.length&&!extras)throw Error('В файле нет записей.');
    const version=savedLeadData;
    const dialog=modal('Восстановление данных',`<div class="r-stack">
      <div><h3>В файле · ${fmtN(incoming.length)} компаний</h3><div class="r-quiet">В личной CRM сейчас ${fmtN(leads.length)}. Импорт ничего не отправляет в команду.</div></div>
      <label class="r-field">Как восстановить лиды<select id="restoreMode">
        <option value="add">Только новые, пропустить совпадения</option>
        <option value="update">Также обновить по совпадающему ID</option>
        <option value="replace">Заменить всю личную CRM</option></select></label>
      <div class="r-hint" id="restorePlan"></div>
      ${extras&&!local?'<label class="r-check"><input type="checkbox" id="restoreExtras">Восстановить подборки, проверки, историю поиска, черновики и настройки. Совпадающие записи будут обновлены.</label>':''}
      <div class="r-notice" role="status"></div><div class="r-line"><button class="b" data-restore>Восстановить</button><button type="button" class="g" data-close>Отмена</button></div></div>`);
    let next;
    const el=dialog.querySelector('#restoreMode');
    function describe(){
      const replace=el.value==='replace';
      const plan=replace?null:mergePlan(incoming,leads,el.value==='update');
      next=replace?incoming:plan.rows;
      dialog.querySelector('#restorePlan').textContent=replace?'Текущая CRM будет заменена. После восстановления · '+fmtN(next.length)+' лидов.':
        'Добавится '+fmtN(plan.added)+'. Обновится '+fmtN(plan.updated)+'. Пропущено совпадений по ID, адресу или контакту · '+fmtN(plan.dups.length)+'.';
    }
    el.onchange=describe;describe();
    dialog.querySelector('[data-restore]').onclick=async e=>{
      if(version!==savedLeadData||inTeam())return Radar.notice('CRM уже изменилась. Выбери файл заново.');
      if(el.value==='replace'&&leads.length&&!confirm('Заменить '+leads.length+' записей в личной CRM данными из этой копии?'))return;
      e.target.disabled=true;
      try{
        leads=next;
        if(!await save({snapshot:true,why:'До восстановления копии'}))throw Error('CRM не сохранена. Проверь место на устройстве.');
        renderLeads();
        if(dialog.querySelector('#restoreExtras')?.checked){await restoreExtras(extras);location.reload();return;}
        dialog.close();toast('Данные восстановлены');
      }catch(err){
        dialog.querySelector('.r-notice').textContent='Проверь результат восстановления. '+err.message;
      }finally{e.target.disabled=false;}
    };
  }
  async function openFile(f){
    if(!f)return;
    try{
      const text=await f.text();
      const data=f.name.toLowerCase().endsWith('.csv')?csvRows(text):JSON.parse(text.replace(/^\uFEFF/,''));
      if(data?.format==='client-radar-aesgcm-1')passwordDialog(data);
      else await preview(data);
    }catch(err){toast(err instanceof SyntaxError?'Не удалось прочитать файл. Выбери JSON или CSV.':err.message);}
  }
  async function center(){
    const team=inTeam();
    if(team&&!permitted())return;
    const copies=local||team?[]:await db.snapshots.orderBy('at').reverse().toArray();
    const dlg=modal('Резервные копии',`<div class="r-stack">
      <div><h3>${team?'Командная выгрузка':'Личная CRM'} · ${fmtN(leads.length)}</h3>
      <p class="r-quiet">${team?'Выгружаются карточки с комментариями. Доступы и приглашения в файл не входят.':'Лиды, подборки, проверки и история поиска. Для переноса на другое устройство скачай файл.'}</p></div>
      <div class="r-line">
        <button class="b" data-lock>${icon('Lock')} Скачать с паролем</button>
        <button class="g" data-plain>Обычный JSON</button>
        ${team?'':'<button class="g" data-import>Открыть JSON или CSV</button>'}
      </div>
      <p class="r-quiet">Не передавай файлы с клиентскими данными в публичные репозитории. Полный перенос выполняется через JSON.</p>
      ${team?'':`<h3>Точки восстановления</h3>
      <div class="r-quiet">${local?'IndexedDB недоступна. Скачай файл перед закрытием.':'До 12 последних копий лидов в этом браузере. При очистке данных сайта они исчезнут.'}</div>
      ${copies.map((c,i)=>`<div class="r-head"><div><b>${esc(c.why)}</b><p>${esc(new Date(c.at).toLocaleString('ru-RU'))} · ${fmtN(c.count)} лидов</p></div>
        <div class="r-line"><button class="g" data-undo="${i}">Посмотреть</button><button class="g r-icon r-danger" aria-label="Удалить копию" data-remove-copy="${i}">${icon('Trash2')}</button></div></div>`).join('')||'<div class="r-empty">Пока нет сохранённых версий</div>'}`}
      </div>`);
    dlg.onclick=async e=>{
      const b=e.target.closest('button');
      if(!b||b.hasAttribute('data-close'))return;
      if(b.hasAttribute('data-plain')){await backup();dlg.close();}
      if(b.hasAttribute('data-lock')){dlg.close();passwordDialog();}
      if(b.hasAttribute('data-import')){dlg.close();$('#impFile').click();}
      if(b.dataset.undo!=null){dlg.close();await preview(JSON.parse(copies[+b.dataset.undo].data));$('#restoreMode').value='replace';$('#restoreMode').dispatchEvent(new Event('change'));}
      if(b.dataset.removeCopy!=null&&confirm('Удалить эту локальную копию без восстановления?')){
        await db.snapshots.delete(copies[+b.dataset.removeCopy].id);dlg.close();center();
      }
    };
  }
  async function init(){
    try{
      if(!db)throw Error();
      await db.open();
      const raw=localStorage.getItem('radar-leads');
      const doc=await db.transaction('rw',db.state,db.snapshots,async()=>{
        const doc=await db.state.get(key);
        if(doc)return doc;
        const initial={key,revision:1,at:Date.now(),data:savedLeadData};
        if(raw&&raw!=='[]'&&Array.isArray(JSON.parse(raw))){
          await db.snapshots.add({data:raw,why:'Исходные данные до перехода',at:Date.now(),count:leads.length});
        }
        await db.state.add(initial);return initial;
      });
      loadHead(doc);local=false;
      // Preserve the original migration copy in IndexedDB. No stale parallel CRM.
      if(raw&&localStorage.getItem('radar-leads')===raw&&JSON.stringify(JSON.parse(raw).map(normalize))===doc.data)localStorage.removeItem('radar-leads');
    }catch{
      if(local)toast('Основное хранилище недоступно. Проверь резервные копии.');
    }
    initialized=true;
    try{
      changes=new BroadcastChannel('radar-crm-local-events-v1');changes.onmessage=scheduleReload;
    }catch{}
    window.addEventListener('storage',e=>{if(local&&e.key==='radar-leads')scheduleReload();});
    window.addEventListener('focus',scheduleReload);
    window.addEventListener('beforeunload',event=>{
      if(pending){event.preventDefault();event.returnValue='';}
    });
    $('#impFile').accept='.json,.csv,text/csv,application/json';
    $('#impFile').onchange=e=>{const f=e.target.files?.[0];e.target.value='';openFile(f);};
    renderLeads();
  }
  return {init,normalize,save,bulkInsert,flush,snapshot,backup,preview,center,exportLeads,exportData,openFile,loadHead,
    activateTeam,activateLocal,inTeam,permitted,seal,unseal,csvRows,mergePlan,clean,validDate,validateRow,recordId,
    get ready(){return initialized;},get localFallback(){return local;},get pending(){return pending;},
    get version(){return revision;}};
})();
