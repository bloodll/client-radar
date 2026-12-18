'use strict';
/* Projections are shared by the list, map, clipboard, CSV, folders and CRM. */
Radar.search=(()=>{
  const {icon,modal,date}=Radar;
  const checks=['scanOnly','scanIndependent','scanFresh','scanRecent','uniqueLinks','ownersOnly','hideViewed','freshContacts','exactTown'];
  const selected=new Set(),viewed=new Map(),favorites=new Set(),folders=new Map();
  let currentPage=[], visible=[], observed=null, indexVersion=null;
  const index={sources:new Map(),ids:new Map(),companies:new Map(),contacts:new Map()};
  const day=86400000;
  function recordDate(row){
    return directory?.edited?.[row.id]||row.edited||row.checkedAt||'';
  }
  function evidenceDate(row){
    const [post,checked]=directory?.signals?.[row.id]||[];
    return [post,checked,row.checkedAt].filter(Boolean).sort().at(-1)||'';
  }
  function relevantDate(row){
    const changed=directory?.changesSeen?.[row.id]?.[0];
    const edited=row.id.startsWith('ov/')?'':recordDate(row);
    return [changed,edited,evidenceDate(row)].filter(Boolean).sort().at(-1)||'';
  }
  function inWindow(stamp,days){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(stamp))return false;
    const age=Math.floor(Date.now()/day)-Date.parse(stamp)/day;
    return age>=0&&age<=days;
  }
  function freshEnough(row,mode){
    if(!row.external&&row.snapshot&&!inWindow(recordDate(row),365))return false;
    if(mode==='opened')return inWindow(directory?.opened?.[row.id],365);
    if(mode==='signal')return inWindow(recordDate(row),180)&&inWindow(evidenceDate(row),180);
    if(mode==='appeared')return inWindow(recordDate(row),180)&&inWindow(directory?.changesSeen?.[row.id]?.[0],180)&&directory.changesSeen[row.id][1]==='new';
    const stamp=recordDate(row);
    // Manually imported lists are separate from the built-in catalog.
    if(!stamp&&row.external&&!row.snapshot&&!scanCurrent?.packed)return true;
    const days=Number(mode)||180;
    return inWindow(stamp,days)&&(mode==='365'||inWindow(relevantDate(row),days));
  }
  // A downloaded catalog can outlive its snapshot. Use the same rolling
  // cutoffs here and in search, while keeping the import audit intact.
  function catalogWindow(){
    const since=new Date().toISOString().slice(0,10);
    if(directory.window?.asOf===since)return directory.window;
    const all=new Set(),recent=new Set(),places=new Set(),activeKinds=new Set(Object.values(focus.groups).flat());
    const stats={...directory.stats,asOf:since,contacts:0,vet:{contacts:0},strict:{contacts:0,vet:0},bySource:{osm:0,places:0}};
    for(const [city,[,groups]] of Object.entries(directory.cities)){
      for(const [kind,block] of Object.entries(groups)){
        if(!activeKinds.has(kind))continue;
        for(const record of block[5]){
          const id=record[0];
          if(record.length<=6||hiddenOSM.has(id)||!freshEnough({id},'365'))continue;
          const strict=freshEnough({id},'180');
          places.add(city);
          stats.contacts++;
          stats.bySource[id.startsWith('ov/')?'places':'osm']++;
          if(strict)stats.strict.contacts++;
          if(kind===VET_NICHE){
            stats.vet.contacts++;
            if(strict)stats.strict.vet++;
          }
          for(let i=6;i<record.length;i++){
            all.add(record[i]);
            if(strict)recent.add(record[i]);
          }
        }
      }
    }
    const prefixes={...channelPrefixes,phone:'tel:',email:'mailto:'};
    const counts=links=>{
      const totals={tg:0,wa:0,vk:0,phone:0,email:0};
      for(const link of links)for(const key in prefixes){
        if(link.startsWith(prefixes[key])){totals[key]++;break;}
      }
      return totals;
    };
    stats.strict.channels=counts(recent);
    stats.uniqueChannels=counts(all);
    stats.covered=places.size;
    directory.window=stats;
    return stats;
  }
  function recordLine(row){
    const stamp=recordDate(row),[post,checked]=directory?.signals?.[row.id]||[];
    const change=directory?.changesSeen?.[row.id],opening=directory?.opened?.[row.id];
    const parts=[];
    if(stamp)parts.push((row.id.startsWith('ov/')?'Дата поставщика ':row.external?'Дата записи ':'Правка OSM ')+shortDate(stamp));
    if(opening)parts.push('открытие '+shortDate(opening));
    if(post)parts.push('пост '+shortDate(post));
    if(checked)parts.push('проверка OSM '+shortDate(checked));
    if(change)parts.push((change[1]==='new'?'новая в источнике ':'изменились контакты ')+shortDate(change[0]));
    else if(row.id.startsWith('ov/')&&!post)parts.push('активность не подтверждена');
    return parts.join(' · ')||'Дата записи неизвестна';
  }
  function usable(row) {
    return !(row.snapshot&&!row.external&&directory&&!directory.edited?.[row.id])&&
      !row.unknownSite&&!row.website&&!['site','closed'].includes(scanReview(row))&&
      !knownSites.has(companyKey(row.city||scanCurrent?.city,row.niche||scanCurrent?.niche,row));
  }
  function contactKey(link){
    const s=String(link).trim();
    if(!s)return '';
    const u=scanURL(s),kind=u&&scanSocialType(u);
    if(kind)return scanContact(kind,s);
    if(/^@[a-z][a-z0-9_]{3,31}$/i.test(s))return scanContact('tg',s);
    if(/^(?:mailto:)?[^\s@]+@[^\s@]+$/i.test(s))return 'mailto:'+s.toLowerCase().replace(/^mailto:/,'');
    if(/^(?:tel:)?[+78][ \d()-]{8,}$/i.test(s)){
      const number=scanRuPhone(s.replace(/^tel:/i,''));
      if(number)return 'tel:+'+number;
    }
    return '';
  }
  function leadKeys(lead){
    const value=String(lead.contact||'');
    const parts=[value,...value.split(/[,;|\n]/),...value.split(/[,;|\s]+/)];
    return [...new Set(parts.map(contactKey).filter(Boolean))];
  }
  function keysFor(row){
    return row.ids||[row.id];
  }
  function identity(row,city){
    return row.name&&city&&row.addr?[scanNorm(row.name),scanNorm(city),scanAddrNorm(row.addr)].join('|'):'';
  }
  function addToIndex(lead){
    for(const k of leadKeys(lead))index.contacts.set(k,lead);
    for(const id of lead.catalogIds||[])index.ids.set(id,lead);
    const company=identity(lead,lead.city);
    if(company)index.companies.set(company,lead);
    for(const u of [...(lead.sources||[]),...String(lead.note||'').match(/https?:\/\/[^\s,;]+/g)||[]]){
      if(u.startsWith('https://www.openstreetmap.org/')||u.startsWith('https://explore.overturemaps.org/'))index.sources.set(u,lead);
      index.sources.set(scanNorm(lead.name)+'|'+u,lead);
    }
  }
  function prepare(){
    if(indexVersion!==savedLeadData){
      for(const map of Object.values(index))map.clear();
      for(const lead of leads)addToIndex(lead);
      indexVersion=savedLeadData;
    }
    return index;
  }
  function saved(row){
    prepare();
    for(const id of keysFor(row))if(index.ids.has(id))return index.ids.get(id);
    for(const url of scanRowSources(row)){
      const l=index.sources.get(url)||index.sources.get(scanNorm(row.name)+'|'+url);
      if(l&&(!row.external||!row.addr||l.addr===row.addr||l.note.includes(row.addr)))return l;
    }
    const key=identity(row,row.city||scanCurrent?.city);
    if(key&&index.companies.has(key))return index.companies.get(key);
    for(const u of Object.values(row.contacts).flat()){
      const l=index.contacts.get(u);
      if(l&&(!l.name||scanNorm(l.name)===scanNorm(row.name)))return l;
    }
  }
  function getFilters(){
    const filters={};
    for(const id of checks)filters[id]=$('#'+id).checked;
    for(const id of ['scanFilter','scanPriority','scanChannel','siteState','recency'])filters[id]=$('#'+id).value;
    return filters;
  }
  function clearFilters(){
    for(const id of checks)$('#'+id).checked=['scanOnly','uniqueLinks'].includes(id);
    $('#scanChannel').value=scanCurrent?.channel||'all';
    $('#siteState').value='any';
    $('#recency').value='180';
    $('#scanFilter').value='';
    $('#ownersOnly').disabled=false;
    scanPage=0;
    selected.clear();
  }
  function restoreFilters(f={}){
    clearFilters();
    for(const id of checks)if(typeof f[id]==='boolean')$('#'+id).checked=f[id];
    for(const id of ['scanPriority','scanChannel','siteState','recency']){
      const el=$('#'+id);
      if([...el.options].some(o=>o.value===f[id]))el.value=f[id];
    }
    if(typeof f.scanFilter==='string')$('#scanFilter').value=f.scanFilter;
  }
  function viewedAt(row){return Math.max(0,...keysFor(row).map(id=>viewed.get(id)||0));}
  function mark(row,yes=true) {
    if(!row)return;
    const at=Date.now();
    for(const id of keysFor(row)){
      if(yes){viewed.set(id,at);Radar.put('viewed',{id,at});}
      else{viewed.delete(id);Radar.remove('viewed',id);}
    }
  }
  function isNew(u){return inWindow(directory?.contactAdded?.[u],29);}
  function project(row,f=getFilters()) {
    if(f.hideViewed&&viewedAt(row)||f.exactTown&&row.estimated)return null;
    if(f.ownersOnly||scanCurrent?.ownerView){
      row=Radar.people.restrict(row);
      if(!row)return null;
    }
    const k=f.scanChannel;
    if(!f.freshContacts&&k==='all')return row;
    const contacts={tg:[],wa:[],vk:[]};
    for(const [kind,values] of Object.entries(row.contacts)){
      if(k!=='all'&&k!==kind&&!(k==='online'&&kind!=='phone'||k==='social'&&['tg','vk','wa'].includes(kind)))continue;
      contacts[kind]=f.freshContacts?values.filter(isNew):values;
    }
    if(!Object.values(contacts).some(a=>a.length))return null;
    return {...row,contacts};
  }
  function results(){
    if(!scanCurrent)return [];
    const f=getFilters(), words=scanNorm(f.scanFilter).split(' ').filter(Boolean);
    const list=[],buckets=[[],[],[],[],[]],seen=new Set();
    if(f.uniqueLinks&&f.scanFresh)for(const link of prepare().contacts.keys())seen.add(link);
    const proofSet=f.ownersOnly?new Set([...Radar.people.reviews.keys(),...Radar.people.publishedIds]):null;
    for(const raw of scanCurrent.rows){
      if(proofSet&&!keysFor(raw).some(id=>proofSet.has(id)))continue;
      if(!freshEnough(raw,f.recency))continue;
      if(f.scanRecent&&!addedRecently(raw)||f.scanIndependent&&raw.brand||!usable(raw))continue;
      const verified=scanReview(raw)==='no-site';
      if(f.siteState==='verified'&&!verified||f.siteState==='todo'&&verified)continue;
      if(f.scanFresh&&saved(raw))continue;
      let row=project(raw,f);
      if(!row)continue;
      const links=Object.values(row.contacts).flat();
      if(f.scanOnly&&!links.length)continue;
      if(words.length){
        const haystack=scanNorm([row.name,row.city||scanCurrent.city,row.addr,row.kind,row.niche,...links].join(' '));
        if(!words.every(w=>haystack.includes(w)))continue;
      }
      if(f.uniqueLinks&&links.length){
        if(links.every(u=>seen.has(u)))continue;
        if(links.some(u=>seen.has(u))){
          const contacts=Object.fromEntries(Object.entries(row.contacts).map(([k,a])=>[k,a.filter(u=>!seen.has(u))]));
          row={...row,contacts};
        }
        links.forEach(u=>seen.add(u));
      }
      if(f.scanPriority==='none')list.push(row);
      else buckets[priorityRank(row.contacts,f.scanPriority)].push(row);
    }
    const recentFirst=(a,b)=>f.recency==='365'?recordDate(b).localeCompare(recordDate(a)):relevantDate(b).localeCompare(relevantDate(a));
    return f.scanPriority==='none'?list:buckets.flatMap(group=>group.sort(recentFirst));
  }
  function getRow(id){return results().find(r=>r.id===id);}
  function rowDetails(row){
    const address=(row.estimated?'≈ ':'')+[row.city||scanCurrent.city,row.kind||row.niche,(row.building?'Здание · ':'')+(row.addr||(row.point?'Без адреса · есть координаты':''))].filter(Boolean).join(' · ');
    const links=orderedLinks(row).flatMap(([k,a])=>a.map(u=>scanLink(k,u))).join('');
    const existing=saved(row),seen=viewedAt(row),id=esc(row.id);
    const delegate=Radar.team?.canAssign()&&Radar.team.assignees().find(([key])=>key===Radar.team.managerId());
    const badge=Radar.people.badge(row);
    const fresh=Object.values(row.contacts).flat().some(isNew);
    const site=scanSiteLabel(row)+(domainHint(row)&&!scanReview(row)?' · проверь '+domainHint(row):'')+(row.landing?' · онлайн-запись':'');
    const quality=confidence(row);
    const src=Radar.safeURL(scanRowURL(row));
    return `<article class="scan-row" data-result="${id}">
     <div class="scan-company">
      <label class="r-check r-selectrow"><input type="checkbox" data-select-row="${id}" aria-label="Выбрать ${esc(row.name)}" ${selected.has(row.id)?'checked':''}></label>
      <div class="r-company-copy"><b>${esc(row.name)}</b><small>${esc(address)}</small>
        <span class="scan-site">${esc(site)}</span>
        <span class="r-record-date">${esc(recordLine(row))}</span>
        <div class="r-line r-flags">
         ${addedRecently(row)?'<span class="r-badge">Недавно в Радаре</span>':fresh?'<span class="r-badge">Новый контакт в Радаре</span>':''}
         ${badge}
         <button class="r-linkbtn" data-proof="${id}">${icon('UserRoundCheck',15)} ${badge?'Роль и источник':'Проверить владельца'}</button>
         <button class="r-linkbtn r-quality" data-proof="${id}" title="${esc(quality.why)}">${esc(quality.label)}</button>
        </div>
      </div>
     </div>
     <div class="scan-contacts">${links||'<span class="muted">Нет опубликованных контактов</span>'}
       ${links?'<button class="g copyLinks" data-copy-links="'+id+'">'+icon('Copy',14)+' Копировать</button>':''}
     </div>
     <div class="scan-row-actions">
       ${!existing&&delegate?'<button class="g" data-delegate="'+esc(delegate[0])+'">Менеджеру</button>':''}
       ${existing?'<button class="g" data-gotolead="'+esc(existing.id)+'">В CRM ↗</button>':'<button class="b" data-scanadd="'+id+'">+ В лиды</button>'}
       <button class="g" data-scanverify="${id}">${scanReview(row)==='no-site'?'✓ Проверено':'Проверить сайт'}</button>
       <div class="r-line">${src?'<a class="scan-maplink" target="_blank" rel="noopener noreferrer" href="'+esc(src)+'">'+(src.startsWith('https://www.wikidata.org/')?'Wikidata':row.external?'Источник':row.id.startsWith('ov/')?'Overture':'OSM')+icon('ArrowUpRight',14)+'</a>':''}
        <button class="g r-icon r-seen" data-mark="${id}" title="${seen?'Просмотрено '+date(seen)+' · сбросить':'Отметить просмотренным'}" aria-label="${seen?'Сбросить просмотр':'Отметить просмотренным'}" aria-pressed="${!!seen}">${icon(seen?'EyeOff':'Eye')}</button>
       </div>
     </div></article>`;
  }
  function confidence(row){
    const details=[];
    if(row.addr)details.push('адрес указан');
    if(row.point)details.push('есть точка на карте');
    if(row.sources?.length>1)details.push('несколько источников');
    if(scanReview(row)==='no-site')details.push('сайт проверен вручную');
    if(row.estimated)details.push('город определён приблизительно');
    const level=row.estimated?'Уточни город':row.sources?.length>1?'Сверено по адресу':row.addr&&row.point?'Адрес и точка':row.addr?'Указан адрес':'Уточни адрес';
    return {label:level,why:details.join(' · ')||'Недостаточно данных'};
  }
  function bulkState(){
    const amount=selected.size;
    $('#pickedCount').textContent=amount?'Выбрано '+fmtN(amount):'Выбрать страницу';
    $('#pickPage').checked=currentPage.length>0&&currentPage.every(r=>selected.has(r.id));
    $('#pickPage').indeterminate=!$('#pickPage').checked&&currentPage.some(r=>selected.has(r.id));
    $('#pickAll').hidden=!visible.length||amount===visible.length||currentPage.length===visible.length;
    $('#pickAll').textContent='Все '+fmtN(visible.length);
    $('#unpick').hidden=!amount;
    $('#pickCRM').disabled=!amount;
    $('#pickSeen').hidden=!amount;
    $('#saveFolder').disabled=!visible.length;
    $('#saveFolder').textContent=amount?'В подборку':'Сохранить подборку';
    $('#scanExport').textContent=amount?'↓ CSV · '+fmtN(amount):'↓ CSV';
    $('#searchBulk').hidden=!visible.length;
    for(const el of $$('#scanResults [data-select-row]'))el.checked=selected.has(el.dataset.selectRow);
  }
  function render(){
    if(scanCurrent!==observed){selected.clear();observed=scanCurrent;}
    $('#ownersOnly').disabled=!!scanCurrent?.ownerView;
    if(scanCurrent?.ownerView)$('#ownersOnly').checked=true;
    const f=getFilters();
    visible=results();
    const hidden=Object.values(scanReviews).filter(v=>v==='site'||v==='closed').length;
    $('#hiddenLocal').hidden=!hidden;
    $('#hiddenLocal').textContent='Скрытые компании · '+hidden;
    if(selected.size){
      const ids=new Set(visible.map(r=>r.id));
      for(const id of selected)if(!ids.has(id))selected.delete(id);
    }
    mapResults(visible);
    const total=scanCurrent?.rows.length||0;
    $('#scanTotal').textContent=scanCurrent?fmtN(new Set(visible.flatMap(r=>Object.values(r.contacts).flat())).size):'—';
    $('#scanNoSite').textContent=scanCurrent?fmtN(visible.length):'—';
    $('#scanReach').textContent=scanCurrent?fmtN(visible.filter(hasContacts).length):'—';
    $('#scanSaved').textContent=scanCurrent?fmtN(visible.filter(saved).length):'—';
    $('#scanSubtitle').textContent=scanCurrent?
      [scanCurrent.niche,scanCurrent.city,scanCurrent.source,scanCurrent.partial?'только центр':'',scanCurrent.truncated?'есть лимит':'',fmtN(visible.length)+' из '+fmtN(total)].filter(Boolean).join(' · '):'Ожидаем первый запрос';
    $('#scanExport').disabled=!visible.length;
    $('#ownerWarning').hidden=!f.ownersOnly;
    const counter=$('#ownerChannelCounts');
    if(counter&&f.ownersOnly){
      const verified=visible.flatMap(r=>Radar.people.proofs(r)),all=new Set(verified.map(p=>p.url));
      const declared=new Set(verified.filter(p=>p.public).map(p=>p.url));
      counter.innerHTML='<div class="r-line">'+['tg','vk','wa'].map(k=>'<span class="r-badge">'+scanNames[k]+' · '+fmtN(new Set(verified.filter(p=>p.kind===k).map(p=>p.url)).size)+'</span>').join('')+
        '</div><div class="r-help">В этой выдаче по описанию профиля · '+fmtN(declared.size)+'　По личной проверке · '+fmtN(all.size-declared.size)+'</div>';
    }
    const pages=Math.max(1,Math.ceil(visible.length/SCAN_PAGE));
    scanPage=Math.max(0,Math.min(scanPage,pages-1));
    currentPage=visible.slice(scanPage*SCAN_PAGE,(scanPage+1)*SCAN_PAGE);
    const empty=!scanCurrent?'Выбери нишу и город или открой все ниши по каналу.':f.ownersOnly?'Для этого запроса нет прямых ссылок с действующей отметкой роли. Общие аккаунты исключены.':'Проверь фильтры, выбери другую нишу или город.';
    $('#scanResults').innerHTML=visible.length?currentPage.map(rowDetails).join(''):`<div class="scan-empty"><b>${scanCurrent?'Нет совпадений':'Начни с первого поиска'}</b>${empty}</div>`;
    $('#scanPages').innerHTML=pages>1?`<button class="g" data-scanpage="-1" aria-label="Предыдущая страница" ${!scanPage?'disabled':''}>←</button><span>Страница ${scanPage+1} из ${pages}</span><button class="g" data-scanpage="1" aria-label="Следующая страница" ${scanPage>=pages-1?'disabled':''}>→</button>`:'';
    bulkState();
    renderHistory();
  }

  function picked(fallback=false){
    return results().filter(r=>fallback&&!selected.size||selected.has(r.id));
  }
  function exportRows(){
    const body=picked(true).map(r=>[r.name,r.city||scanCurrent.city,r.niche||scanCurrent.niche,(r.building?'Здание · ':'')+(r.addr||''),
      ...['tg','wa','vk','phone','email'].map(k=>(r.contacts[k]||[]).join(' ')),scanRowSources(r).join(' '),scanSiteLabel(r),
      Radar.people.note(r)||'Роль не установлена',confidence(r).label,r.estimated?'Да':'Нет',r.snapshot||'',
      date(viewedAt(r)),date(reviewedAt(r)),Object.values(r.contacts).flat().filter(isNew).join(' '),
      recordDate(r),relevantDate(r),directory?.opened?.[r.id]||'',directory?.providers?.[r.id]||(r.external?'Импорт':'OpenStreetMap')]);
    if(!body.length)return toast('Список пуст. Проверь фильтры.');
    const header=['Компания','Город','Ниша','Адрес','Telegram','WhatsApp','VK','Телефон','Email','Источник','Статус сайта','Проверка роли','Данные адреса','Приблизительный город','Выгрузка','Просмотр','Проверка сайта','Новые контакты','Дата записи','Последнее подтверждение или изменение','Дата открытия','Поставщик данных'];
    downloadFile('radar-scan-'+today()+'.csv',Radar.csv([header,...body]),'text/csv;charset=utf-8');
  }
  function reviewedAt(r){return Math.max(0,...keysFor(r).map(k=>Number(reviewTimes[k])||0));}
  let reviewTimes={};
  function stampReview(row,status){
    for(const id of keysFor(row)){if(status)reviewTimes[id]=Date.now();else delete reviewTimes[id];}
    LS.set('radar-check-times',reviewTimes);
  }
  function resetReviews(){reviewTimes={};LS.set('radar-check-times',{});}
  function fromRow(row){
    const city=row.city||scanCurrent.city, sources=scanRowSources(row).filter(Radar.safeURL);
    const origin=row.sourceUrl?.startsWith('https://www.wikidata.org/')?'Wikidata':row.external?'Публичная карточка':row.id.startsWith('ov/')?'Overture Maps':'OpenStreetMap';
    return norm({id:Radar.uid(),name:row.name,city,addr:row.addr,source:origin+' · '+city,sources,catalogIds:keysFor(row),
      niche:row.niche||scanCurrent.niche,contact:orderedLinks(row).flatMap(([,a])=>a).join(', '),
      siteCheck:scanReview(row),siteChecked:reviewedAt(row),proofs:Radar.people.proofs(row),
      note:[scanSiteLabel(row)+'.',recordLine(row),row.building?'Здание':'',row.addr,sources.join(' '),Radar.people.note(row)].filter(Boolean).join(' '),
      st:'new',created:Date.now()});
  }
  async function addRows(rows,batch=false,assign=false){
    if(Radar.team&&!Radar.team.canAdd())return toast('Эта CRM доступна только для чтения');
    if(Radar.store.inTeam()&&rows.length>250)return toast('Выбери до 250 компаний для одной операции в общей базе');
    if(!rows.length)return;
    const additions=[],accepted=[],known=new Set(),sourceIds=new Set(),entities=new Set();
    prepare();
    for(const row of rows){
      if(saved(row)||keysFor(row).some(id=>sourceIds.has(id)))continue;
      const l=fromRow(row),links=leadKeys(l),key=identity(row,row.city||scanCurrent.city);
      if(links.some(u=>known.has(u)||index.contacts.has(u))||key&&entities.has(key))continue;
      if(key)entities.add(key);
      for(const u of links)known.add(u);
      for(const id of keysFor(row))sourceIds.add(id);
      if(assign)l.assignee=Radar.team.assignees().find(([id])=>id===assign)?.[0]||"";
      additions.push(l);accepted.push(row);
      log(l,'Добавлено из поиска · '+l.source);
    }
    const duplicate=rows.length-additions.length;
    if(!additions.length)return toast('Уже есть в CRM или совпадают контакты');
    const commit=async()=>{
      if(Radar.store?.bulkInsert){
        if(!await Radar.store.bulkInsert(additions))return;
      }else{
        leads=additions.concat(leads);
        if(!saveLeads())return;
      }
      const at=Date.now(),marks=accepted.flatMap(keysFor).map(id=>({id,at}));
      for(const item of marks)viewed.set(item.id,item.at);
      try{await Radar.db?.viewed.bulkPut(marks);}catch{toast('Не удалось запомнить просмотр');}
      selected.clear();
      renderLeads();scanRender();
      toast('Добавлено в CRM · '+fmtN(additions.length)+(duplicate?' · пропущено повторов '+fmtN(duplicate):''));
    };
    if(!batch)return commit();
    const version=savedLeadData;
    const dialog=modal('Добавить в CRM',`<p>Новых карточек · <b>${fmtN(additions.length)}</b>. Пропущено совпадений по контактам или источнику · ${fmtN(duplicate)}.</p>
      <p class="r-help">Сохранятся только каналы из текущей выдачи. Сообщения клиентам не отправляются.</p>
      <div class="r-notice" role="status"></div><div class="r-actions"><button class="b" data-confirm>Добавить ${fmtN(additions.length)}</button><button class="g" data-close>Отмена</button></div>`);
    dialog.querySelector('[data-confirm]').onclick=async e=>{
      if(version!==savedLeadData){dialog.close();return toast('База изменилась. Выбери компании ещё раз.');}
      e.target.disabled=true;
      dialog.close();await commit();
    };
  }
  function multiResult(niche,cities){
    if(!directions.includes(niche)||!Array.isArray(cities))return null;
    const clean=[...new Set(cities.map(c=>resolveCity(c)).filter(Boolean))].slice(0,50);
    if(!clean.length)return null;
    const ids=new Set(),rows=[];
    for(const city of clean){
      for(const row of bundledResult(niche,city)?.rows||[]){
        if(ids.has(row.id))continue;
        ids.add(row.id);rows.push({...row,city,niche});
      }
    }
    return {niche,cities:clean,city:clean.length>3?clean.slice(0,2).join(' + ')+' и ещё '+(clean.length-2):clean.join(' + '),
      at:Date.now(),packed:true,version:57,rows,total:rows.length,source:'Несколько городов'};
  }
  function runMulti(niche,cities){
    const h=multiResult(niche,cities);
    if(!h)return toast('Проверь нишу и названия городов');
    scanSetFields(niche,h.city);
    showBundle(h);
  }
  function storeFavorites(){
    LS.set('radar-favorite-towns',[...favorites]);
    renderFavorites();
  }
  function renderFavorites(){
    $('#favoriteTowns').innerHTML=[...favorites].slice(0,8).map(c=>`<button class="g" data-town="${esc(c)}">${icon('Star',14)} ${esc(c)}</button>`).join('');
    $('#favoriteTowns').hidden=!favorites.size;
    $('#showFolders').innerHTML=icon('FolderOpen')+' Подборки'+(folders.size?' · '+folders.size:'');
  }
  async function cityPicker(){
    await catalogReady;
    if(!directory)return toast('Каталог пока недоступен');
    const current=resolveCity($('#scanCity').value);
    const chosen=new Set(scanCurrent?.cities&&scanCurrent.city===$('#scanCity').value?scanCurrent.cities:current?[current]:[]);
    const dlg=modal('Выбор городов',`<div class="r-stack">
      <label class="r-field">Направление<select id="chooseNiche">${directions.map(n=>'<option '+(n===$('#scanNiche').value?'selected':'')+'>'+esc(n)+'</option>').join('')}</select></label>
      <div><input type="search" class="r-input" aria-label="Поиск города" id="cityQuery" placeholder="Например, Казань">
      <div class="r-quiet">Звезда добавляет город в избранное. Число справа показывает карточки с контактами до фильтрации.</div></div>
      <div class="r-line" id="cityChosen"></div>
      <div class="r-line"><button class="g" id="pickFavorites">${icon('Star',15)} Всё избранное</button><button class="g" id="cityClear">Очистить</button></div>
      <div class="r-listbox" id="cityOptions"></div><div class="r-notice" role="status"></div>
      <div class="r-line"><button class="b" id="cityApply">Найти</button><button class="g" data-close>Готово без поиска</button></div></div>`);
    const field=dlg.querySelector('#cityQuery'), niche=dlg.querySelector('#chooseNiche');
    function list(){
      const q=scanNorm(field.value);
      const opts=[...favorites,...(citiesByNiche.get(niche.value)||[]).map(([c])=>c),...cityLabels.values()];
      let towns=[...new Set(opts)].filter(c=>!q||scanNorm(c).includes(q)).slice(0,65);
      if(q&&!towns.length)towns=(citySearch?.search(q,{limit:8})||[]).map(x=>cityLabels.get(x.item)).filter(Boolean);
      dlg.querySelector('#cityOptions').innerHTML=towns.map(c=>`<div class="r-city"><label class="r-check"><input type="checkbox" data-choose="${esc(c)}" ${chosen.has(c)?'checked':''}>${esc(c)}</label>
        <span class="r-quiet">${fmtN(cityStats.get(c)?.get(niche.value)||0)}</span>
        <button class="g r-icon" aria-label="Избранное · ${esc(c)}" aria-pressed="${favorites.has(c)}" data-star="${esc(c)}">${icon('Star')}</button></div>`).join('')||'<p class="r-help">Город не найден</p>';
      counts();
    }
    function counts(){
      dlg.querySelector('#cityChosen').innerHTML=[...chosen].map(c=>`<button class="g" data-takeout="${esc(c)}">${esc(c)} ×</button>`).join('');
      dlg.querySelector('#cityApply').textContent='Найти · городов '+chosen.size;
      dlg.querySelector('#cityApply').disabled=!chosen.size;
      dlg.querySelector('#pickFavorites').disabled=!favorites.size;
    }
    field.oninput=list;niche.onchange=list;
    dlg.addEventListener('change',e=>{
      const c=e.target.dataset.choose;if(!c)return;
      if(e.target.checked&&chosen.size>=50){e.target.checked=false;return Radar.notice('За один запрос можно выбрать до 50 городов.');}
      if(e.target.checked)chosen.add(c);else chosen.delete(c);
      counts();
    });
    dlg.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const {star,takeout}=b.dataset;
      if(star){
        if(favorites.has(star))favorites.delete(star);else favorites.add(star);
        b.setAttribute('aria-pressed',favorites.has(star));
        storeFavorites();counts();return;
      }
      if(takeout){chosen.delete(takeout);list();}
      if(b.id==='cityClear'){chosen.clear();list();}
      if(b.id==='pickFavorites'){for(const c of favorites)if(chosen.size<50)chosen.add(c);list();}
      if(b.id==='cityApply'){
        dlg.close();runMulti(niche.value,[...chosen]);
      }
    });
    list();
  }

  function newFolder(){
    const rows=picked(true);
    if(!rows.length)return;
    const h=scanCurrent;
    const dlg=modal('Сохранить подборку',`<form id="folderForm" class="r-stack">
      <label class="r-field">Название<input required maxlength="90" value="${esc((h.niche+' · '+h.city).slice(0,90))}"></label>
      <p class="r-help">${fmtN(rows.length)} карточек · ${selected.size?'только выбранные':'по текущим фильтрам'}. Сохраняются видимые каналы на этом устройстве. После обновления каталога исчезнувшие ссылки будут скрыты.</p>
      <div class="r-notice" role="status"></div>
      <div class="r-line"><button class="b">Сохранить</button><button type="button" class="g" data-close>Отмена</button></div></form>`);
    dlg.querySelector('input').select();
    dlg.querySelector('form').onsubmit=async e=>{
      e.preventDefault();
      const name=dlg.querySelector('input').value.trim();
      if(!name)return Radar.notice('Дай подборке название');
      const item={id:Radar.uid(),name,updated:Date.now(),owners:getFilters().ownersOnly,
        rows:rows.map(r=>({...r,city:r.city||h.city,niche:r.niche||h.niche}))};
      if(!await Radar.put('folders',item))return Radar.notice('Хранилище недоступно. Скачай CSV.');
      folders.set(item.id,item);renderFavorites();dlg.close();
      toast('Подборка сохранена');
    };
  }
  function reconcile(rows){
    const osm=new Map();
    const ids=new Set(rows.filter(r=>r.snapshot&&!r.external).flatMap(keysFor));
    if(ids.size&&directory){
      for(const [city,[dt,groups]] of Object.entries(directory.cities)){
        for(const [kind,b] of Object.entries(groups)){
          for(const record of b[5]){
            if(!ids.has(record[0])||hiddenOSM.has(record[0]))continue;
            const r=unpackRow(record,shortDate(directory.newDates[record[0]]||b[6]||dt));
            osm.set(r.id,{...r,city,kind});
          }
        }
      }
    }
    const clean=[];
    for(const row of rows){
      if(!row.name||!row.city||!row.contacts||!usable(row))continue;
      let present=null;
      if(row.snapshot&&!row.external){
        const fresh=keysFor(row).map(id=>osm.get(id)).filter(r=>r&&scanNorm(r.name)===scanNorm(row.name)&&scanNorm(r.city)===scanNorm(row.city));
        if(!fresh.length)continue;
        present=new Set(fresh.flatMap(r=>Object.values(r.contacts).flat()));
      }
      const contacts={tg:[],wa:[],vk:[]};
      for(const k of ['tg','wa','vk','phone','email']){
        if(Array.isArray(row.contacts[k]))contacts[k]=row.contacts[k].filter(u=>typeof u==='string'&&
          (!present||present.has(u))&&(directKind(u)===k||Object.hasOwn(scanNames,k)&&scanContact(k,u)===u));
      }
      if(hasContacts(row)&&!hasContacts({contacts}))continue;
      clean.push({...row,contacts});
    }
    return clean;
  }
  async function openFolder(item){
    await catalogReady;
    clearFilters();
    $('#ownersOnly').checked=!!item.owners;
    const rows=reconcile(item.rows);
    scanSetCurrent({at:item.updated,niche:item.name,city:'Подборка',ownerView:!!item.owners,
      source:'Сохранено '+date(item.updated),rows,total:rows.length,folder:item.id});
    scanStatus('В подборке '+fmtN(item.rows.length)+'. Актуальных карточек до фильтров · '+fmtN(rows.length)+'.','ok');
    $('#scanSubtitle').scrollIntoView({block:'center'});
  }
  function showFolders(){
    const dlg=modal('Мои подборки','<div id="folderList" class="r-stack"></div>');
    function draw(){
      dlg.querySelector('#folderList').innerHTML=[...folders.values()].sort((a,b)=>b.updated-a.updated).map(item=>`
        <div class="r-hint"><b>${esc(item.name)}</b>
          <p class="r-quiet">${date(item.updated)} · ${fmtN(item.rows.length)} карточек ${item.owners?'· только с указанием роли':''}</p>
          <div class="r-actions"><button class="b" data-folder="${esc(item.id)}">Открыть</button><button class="g" data-rename="${esc(item.id)}">Переименовать</button>
          <button class="g r-icon r-danger" aria-label="Удалить подборку" data-drop="${esc(item.id)}">${icon('Trash2')}</button></div></div>`).join('')||
        '<div class="r-empty"><b>Подборок пока нет</b>Найди компании и нажми «Сохранить подборку». Можно выбрать отдельные карточки.</div>';
    }
    dlg.addEventListener('click',async e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const {folder,drop,rename}=b.dataset, item=folders.get(folder||drop||rename);
      if(!item)return;
      if(folder){dlg.close();await openFolder(item);}
      if(drop&&confirm('Удалить подборку «'+item.name+'»? Лиды останутся в CRM.')){
        if(await Radar.remove('folders',drop)){folders.delete(drop);renderFavorites();draw();}
      }
      if(rename){
        const name=prompt('Новое название',item.name)?.trim().slice(0,90);
        if(name&&await Radar.put('folders',{...item,name})){item.name=name;draw();}
      }
    });
    draw();
  }
  function onClick(e){
    if(!scanCurrent)return;
    const b=e.target.closest('button,a');
    if(!b)return;
    const {proof,scanverify,scanadd,mark:seen,gotolead}=b.dataset;
    if(gotolead){goTab('l');return openLeadForEditing(gotolead);}
    const id=proof||scanverify||scanadd||seen||b.closest('[data-result]')?.dataset.result;
    if(!id)return;
    const row=getRow(id);
    if(!row)return;
    if(proof)return Radar.people.show(row);
    if(scanverify)return scanSetReview(scanverify);
    if(b.dataset.delegate)return addRows([row],false,b.dataset.delegate);
    if(scanadd)return addRows([row]);
    if(seen){mark(row,!viewedAt(row));scanRender();return;}
    if(b.tagName==='A'){
      mark(row);
      // Do not remove the row before the browser follows the link.
      if($('#hideViewed').checked)setTimeout(()=>scanRender(),80);
      else{
        const button=b.closest('article')?.querySelector('[data-mark]');
        if(button){button.setAttribute('aria-pressed','true');button.title='Сбросить просмотр';button.innerHTML=icon('EyeOff');}
      }
    }
  }
  function details(){
    if(!directory)return;
    const stats=catalogWindow();
    const change=stats.changes, kinds={tg:'Telegram',vk:'VK',wa:'WhatsApp',phone:'Телефон',email:'Почта'};
    modal('О каталоге',`<div class="r-stack">
      <div><h3>Карточки с контактами за год · ${fmtN(stats.contacts)}</h3>
      <p class="r-quiet">Населённых пунктов · ${fmtN(stats.covered)}. Направлений · ${directions.length}. На ${shortDate(stats.asOf)}.</p>
      <p>Ветклиники · ${fmtN(stats.vet.contacts)} с контактами. В отдельную категорию входят клиники и веткабинеты.</p></div>
      <div class="r-grid">${Object.entries(kinds).map(([k,name])=>`<div class="r-hint"><b>${name} · ${fmtN(stats.uniqueChannels[k])}</b><div class="r-quiet">+${fmtN(change?.byChannel[k])} новых при обновлении</div></div>`).join('')}</div>
      <p>Добавлено карточек с контактами · ${fmtN(change?.gained)}. Выбыло · ${fmtN(change?.lost)}. Одинаковые номера и ссылки считаются один раз.</p>
      <h3>Как проверяем</h3><div class="r-help">Из встроенной базы исключаем записи старше года, закрытые точки, сайты и лендинги в источниках, корпоративную почту и совпадения с такими карточками по контактам или названию рядом. Сайт может быть указан в другом месте. Перед обращением нажми «Проверить сайт».</div>
      <div class="r-help">В строгой выдаче учитываем правки OSM, даты проверки на месте и свежие посты. Для Overture также ищем появление записи или изменение контактов по сравнению с октябрём и ноябрём. В режиме «До года» учитываем и дату поставщика, которая может быть массовой.</div>
      <div class="r-help">Новая запись в источнике не означает, что компания недавно открылась. Для этого есть отдельный фильтр по дате открытия. Метка «≈» означает, что город определён приблизительно.</div>
      <div class="r-help">OpenStreetMap · ${fmtN(stats.bySource.osm)} карточек с контактами · ${stats.regions} региональных файлов за ${shortDate(stats.refreshStart)} – ${shortDate(stats.refreshEnd)}.<br>Overture Maps · ${fmtN(stats.bySource.places)} карточек с контактами · выгрузка ${shortDate(directory.placesSource.release)}.</div>
      <a class="r-link" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© Участники OpenStreetMap · ODbL 1.0 ↗</a>
      <a class="r-link" href="./licenses/places.txt" target="_blank" rel="noopener noreferrer">Overture Maps · правообладатели и лицензии ↗</a></div>`);
  }
  async function init(){
    reviewTimes=LS.get('radar-check-times',{})||{};
    const fav=LS.get('radar-favorite-towns',[]);
    if(Array.isArray(fav))for(const city of fav)if(typeof city==='string')favorites.add(city);
    $('#findVets').innerHTML=icon('PawPrint',16)+' Ветклиники';
    $('#chooseCities').innerHTML=icon('MapPinned')+' Несколько городов';
    $('#ownerDirectory').innerHTML=icon('BadgeCheck')+' Только владельцы';
    $('#chooseCities').onclick=cityPicker;
    $('#showFolders').onclick=showFolders;
    $('#saveFolder').onclick=newFolder;
    $('#catalogStats').onclick=details;
    $('#favoriteTowns').onclick=e=>{
      const city=e.target.closest('button')?.dataset.town;
      if(!city||scanAbort)return;
      scanSetFields($('#scanNiche').value,city);
      if($('#scanNiche').value)scanLookup();else $('#scanNiche').focus();
    };
    $('#clearFilters').onclick=()=>{clearFilters();if(scanCurrent?.ownerView){scanSetCurrent(null);scanStatus('Выбери нишу и город для нового поиска.');}else scanRender();};
    $('#scanResults').onclick=onClick;
    $('#scanResults').onchange=e=>{
      const id=e.target.dataset.selectRow;
      if(!id)return;
      if(e.target.checked)selected.add(id);else selected.delete(id);
      bulkState();
    };
    $('#pickPage').onchange=e=>{for(const r of currentPage){if(e.target.checked)selected.add(r.id);else selected.delete(r.id);}bulkState();};
    $('#pickAll').onclick=()=>{for(const r of visible)selected.add(r.id);bulkState();};
    $('#unpick').onclick=()=>{selected.clear();bulkState();};
    $('#pickCRM').onclick=()=>addRows(picked(),true);
    $('#pickSeen').onclick=async()=>{
      const rows=picked(),at=Date.now();
      const entries=rows.flatMap(keysFor).map(id=>({id,at}));
      for(const item of entries)viewed.set(item.id,item.at);
      try{await Radar.db?.viewed.bulkPut(entries);}catch{toast('Не удалось запомнить просмотр');}
      selected.clear();scanRender();
    };
    $('#resetViews').onclick=async()=>{
      if(!viewed.size)return toast('Пока нет просмотренных карточек');
      if(!confirm('Сбросить отметки о просмотре? Проверки сайтов и владельцев сохранятся.'))return;
      try{await Radar.db?.viewed.clear();viewed.clear();scanRender();}catch{toast('Не удалось очистить просмотры');}
    };
    const [seen,items]=await Promise.all([Radar.load('viewed'),Radar.load('folders')]);
    for(const v of seen)viewed.set(v.id,v.at);
    for(const f of items)if(Array.isArray(f.rows))folders.set(f.id,f);
    renderFavorites();
  }
  return {init,render,results,saved,project,mark,viewedAt,selected,reviewedAt,stampReview,resetReviews,
    exportRows,clearFilters,restoreFilters,getFilters,getRow,runMulti,multiResult,leadKeys,contactKey,
    openFolder,showFolders,folders,cityPicker,confidence,fromRow,details,catalogWindow,inWindow};
})();
