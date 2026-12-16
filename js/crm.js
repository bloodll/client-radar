'use strict';
Radar.crm=(()=>{
  const {icon,modal,date}=Radar;
  const picked=new Set(),pageSize=40;
  const reasons=['Дорого','Уже есть сайт','Выбрали другого','Нет потребности','Не сейчас','Нет ответа','Ошибочный контакт','Просьба не писать','Другое'];
  let page=0,all=[],lastQuery='',ready=false,focusId='';
  let draggers=[],agendaDate='',sortLimit={};
  const canEdit=l=>!Radar.store.inTeam()||!!Radar.team?.canEdit(l);
  const allowAssign=()=>!Radar.store.inTeam()||!!Radar.team?.canAssign();
  const blocked=l=>!!l.noContact||l.reason==='Просьба не писать';
  function assignment(l){
    return Radar.store.inTeam()?Radar.team?.display(l.assignee)||'':l.manager;
  }
  function sales(l){
    return (l.st==='deal'?[{id:'first',at:l.wonAt||l.created,value:l.value,label:'Основной заказ'}]:[]).concat(l.orders||[]);
  }
  function events(l){
    const t=l.st;
    return {contacted:!!(l.contactedAt||l.repliedAt||['sent','reply','talk','deal'].includes(t)),
      replied:!!l.repliedAt||['reply','talk','deal'].includes(t),won:t==='deal',dead:t==='dead'};
  }
  function leadProofs(l){
    if(!l.proofs?.length)return [];
    const current={name:l.name,city:l.city,ids:l.catalogIds,contacts:{tg:[],wa:[],vk:[]}};
    for(const k of Radar.search.leadKeys(l)){
      const kind=Radar.people.direct(k);if(kind)current.contacts[kind].push(k);
    }
    const records=Radar.people.proofs(current);
    return records.filter(x=>l.proofs.some(p=>x.id===p.id&&x.url===p.url));
  }
  function priority(l){
    const why=[];
    const inc=(n,s)=>{if(n)why.push([n,s]);};
    if(blocked(l)||l.st==='dead'||l.st==='deal')return {value:0,why:[[0,blocked(l)?'Контакт запрещён':'Закрытая карточка']]};
    inc(l.contact.trim()?12:0,'канал связи');
    inc(l.city&&l.niche?6:0,'указаны город и ниша');
    inc(leadProofs(l).length?14:0,'актуальная проверка владельца');
    inc(l.siteCheck==='no-site'&&!l.site?14:0,'ручная проверка сайта');
    inc(Math.min(12,l.probs.filter(k=>k!=='nosite').length*4),'отмеченные проблемы сайта');
    inc(l.value?5:0,'оценка бюджета');
    inc(l.st==='talk'?31:l.st==='reply'?25:l.st==='sent'?5:0,'этап общения');
    inc(isDue(l)?14:l.fu?5:0,'запланированное действие');
    inc(l.favorite?6:0,'избранное');
    const value=Math.min(100,why.reduce((s,[v])=>s+v,0));
    return {value,why};
  }
  function explain(l){
    const {value,why}=priority(l);
    return '<strong>'+value+' из 100</strong>. '+(why.map(([n,s])=>(n?'+'+n+' ':'')+s).join(' · ')||'Добавь данные для оценки.')+
      '<br>Помогает выбрать порядок работы. Не оценивает вероятность сделки. Максимум 100 баллов.';
  }
  function next(l){
    if(blocked(l))return 'Клиент просил не связываться. Обращения и напоминания отключены.';
    if(l.st==='dead')return 'Сохранить итог и причину отказа. Закрытая карточка не попадает в очередь.';
    if(l.task)return l.task;
    if(l.st==='deal')return 'Зафиксировать результат. Повторный заказ можно добавить в этой же карточке.';
    if(!l.contact)return 'Найти опубликованный деловой контакт и записать источник.';
    if(l.st==='talk')return 'Согласовать объём работ, сроки и следующий созвон.';
    if(l.st==='reply')return 'Уточнить задачу и понять, кто принимает решение.';
    if(l.st==='sent')return l.fu?'Проверить ответ '+new Date(l.fu+'T12:00:00').toLocaleDateString('ru-RU')+'.':'Назначить дату проверки ответа.';
    if(!l.site&&!l.siteCheck)return 'Проверить наличие действующего сайта и роль собеседника.';
    if(l.site)return 'Открыть сайт и проверить, как клиент может оставить заявку.';
    return 'Уточнить, как сейчас принимают заявки и кому можно адресовать предложение.';
  }
  function preflight(l,next){
    if(!canEdit(l)){toast('Нет прав на изменение этой карточки');return false;}
    if(blocked(l)&&['sent','reply','talk'].includes(next)){toast('В карточке стоит просьба не писать');return false;}
    return true;
  }
  function stage(l,to,reason=''){
    if(!Object.hasOwn(ST,to)||l.st===to)return false;
    const old=l.st,at=Date.now();
    l.st=to;
    if(['sent','reply','talk','deal'].includes(to)&&!l.contactedAt)l.contactedAt=at;
    if(['reply','talk','deal'].includes(to)&&!l.repliedAt)l.repliedAt=at;
    if(['sent','reply','talk'].includes(to)&&!l.fu)l.fu=after(to==='sent'?3:2);
    if(['deal','dead'].includes(to)){l.fu='';l.task='';}
    l.wonAt=to==='deal'?at:0;
    l.lostAt=to==='dead'?at:0;
    l.reason=to==='dead'?reason:'';
    if(reason==='Просьба не писать')l.noContact=true;
    log(l,ST[old]+' → '+ST[to]+(l.reason?' · '+l.reason:''),'stage',to);
    return true;
  }
  async function change(l,to){
    if(!l||!Object.hasOwn(ST,to)||l.st===to||!preflight(l,to)){renderLeads();return false;}
    if(to==='dead'){bulkDialog([l],'stage',to);return true;}
    if(l.st==='deal'&&!confirm('Убрать основную сделку из выручки и вернуть карточку в работу?')){
      renderLeads();return false;
    }
    stage(l,to);
    if(!await saveLeads())return false;
    renderLeads();toast('Этап · '+ST[to]);return true;
  }
  const opts=(pairs,chosen)=>pairs.map(([value,label])=>`<option value="${esc(value)}" ${value===chosen?'selected':''}>${esc(label)}</option>`).join('');
  function managerField(l={}){
    if(Radar.store.inTeam()){
      const list=Radar.team?.assignees()||[];
      return `<label class="r-field">Ответственный<select data-f="assignee" ${allowAssign()?'':'disabled'}>${opts([['','Без назначения'],...list],l.assignee||'')}</select></label>`;
    }
    return `<label class="r-field">Менеджер<input data-f="manager" list="managerNames" maxlength="120" placeholder="Например, Анна" value="${esc(l.manager||'')}"></label>`;
  }
  function reasonField(reason=''){
    const items=[...new Set(['',...reasons,reason])];
    return `<label class="r-field">Причина отказа<select data-f="reason">${opts(items.map(r=>[r,r||'Не указана']),reason)}</select></label>`;
  }
  function field(key,title,value='',type='text',extra=''){
    return `<label class="r-field">${esc(title)}<input data-f="${key}" type="${type}" value="${esc(value)}" ${extra}></label>`;
  }
  function history(l,max=200){
    return l.history.slice(0,max).map(h=>`<li><span class="r-quiet">${esc(dtt(h.t))}${h.author?' · '+esc(h.author):''}</span><div>${esc(h.v)}</div></li>`).join('')||'<li>Пока нет записей</li>';
  }
  function details(l){
    const id=esc(l.id);
    const writable=canEdit(l);
    return `<div class="r-detail">
       <div><h3>Карточка клиента</h3>
        <fieldset ${writable?'':'disabled'} class="r-grid">
         ${field('name','Компания',l.name,'text','required maxlength="600"')}
         ${field('niche','Направление',l.niche)}
         ${field('city','Город',l.city)}${field('addr','Адрес',l.addr)}
         ${field('contact','Деловые контакты',l.contact)}
         ${field('site','Сайт',l.site)}
         ${field('source','Источник',l.source)}
         ${field('value',l.st==='deal'?'Сумма сделки, ₽':'Оценка проекта, ₽',l.value||'','number','min="0" max="10000000000000" step="0.01"')}
         ${managerField(l)}
         ${field('fu','Дата следующего шага',l.fu,'date')}
         ${field('task','Следующий шаг',l.task,'text','maxlength="500"')}
         ${field('tags','Метки через запятую',l.tags.join(', '))}
         <label class="r-field">Сайт проверен<select data-f="siteCheck">${opts([['','Пока не проверял'],['no-site','Не нашёл сайт'],['site','Нашёл сайт']],l.siteCheck)}</select></label>
         ${l.st==='dead'?reasonField(l.reason):l.st==='deal'?field('wonAt','Дата сделки',dstr(new Date(l.wonAt||l.created)),'date','max="'+today()+'"'):''}
         <label class="r-check"><input type="checkbox" data-f="noContact" ${blocked(l)?'checked':''}>Не связываться</label>
         <label class="r-field r-full">Заметка<textarea data-f="note" rows="4" maxlength="100000">${esc(l.note)}</textarea></label>
         <div class="r-full"><strong>Что проверено на сайте</strong><div class="chips">${Object.keys(PROBS).map(k=>`<label class="${l.probs.includes(k)?'on':''}"><input type="checkbox" data-p="${k}" ${l.probs.includes(k)?'checked':''}>${esc(PROBS[k][0])}</label>`).join('')}</div></div>
        </fieldset>
        <div class="r-actions">${writable?`<button class="b" data-a="save" data-id="${id}">Сохранить</button>`:''}
          <button class="g" data-a="more" data-id="${id}">Свернуть</button></div>
        <div class="r-line">${l.sources.map((s,i)=>`<a href="${esc(s)}" class="r-link" rel="noopener noreferrer" target="_blank">Источник ${i+1} ${icon('ArrowUpRight',14)}</a>`).join('')}</div>
       </div>
       <div><h3>История и действия</h3>
         <p class="r-help">${esc(next(l))}</p>
         ${writable&&!blocked(l)&&!['deal','dead'].includes(l.st)?`<div class="r-line">${[1,3,7,14,0].map(n=>`<button class="g" data-a="plan" data-id="${id}" data-n="${n}">${n?'+'+n+' дн.':'Сбросить'}</button>`).join('')}</div>`:''}
         ${writable?`<div class="r-line r-comment"><input class="r-input" data-h maxlength="4000" placeholder="Результат разговора или комментарий" aria-label="Комментарий">
           <button class="g" data-a="hadd" data-id="${id}">Записать</button></div>`:''}
         <ul class="r-activity">${history(l)}</ul>
         <details class="r-score"><summary>Приоритет · ${leadScore(l)} из 100</summary><p class="r-help">${explain(l)}</p></details>
         ${l.proofs.length?`<div class="r-quiet">${leadProofs(l).length?'Роль владельца отмечена. Срок и источник смотри в истории проверки.':'Нужна повторная проверка роли на этом устройстве.'}</div>`:''}
         ${l.st==='deal'||l.orders.length?`<div class="r-hint"><b>Заказы · ${fmtN(sales(l).reduce((s,o)=>s+o.value,0))} ₽</b>
          ${sales(l).map(o=>`<div class="r-line"><span>${date(o.at)} · ${esc(o.label)} · ${fmtN(o.value)} ₽</span>${o.id!=='first'&&writable?`<button class="r-linkbtn" data-cancelorder="${esc(o.id)}" aria-label="Отменить повторный заказ">${icon('X',15)}</button>`:''}</div>`).join('')}
          ${l.st==='deal'&&writable?`<button class="g" data-order="${id}">+ Повторная продажа</button>`:''}</div>`:''}
         <div class="r-actions">
          <button class="g" data-a="check" data-id="${id}">Анализ сайта</button>
          <button class="g" data-a="contacts" data-id="${id}">Поиск контактов</button>
          <button class="g" data-a="ps" data-id="${id}">PageSpeed</button>
          ${writable?`<button class="g" data-a="audit" data-id="${id}">Внести аудит</button>`:''}
          ${allowAssign()?`<button class="g r-danger" data-a="del" data-id="${id}">Удалить</button>`:''}
         </div>
        </div></div>`;
  }
  function links(l){
    if(blocked(l))return '<span class="r-badge r-warning">Не связываться</span>';
    const list=new Map();
    for(const u of Radar.search.leadKeys(l)){
      const k=directKind(u)||scanSocialType(new URL(u));
      if(k)list.set(u,scanNames[k]||u.split(':')[1]);
    }
    for(const u of l.contact.match(/https?:\/\/[^\s,;]+/g)||[]){
      const url=Radar.safeURL(u);
      if(url&&!scanSocialType(new URL(url)))list.set(url,dom(url));
    }
    const site=l.site&&Radar.safeURL(siteUrl(l.site));
    if(site)list.set(site,dom(site));
    return [...list].map(([u,label])=>`<a class="a-btn" href="${esc(u)}" ${u.startsWith('http')?'target="_blank" rel="noopener noreferrer"':''}>${icon(u.startsWith('tel:')?'Phone':u.startsWith('mailto:')?'Mail':'ArrowUpRight',15)} ${esc(label)}</a>`).join('');
  }
  function card(l){
    const id=esc(l.id),open=openSet.has(String(l.id)),due=isDue(l),hot=leadScore(l)>=65;
    const title=[l.city,l.niche,assignment(l)].filter(Boolean).join(' · ');
    const badges=[...(l.tags||[])].slice(0,5).map(t=>'<span class="r-badge">'+esc(t)+'</span>').join('');
    const editable=canEdit(l);
    return `<article class="card lead r-lead" data-lead="${id}">
     <div class="r-leadtop">
      <label class="r-check"><input type="checkbox" data-leadpick="${id}" aria-label="Выбрать ${esc(l.name)}" ${picked.has(l.id)?'checked':''}></label>
      <button class="g r-icon r-fav" data-starlead="${id}" aria-pressed="${l.favorite}" aria-label="Избранное" ${!editable?'disabled':''}>${icon('Star')}</button>
      <div class="r-leadcopy"><b class="lead-title">${esc(l.name||'Без названия')}</b>
       <div class="r-quiet">${esc(title||l.source||l.contact||'Уточни данные компании')}</div></div>
      ${l.value?`<div class="r-figure">${fmtN(l.value)} ₽<small>${l.st==='deal'?'сумма сделки':'оценка'}</small></div>`:''}
      <select class="r-stage" data-st="${id}" aria-label="Статус ${esc(l.name)}" ${!editable?'disabled':''}>${opts(Object.entries(ST),l.st)}</select>
     </div>
     <div class="r-line r-markers">${due?'<span class="r-badge r-warning">Пора выполнить задачу</span>':''}
       ${hot?'<span class="r-badge">Приоритет · '+leadScore(l)+'</span>':''}
       ${leadProofs(l).length?'<span class="r-badge r-success">Есть источник роли</span>':''}
       ${l.siteCheck==='no-site'&&!l.site?'<span class="r-badge">Сайт не найден</span>':''}
       ${l.fu&&!blocked(l)?'<span class="r-quiet">'+icon('CalendarDays',14)+' '+esc(new Date(l.fu+'T12:00:00').toLocaleDateString('ru-RU'))+'</span>':''}
       ${badges}</div>
      ${(l.task||l.note)?'<p class="r-excerpt">'+esc(l.task||l.note)+'</p>':''}
      <div class="r-actions">${links(l)}
        ${!blocked(l)?`<button class="g" data-a="pitch" data-id="${id}">${icon('Mail',15)} Сообщение</button>`:''}
        <button class="g" data-assist="${id}">${icon('Sparkles',16)} Помощник</button>
        <button class="g" data-a="more" data-id="${id}" aria-expanded="${open}">${open?'Свернуть':'Подробнее'} ${icon(open?'ChevronUp':'ChevronDown',16)}</button>
      </div>
      <div class="det${open?'':' hide'}" data-det="${id}">${open?details(l):''}</div></article>`;
  }
  async function saveDetails(l,el){
    if(!l||!canEdit(l)||!el)return;
    const g=k=>el.querySelector('[data-f="'+k+'"]')?.value.trim();
    const name=g('name');
    if(!name)return toast('Нужно название');
    if(g('site')&&!Radar.safeURL(siteUrl(g('site'))))return toast('Проверь адрес сайта');
    if(g('wonAt')&&g('wonAt')>today())return toast('Дата сделки ещё не наступила');
    if(g('value')&&(+g('value')<0||+g('value')>1e13))return toast('Проверь сумму');
    const before=JSON.stringify(l);
    const copy={...l,name};
    for(const k of ['city','addr','contact','site','niche','source','note','fu','value','tags','manager','assignee','task','siteCheck','reason']){
      if(g(k)!=null)copy[k]=g(k);
    }
    if(g('wonAt')&&g('wonAt')!==dstr(new Date(l.wonAt||l.created)))copy.wonAt=new Date(g('wonAt')+'T12:00:00').getTime();
    if(copy.site)copy.siteCheck='site';
    if(l.siteCheck!==copy.siteCheck)copy.siteChecked=copy.siteCheck?Date.now():0;
    copy.probs=[...el.querySelectorAll('[data-p]:checked')].map(i=>i.dataset.p);
    copy.tags=copy.tags.split(',');
    copy.noContact=el.querySelector('[data-f=noContact]').checked||copy.reason==='Просьба не писать';
    if(copy.noContact)copy.fu='';
    const updated=norm(copy);
    if(!blocked(updated)&&blocked(l)&&!confirm('Возобновить контакт только при наличии согласия клиента?'))return;
    if(l.contact!==updated.contact||l.site!==updated.site){
      const duplicate=findDup(updated,l.id);
      if(duplicate&&!confirm('Есть совпадение с «'+duplicate.name+'». Сохранить изменения?'))return;
    }
    if(before!==JSON.stringify(updated)){
      const fields=[['name','название'],['city','город'],['contact','контакт'],['manager','менеджер'],['assignee','назначение'],['value','сумма'],['fu','дата'],['noContact','разрешение на связь'],['site','сайт'],['reason','причина'],['note','заметка']];
      const changed=fields.filter(([k])=>l[k]!==updated[k]).map(([,label])=>label);
      Object.assign(l,updated);log(l,'Карточка изменена'+(changed.length?' · '+changed.join(', '):''));
    }
    if(!await saveLeads())return;
    renderLeads();toast('Изменения сохранены');
  }

  function bulkDialog(rows,action='stage',initial=''){
    const eligible=rows.filter(l=>canEdit(l));
    if(!eligible.length)return toast('Выбери доступные для изменения карточки');
    const before=savedLeadData;
    const dlg=modal(rows.length===1?'Изменить · '+rows[0].name:'Групповое изменение',`<form class="r-stack">
       <div class="r-help">К изменению · ${fmtN(eligible.length)}. Без прав на изменение · ${rows.length-eligible.length}.</div>
       <label class="r-field">Действие<select id="bulkMode">${opts([['stage','Изменить статус'],['plan','Назначить задачу'],['tag','Добавить метку'],['block','Не связываться'],...(allowAssign()?[['manager','Назначить менеджера']]:[])],action)}</select></label>
       <div class="r-stack" id="bulkFields"></div><div class="r-notice" role="status"></div>
       <div class="r-line"><button class="b" data-bulk-save>Применить</button><button type="button" class="g" data-close>Отмена</button></div></form>`);
    const mode=dlg.querySelector('#bulkMode'),fields=dlg.querySelector('#bulkFields');
    let applied=false;
    const input=k=>dlg.querySelector('[data-f="'+k+'"]');
    function show(){
      const to=input('st')?.value||initial||'sent';
      fields.innerHTML=mode.value==='stage'?`<label class="r-field">Новый этап<select data-f="st">${opts(Object.entries(ST),to)}</select></label>
        ${to==='dead'?reasonField():''}
        ${to==='deal'?'<div class="r-hint">Оценки проектов станут суммами сделок. Проверь их перед сохранением.</div>':''}
        ${to!=='deal'&&eligible.some(l=>l.st==='deal')?'<div class="r-hint">Основные закрытые сделки будут сняты с учёта выручки.</div>':''}`:
        mode.value==='plan'?field('fu','Дата',after(1),'date','required')+field('task','Следующий шаг','','text','maxlength="500" required'):
        mode.value==='tag'?field('tag','Новая метка','','text','maxlength="60" required'):
        mode.value==='manager'?managerField():'<div class="r-hint">Ссылки на контакт и напоминания для выбранных клиентов будут отключены.</div>';
    }
    show();mode.onchange=show;
    fields.onchange=e=>{if(e.target.dataset.f==='st')show();};
    dlg.addEventListener('close',()=>{if(!applied)renderLeads();});
    dlg.querySelector('form').onsubmit=async e=>{
      e.preventDefault();
      if(before!==savedLeadData)return Radar.notice('Данные уже изменились. Открой карточки заново.');
      const v=k=>input(k)?.value.trim()||'';
      if(mode.value==='stage'&&eligible.some(l=>blocked(l)&&['sent','reply','talk'].includes(v('st'))))return Radar.notice('Среди выбранных есть клиент с запретом на контакт.');
      if(mode.value==='plan'&&(!v('task')||eligible.some(l=>blocked(l)||['dead','deal'].includes(l.st))))return Radar.notice('Задачу можно назначить только для активных контактов. Проверь выбор и текст задачи.');
      if(mode.value==='tag'&&!v('tag'))return Radar.notice('Добавь текст метки.');
      let count=0;
      for(const l of eligible){
        const old=JSON.stringify(l);
        switch(mode.value){
          case 'stage':stage(l,v('st'),v('reason'));break;
          case 'plan':l.fu=v('fu');l.task=v('task');log(l,'Задача · '+l.task+' · '+l.fu);break;
          case 'tag':if(!l.tags.includes(v('tag'))){l.tags.push(v('tag'));log(l,'Добавлена метка · '+v('tag'));}break;
          case 'manager':
            if(Radar.store.inTeam())l.assignee=v('assignee');else l.manager=v('manager');
            log(l,assignment(l)?'Назначен менеджер · '+assignment(l):'Исполнитель снят');break;
          case 'block':l.noContact=true;l.fu='';log(l,'Больше не связываться');break;
        }
        if(JSON.stringify(l)!==old)count++;
      }
      dlg.querySelector('[data-bulk-save]').disabled=true;
      if(!await saveLeads({snapshot:true,why:'До группового изменения'})){dlg.close();return;}
      picked.clear();applied=true;dlg.close();renderLeads();toast('Обновлено карточек · '+count);
    };
  }
  function newOrder(l){
    if(!canEdit(l)||l.st!=='deal')return;
    const version=savedLeadData;
    const dlg=modal('Повторная продажа · '+l.name,`<form class="r-stack">
      ${field('label','Что заказали','','text','required maxlength="250"')}
      ${field('value','Сумма, ₽','','number','min="0.01" step="0.01" max="10000000000000" required')}
      ${field('when','Дата',today(),'date','max="'+today()+'" required')}
      <div class="r-notice" role="status"></div><div class="r-line"><button class="b">Добавить заказ</button><button type="button" class="g" data-close>Отмена</button></div></form>`);
    dlg.querySelector('form').onsubmit=async e=>{
      e.preventDefault();if(savedLeadData!==version)return Radar.notice('Карточка изменилась.');
      const val=k=>dlg.querySelector('[data-f="'+k+'"]').value.trim();
      if(!val('label'))return;
      const order={id:Radar.uid(),label:val('label'),value:+val('value'),at:new Date(val('when')+'T12:00:00').getTime()};
      if(val('when')<dstr(new Date(l.wonAt||l.created)))return Radar.notice('Дата раньше основной сделки. Проверь обе даты.');
      l.orders.push(order);log(l,'Повторная продажа · '+order.label+' · '+fmtN(order.value)+' ₽','order');
      dlg.querySelector('.b').disabled=true;
      if(!await saveLeads()){dlg.close();return;}
      dlg.close();renderLeads();toast('Повторная продажа добавлена');
    };
  }
  function tasks(){
    const active=leads.filter(l=>l.fu&&!blocked(l)&&!['deal','dead'].includes(l.st)).sort((a,b)=>a.fu.localeCompare(b.fu)||leadScore(b)-leadScore(a));
    const dlg=modal('Мои задачи',`<div class="r-stack">
      <div class="r-line"><input class="r-input" aria-label="Задачи за день" type="date" id="agendaDate" value="${esc(agendaDate)}">
      <button class="g" data-day="${today()}">Сегодня</button><button class="g" data-day="${after(1)}">Завтра</button><button class="g" data-day="">Все</button></div>
      <div id="agendaRows" class="r-stack"></div></div>`);
    const field=dlg.querySelector('#agendaDate');
    function display(){
      const chosen=active.filter(l=>!agendaDate||l.fu===agendaDate);
      dlg.querySelector('#agendaRows').innerHTML=chosen.length?'<div class="r-quiet">Всего задач · '+fmtN(chosen.length)+(chosen.length>120?' · показаны первые 120':'')+'</div>'+
        chosen.slice(0,120).map(l=>`<div class="r-hint"><b>${esc(l.name)}</b> <span class="r-quiet">${esc(assignment(l))}</span>
          <div class="r-help">${esc(l.task||next(l))}</div><div class="r-line">
          <span class="r-badge ${isDue(l)?'r-warning':''}">${new Date(l.fu+'T12:00:00').toLocaleDateString('ru-RU')}</span>
          <button class="g" data-jump="${esc(l.id)}">Открыть</button>
          ${canEdit(l)?`<button class="g" data-tomorrow="${esc(l.id)}">На завтра</button><button class="b" data-done="${esc(l.id)}">Готово</button>`:''}</div></div>`).join(''):
        '<div class="r-empty"><b>Задач нет</b>Укажи следующий шаг и дату в карточке клиента</div>';
    }
    field.onchange=()=>{agendaDate=field.value;display();};
    dlg.addEventListener('click',async e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const {day,jump,tomorrow,done}=b.dataset;
      if(day!=null){field.value=agendaDate=day;display();return;}
      if(jump){dlg.close();openLeadForEditing(jump);return;}
      const l=findLead(tomorrow||done);
      if(!l||!canEdit(l))return;
      if(tomorrow){l.fu=after(1);log(l,'Задача перенесена на '+l.fu);}
      if(done){log(l,'Выполнено · '+(l.task||'Задача на '+l.fu),'task');l.fu='';l.task='';}
      if(!await saveLeads()){dlg.close();return;}
      if(done)active.splice(active.indexOf(l),1);
      display();renderLeads();
    });
    display();
  }
  function resetList(id=''){
    picked.clear();lastQuery='';page=0;focusId=String(id||'');
    for(const k of ['#q','#leadTown','#leadManager','#leadTag'])if($(k))$(k).value='';
    $('#flt').value='all';
  }
  function updateOptions(el,values,label){
    const value=el.value;
    const list=[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
    el.innerHTML=opts([['',label],...list.map(s=>[s,s])],value);
    if(list.includes(value))el.value=value;
  }
  function apply(rows){
    if(!ready)return rows.slice(0,pageSize);
    const town=$('#leadTown'),manager=$('#leadManager'),tag=$('#leadTag');
    updateOptions(town,leads.map(l=>l.city),'Все города');updateOptions(manager,leads.map(assignment),'Все менеджеры');
    updateOptions(tag,leads.flatMap(l=>l.tags),'Все метки');
    $('#managerNames').innerHTML=[...new Set(leads.map(l=>l.manager).filter(Boolean))].slice(0,300).map(m=>'<option value="'+esc(m)+'"></option>').join('');
    const query=JSON.stringify([town.value,manager.value,tag.value,$('#q').value,$('#flt').value,$('#srt').value]);
    if(query!==lastQuery){picked.clear();page=0;lastQuery=query;}
    all=rows.filter(l=>(!town.value||l.city===town.value)&&(!manager.value||assignment(l)===manager.value)&&(!tag.value||l.tags.includes(tag.value)));
    if(focusId){page=Math.max(0,Math.floor(all.findIndex(l=>l.id===focusId)/pageSize));focusId='';}
    const pages=Math.ceil(all.length/pageSize);
    page=Math.max(0,Math.min(page,pages-1));
    const ids=new Set(all.map(l=>l.id));
    for(const id of picked)if(!ids.has(id))picked.delete(id);
    $('#crmCount').textContent=fmtN(all.length)+' из '+fmtN(leads.length);
    $('#crmPages').innerHTML=pages>1?`<button class="g" data-cpage="-1" ${!page?'disabled':''}>← Назад</button><span>${page+1} из ${pages}</span>
      <button class="g" data-cpage="1" ${page>=pages-1?'disabled':''}>Дальше →</button>`:'';
    selection();
    return all.slice(page*pageSize,(page+1)*pageSize);
  }
  function selection(){
    if(!ready)return;
    const slice=all.slice(page*pageSize,(page+1)*pageSize);
    const pagePick=$('#leadPage');
    pagePick.checked=slice.length>0&&slice.every(l=>picked.has(l.id));
    pagePick.indeterminate=!pagePick.checked&&slice.some(l=>picked.has(l.id));
    for(const cb of $$('[data-leadpick]'))cb.checked=picked.has(cb.dataset.leadpick);
    $('#leadPickCount').textContent=picked.size?'Выбрано '+fmtN(picked.size):'На странице';
    $('#leadPickAll').hidden=all.length<=pageSize||picked.size===all.length;
    $('#leadUnpick').hidden=!picked.size;
    $('#leadBulk').disabled=!picked.size;
    $('#leadBatch').hidden=!all.length;
  }

  function boardRows(cards,stage){
    const limit=sortLimit[stage]||25;
    const picked=cards.find(l=>l.id===selectedLeadId);
    const slice=cards.slice(0,limit);
    if(picked&&!slice.includes(picked))slice.unshift(picked);
    return '<div class="r-lane">'+(slice.map(boardCard).join('')||'<div class="board-empty">Нет лидов на этом этапе</div>')+'</div>'+
      (cards.length>slice.length?'<button class="g r-more" data-more-stage="'+esc(stage)+'">Показать ещё · '+fmtN(cards.length-slice.length)+'</button>':'');
  }
  function drag(){
    for(const d of draggers){try{d.destroy();}catch{}}
    draggers=[];
    if(!ready||!window.Sortable)return;
    for(const node of $$('.r-lane')){
      draggers.push(Sortable.create(node,{group:'sales',animation:150,sort:false,delay:260,delayOnTouchOnly:true,touchStartThreshold:6,
        fallbackTolerance:6,draggable:'[data-draglead]',ghostClass:'r-ghost',forceFallback:true,fallbackOnBody:true,scroll:true,
        onMove:e=>canEdit(findLead(e.dragged.dataset.draglead)),
        onEnd:e=>{
          const id=e.item.dataset.draglead,to=e.to.closest('[data-stage]')?.dataset.stage,l=findLead(id);
          if(!to||!l||to===l.st)return;
          selectedLeadId=id;renderDashboard();change(l,to);
        }
      }));
    }
    const l=findLead(selectedLeadId);
    if(l){
      const section=$('#selectedPanel .spot-buttons');
      if(section){
        if(blocked(l)||l.st==='dead')section.querySelectorAll('[data-spot="pitch"],[data-spot="plan"]').forEach(b=>b.hidden=true);
        const b=document.createElement('button');b.className='g';b.dataset.assist=l.id;b.innerHTML=icon('Sparkles')+' Помощник';section.append(b);
      }
    }
    $('#taskCount').textContent=fmtN(leads.filter(isDue).length);
  }
  function duplicate(row,skip=''){
    const site=dom(row.site),nm=scanNorm(row.name),city=scanNorm(row.city);
    const candidates=Radar.search.leadKeys(row);
    return leads.find(l=>l.id!==skip&&(
      (site&&site===dom(l.site))||nm&&scanNorm(l.name)===nm&&(!city||!l.city||scanNorm(l.city)===city)&&(!l.addr||!row.addr||scanAddrNorm(l.addr)===scanAddrNorm(row.addr))||
      candidates.length&&Radar.search.leadKeys(l).some(k=>candidates.includes(k))
    ));
  }
  function init(){
    $('#crmTools').innerHTML=`<div class="r-head">
      <div><h3>Моя база клиентов</h3><span class="r-quiet" id="crmCount"></span></div>
      <div class="r-line"><button class="g" data-agenda>${icon('CalendarDays')} Задачи</button>
       <button class="g" id="backupCenter">${icon('DatabaseBackup')} Копии</button>
       <button class="g" id="crmImport">${icon('Upload')} Импорт</button></div></div>
     <div class="r-line r-leadfilters">
       <select class="r-input" aria-label="Город" id="leadTown"></select>
       <select class="r-input" aria-label="Менеджер" id="leadManager"></select>
       <select class="r-input" aria-label="Метка" id="leadTag"></select>
       <button id="clearLeadFilters" class="r-linkbtn">Сбросить</button>
     </div>
     <div class="r-line r-bulk" id="leadBatch">
      <label class="r-check"><input id="leadPage" type="checkbox"><span id="leadPickCount">На странице</span></label>
      <button class="r-linkbtn" id="leadPickAll">Выбрать все</button><button class="r-linkbtn" id="leadUnpick">Снять выбор</button>
      <button class="b" id="leadBulk" disabled>${icon('ListChecks')} Изменить выбранные</button>
     </div><datalist id="managerNames"></datalist>`;
    for(const k of ['leadTown','leadManager','leadTag'])$('#'+k).onchange=renderLeads;
    $('#clearLeadFilters').onclick=()=>{resetList();renderLeads();};
    $('#leadPickAll').onclick=()=>{for(const l of all)picked.add(l.id);selection();};
    $('#leadUnpick').onclick=()=>{picked.clear();selection();};
    $('#leadPage').onchange=e=>{
      for(const row of all.slice(page*pageSize,(page+1)*pageSize))if(e.target.checked)picked.add(row.id);else picked.delete(row.id);
      selection();
    };
    $('#leadBulk').onclick=()=>bulkDialog(leads.filter(l=>picked.has(l.id)));
    $('#list').addEventListener('change',e=>{
      const id=e.target.dataset.leadpick;
      if(id){if(e.target.checked)picked.add(id);else picked.delete(id);selection();}
    });
    $('#list').addEventListener('input',e=>{
      const container=e.target.closest('.det');if(container)container.dataset.dirty='1';
    });
    $('#list').addEventListener('keydown',e=>{
      if(e.key==='Enter'&&e.target.hasAttribute('data-h'))e.target.closest('.r-comment').querySelector('button').click();
    });
    $('#list').addEventListener('click',async e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const {starlead,order,cancelorder}=b.dataset;
      const l=findLead(b.closest('[data-lead]')?.dataset.lead);
      if(!l||!canEdit(l))return;
      if(starlead){l.favorite=!l.favorite;log(l,l.favorite?'В избранном':'Убрано из избранного');if(await saveLeads())renderLeads();}
      if(order)newOrder(l);
      if(cancelorder&&confirm('Убрать повторную продажу из истории заказов и выручки?')){
        l.orders=l.orders.filter(o=>o.id!==cancelorder);log(l,'Повторная продажа отменена');
        if(await saveLeads({snapshot:true,why:'До удаления заказа'}))renderLeads();
      }
    });
    $('#crmPages').onclick=e=>{
      const b=e.target.closest('[data-cpage]');if(!b)return;page+=Number(b.dataset.cpage);renderLeads();
      $('#crmTools').scrollIntoView({block:'start'});
    };
    document.addEventListener('click',e=>{
      if(e.target.closest('[data-agenda]'))tasks();
      const stage=e.target.closest('[data-more-stage]')?.dataset.moreStage;
      if(stage){sortLimit[stage]=(sortLimit[stage]||25)+50;renderDashboard();}
    });
    $('#backupCenter').onclick=Radar.store.center;
    $('#crmImport').onclick=()=>{if(!Radar.store.inTeam())$('#impFile').click();else toast('Для импорта перейди в личную CRM');};
    $('#flt').append(new Option('Избранное','favorite'),new Option('Не связываться','blocked'),new Option('Без исполнителя','unassigned'));
    ready=true;renderLeads();
  }
  return {init,resetList,selected:picked,apply,card,details,saveDetails,priority,explain,events,links,duplicate,stage,change,bulkDialog,boardRows,drag,leadProofs,
    assignment,canEdit,allowAssign,blocked,sales,next,tasks,newOrder,history};
})();
