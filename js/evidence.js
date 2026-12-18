'use strict';
// Each entry belongs to a particular company AND a single link. Never extend a
// statement about one contact to the other numbers, profiles or branches.
Radar.people=(()=>{
  const {icon,date,modal,safeURL}=Radar;
  const published=[
    {id:'node/6551067086',company:'Тахар',city:'Москва',url:'https://t.me/takharmoscow',kind:'tg',
     source:'https://t.me/takharmoscow',at:Date.UTC(2026,11,15),basis:'В описании профиля автор представляется владельцем чайханы «Тахар». В профиле доступна личная переписка.'}
  ];
  const reviews=new Map(), byId=new Map(published.map(p=>[p.id,p]));
  const maxAge=90*86400000;
  function direct(url) {
    if(typeof url!=='string')return '';
    const u=scanURL(url),k=u&&scanSocialType(u);
    if(!k||scanContact(k,url)!==url)return '';
    if(k==='tg'&&!/^https:\/\/t\.me\/[a-z][a-z0-9_]{3,31}$/i.test(url))return '';
    if(k==='tg'&&/bot$/i.test(url))return '';
    if(k==='vk'&&/\/(club|public|event|app|wall|market|topic)\d+/i.test(url))return '';
    if(k==='wa'&&!/^https:\/\/wa\.me\/[1-9]\d{7,14}$/.test(url))return '';
    return k;
  }
  function isFresh(item,clock=Date.now()){
    return Boolean(item&&Number.isFinite(item.at)&&item.at<=clock+86400000&&clock-item.at<maxAge);
  }
  function relevant(item,row){
    if(!item||!isFresh(item)||!safeURL(item.source)||!direct(item.url)||item.kind!==direct(item.url))return false;
    if(scanNorm(item.company)!==scanNorm(row.name))return false;
    const c=row.city||scanCurrent?.city;
    if(item.city&&c&&scanNorm(item.city)!==scanNorm(c))return false;
    return row.contacts[item.kind]?.includes(item.url);
  }
  function proofs(row){
    const evidence=[];
    for(const id of row.ids||[row.id]){
      const review=reviews.get(id),item=byId.get(id);
      if(review?.rejected)continue;
      if(relevant(item,row))evidence.push({...item,public:true});
      for(const record of review?.links||[review]){
        if(relevant(record,row)&&!evidence.some(x=>x.url===record.url))evidence.push({...record,public:false});
      }
    }
    return evidence;
  }
  function restrict(row){
    const verified=proofs(row);
    if(!verified.length)return null;
    const contacts={tg:[],wa:[],vk:[]};
    for(const p of verified)contacts[p.kind].push(p.url);
    return {...row,contacts,verified};
  }
  function note(row){
    return proofs(row).map(p=>scanNames[p.kind]+' · '+(p.public?'Владелец указал роль в профиле':'Моя проверка владельца')+' · '+date(p.at)+' · '+p.source).join(' | ');
  }
  function badge(row){
    const list=proofs(row);
    if(!list.length)return '';
    return list.map(p=>'<a class="r-badge r-success r-proof" href="'+esc(p.source)+'" target="_blank" rel="noopener noreferrer" title="'+esc(p.basis)+'">'+icon('BadgeCheck',15)+' '+esc(scanNames[p.kind])+' · '+(p.public?'Владелец в профиле':'Моя проверка роли')+' · '+date(p.at)+'</a>').join(' ');
  }
  function show(row){
    const city=row.city||scanCurrent.city;
    const current=reviews.get(row.id);
    const links=Object.entries(row.contacts).flatMap(([k,a])=>a.filter(u=>direct(u)===k).map(u=>[k,u]));
    const more=proofs(row);
    const signals=[row.estimated?'Город определён приблизительно. Проверь адрес.':row.addr?'В источнике есть адрес.':'Точного адреса нет.',
      row.brand?'Возможна сеть. Уточни, кто принимает решения.':'',
      row.landing?'Есть публичная страница или онлайн-запись.':'',
      domainHint(row)?'В почте встречается домен '+domainHint(row)+'. Проверь его отдельно.':'',
      row.sources?.length>1?'В карточке объединены несколько источников.':'',
      Radar.search.reviewedAt(row)?'Проверка сайта · '+date(Radar.search.reviewedAt(row))+'.':''].filter(Boolean);
    const dlg=modal('Кто отвечает за бизнес',`
      <div class="r-stack">
       <div><h3>${esc(row.name)}</h3><div class="r-quiet">${esc(Radar.fullName(row,scanCurrent))}</div></div>
       <div><div class="r-line">${badge(row)||'<span class="r-badge r-warning">Роль собеседника не установлена</span>'}</div>
       ${more.map(p=>'<p class="r-help">'+esc(p.basis)+'</p>').join('')}
       <p class="r-help">Это заявление в открытом источнике или твоя личная отметка. Личность юридически не подтверждена. Один аккаунт могут вести несколько человек.</p></div>
       <div class="r-hint"><b>Данные карточки</b><div class="r-help">${esc(signals.join(' '))} ${esc(scanSiteLabel(row))}</div>
       <div class="r-line">${scanRowSources(row).map((u,i)=>safeURL(u)?'<a class="r-link" target="_blank" rel="noopener noreferrer" href="'+esc(u)+'">Источник '+(i+1)+'</a>':'').join(' ')}</div></div>
       <div class="r-line" id="proofLinks">${links.map(([k,u])=>scanLink(k,u)).join('')}</div>
       ${links.length?`<form class="r-stack" id="proofForm">
       <label class="r-field">Прямая деловая ссылка<select required name="contact">${links.map(([k,u])=>'<option value="'+esc(u)+'" '+(current?.url===u?'selected':'')+'>'+esc(scanNames[k]+' · '+u.split('/').pop())+'</option>').join('')}</select></label>
       <label class="r-field">Публичный источник роли<input type="url" required name="source" placeholder="https://…" maxlength="900" value="${esc(current?.source||'')}"></label>
       <label class="r-field">На чём основана проверка<textarea name="basis" minlength="12" maxlength="400" required placeholder="Где владелец обозначил свою роль и указал этот контакт для связи?">${esc(current?.basis||'')}</textarea></label>
       <label class="r-check"><input type="checkbox" required name="confirmed">Проверил, что по этой ссылке для деловой связи доступен сам владелец. Исключил общую страницу, канал, группу и бота.</label>
       <div class="r-quiet">Отметка действует 90 дней на этом устройстве. После смены ссылки потребуется проверка.</div>
       <div class="r-actions"><button type="submit" class="b">Сохранить проверку</button></div></form>`:'<div class="r-help">Нет подходящей прямой ссылки Telegram, VK или WhatsApp. Обычный номер телефона не подтверждает наличие мессенджера.</div>'}
       <div class="r-line">${current?'<button class="g" data-reset>Сбросить мою отметку</button>':''}${more.length?'<button class="g r-danger" data-reject>Это не владелец</button>':''}</div>
       <div class="r-notice" role="status"></div>
      </div>`);
    const save=async item=>{
      const ok=item?await Radar.put('evidence',item):await Radar.remove('evidence',row.id);
      if(!ok){dlg.querySelector('.r-notice').textContent='Не удалось сохранить отметку. Проверь доступ к памяти.';return;}
      if(item)reviews.set(row.id,item);else reviews.delete(row.id);
      dlg.close();
      if(scanCurrent?.ownerView)openOwners(false);else scanRender();
      toast(item?.rejected?'Контакт исключён из списка владельцев':item?'Проверка сохранена':'Отметка удалена');
    };
    dlg.querySelector('[data-reset]')?.addEventListener('click',()=>save(null));
    dlg.querySelector('[data-reject]')?.addEventListener('click',()=>save({id:row.id,at:Date.now(),rejected:true}));
    dlg.querySelector('form')?.addEventListener('submit',e=>{
      e.preventDefault();
      const f=new FormData(e.target),url=f.get('contact'),kind=direct(url),source=scanImportURL(f.get('source')),basis=f.get('basis').trim();
      if(!kind||!links.some(l=>l[1]===url)||!source||basis.length<12||!f.get('confirmed')){
        dlg.querySelector('.r-notice').textContent='Проверь прямую ссылку, HTTPS-источник и пояснение.';return;
      }
      const latest={id:row.id,company:row.name,city,at:Date.now(),url,kind,source,basis};
      const kept=(current?.links||[current]).filter(x=>x&&x.url!==url&&isFresh(x)&&!x.rejected);
      save({...latest,links:[latest,...kept].slice(0,20)});
    });
  }
  async function openOwners(reset=true){
    if(scanAbort)return;
    await catalogReady;
    if(!directory)return scanStatus('Встроенная база недоступна.','error');
    const ids=new Set([...reviews.keys(),...byId.keys()]);
    const rows=[],done=new Set();
    function take(r,city,niche) {
      if(done.has(r.id)||hiddenOSM.has(r.id)||r.website||r.unknownSite||['site','closed'].includes(scanReview(r)))return;
      const row=restrict({...r,city,niche});
      if(!row)return;
      rows.push(row);done.add(row.id);
    }
    for(const [city,[dt,groups]] of Object.entries(directory.cities)){
      for(const [kind,b] of Object.entries(groups)){
        for(const record of b[5]){
          if(!ids.has(record[0]))continue;
          take({...unpackRow(record,shortDate(directory.newDates[record[0]]||b[6]||dt)),kind},city,directionFor(kind)||kind);
        }
      }
    }
    for(const item of baseIndex.values())if(ids.has(item.row.id))take(item.row,item.city,item.niche);
    for(const h of scanHistory)if(!h.national&&!h.packed)for(const r of h.rows||[]){
      if(r.external&&ids.has(r.id))take(r,r.city||h.city,r.niche||h.niche);
    }
    if(reset){
      Radar.search.clearFilters();
      scanSetFields('','Вся Россия');
    }
    if(location.protocol.startsWith('http')&&Radar.nav?.current==='s')history.replaceState(null,'','#owners');
    $('#ownersOnly').checked=true;
    const h={niche:'Владельцы',city:'Вся Россия',ownerView:true,packed:true,total:rows.length,source:'Только прямые ссылки с источником роли',rows,at:Date.now()};
    scanSetCurrent(h);
    scanStatus('Найдено карточек с указанием роли: '+rows.length+'. Общие контакты компании исключены. Статус сайта проверяется отдельно.',rows.length?'ok':'thin');
    $('#scanSubtitle').scrollIntoView({block:'center'});
  }
  function init(){
    $('#ownerDirectory').onclick=()=>openOwners();
    return Radar.load('evidence').then(all=>{for(const r of all)if(typeof r.id==='string')reviews.set(r.id,r);});
  }
  return {publishedIds:[...byId.keys()],init,proofs,restrict,badge,note,show,openOwners,direct,isFresh,reviews};
})();
