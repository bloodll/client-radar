/* Shared workspaces use the private installation only. No account data, keys
   or private deployment URLs are distributed through GitHub Pages. */
'use strict';
Radar.team=(()=>{
  const {icon,modal,emit}=Radar;
  const enabled=!!document.querySelector('meta[name="radar-private"][content="yes"]');
  const roles={owner:'Владелец',manager:'Менеджер',viewer:'Наблюдатель'};
  let account=null,active=null,last=0,stale='',busy=false,reading=false,generation=0;
  let invite='',issue='',rejected=null;
  const privateMode=()=>enabled&&Radar.store.inTeam();
  const canEdit=l=>privateMode()&&!!l&&(active?.role==='owner'||active?.role==='manager'&&l.assignee===account?.user?.id);
  const canAssign=()=>privateMode()&&active?.role==='owner';
  const canAdd=()=>!privateMode()||['owner','manager'].includes(active?.role);
  const workspaceId=()=>active?active.team+'-'+account.user.id:'';
  const author=()=>privateMode()?account?.user?.name||'Участник':'Я';
  function display(id){
    if(!id)return '';
    const p=active?.members?.find(x=>x.id===id);
    return p?p.name+(active.members.some(x=>x.id!==id&&x.name===p.name)?' · '+id.slice(0,5):''):'Без назначения';
  }
  const assignees=()=>(active?.members||[]).filter(p=>p.role!=='viewer').map(p=>[p.id,display(p.id)]);
  const stamp=t=>new Date(t).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const api=async(op,options={})=>{
    if(!enabled)throw Error('Для команды открой закрытую версию Радара.');
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),24000);
    try{
      const response=await fetch('/api/team',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
        signal:ctrl.signal,headers:{'Content-Type':'application/json','X-Radar-Request':'1'},body:JSON.stringify({op,...options})});
      if(!response.headers.get('Content-Type')?.includes('application/json'))throw Object.assign(Error('Войди через ChatGPT заново.'),{code:'identity'});
      const data=await response.json();
      if(!response.ok)throw Object.assign(Error(data.error||'Не удалось выполнить запрос.'),{code:data.code});
      return data;
    }catch(e){
      if(e.code&&typeof e.code==='string')throw e;
      throw Error('Нет соединения с сервером. Проверь интернет и обнови данные.');
    }finally{clearTimeout(timer);}
  };
  function indicator(){
    const el=$('#teamBar');
    if(!el)return;
    el.hidden=!active;
    const label=$('#workspaceLabel');
    if(label)label.textContent=active?'Команда · '+active.name:'Личное пространство';
    const bottom=$('.side-bottom span:last-child');
    if(bottom)bottom.textContent=active?'Общая CRM · сервер команды':'Данные хранятся в этом браузере';
    const pending=stale||issue;
    if(active)el.innerHTML=`<button class="r-linkbtn" data-workspace>${icon('UsersRound')} ${esc(active.name)} · ${roles[active.role]}</button>
      <span class="r-quiet" role="status">${esc(pending||('Синхронизация · '+stamp(last)))}</span>
      <div class="r-line">${rejected?'<button class="g" data-draft>Несохранённый текст</button>':''}
      ${active.members.length===2?'<button class="b" data-chat>Чат</button>':''}<button class="g" data-refresh>${icon('RefreshCw',15)} Обновить</button><button class="g" data-local>Личная CRM</button></div>`;
    el.classList.toggle('r-delayed',!!pending);
    for(const s of ['#quickAdd','#leadAddPanel','#add','#q-save','#scanConfirm','#searchBulk [data-add]']){
      const node=$(s);if(node)node.toggleAttribute('data-readonly',!canAdd());
    }
    const field=$('#f-manager')?.parentElement;if(field)field.hidden=!!active;
    for(const selector of ['#exp','#expJson','#rp-export','#reset','#impJson']){
      const b=$(selector);if(b)b.disabled=!!active&&(!canAssign()||['#impJson','#reset'].includes(selector));
    }
  }
  function publicInfo(){
    return `<article class="r-section r-stack" id="teamIntro">
      <div class="r-head"><h2>Личная CRM на этом устройстве</h2><span class="r-badge">${icon('LockKeyhole',15)} Локально</span></div>
      <p>Публичная версия Радара сохраняет клиентов в этом браузере. Здесь можно назначать ответственных, вести задачи и сравнивать результаты менеджеров.</p>
      <div class="r-line"><button class="b" data-personal>${icon('ContactRound')} Открыть лиды</button><button class="g" data-backup>${icon('DatabaseBackup')} Скачать копию</button></div>
      </article><div class="r-grid">
      <article class="r-section"><h3>Как открыть общую базу</h3><p>Перейди по личной ссылке закрытой версии от владельца. Войди через ChatGPT и прими одноразовое приглашение или создай свою команду.</p>
      <p class="r-quiet">Владелец управляет доступом, менеджеры видят назначенных им клиентов, наблюдатели читают общую базу.</p></article>
      <article class="r-section"><h3>Перенос выбранных клиентов</h3><p>Сохрани резервную копию JSON с паролем. В закрытой версии открой команду и выбери «Из файла». До подтверждения можно проверить список.</p>
      <p class="r-quiet">Для доступа к командным данным нужен отдельный закрытый адрес. Не публикуй файл с клиентами на GitHub.</p></article></div>`;
  }
  function summary(){
    const count=leads.length,assigned=leads.filter(l=>l.assignee).length;
    const rows=active.members.filter(m=>m.role!=='viewer'&&(active.role!=='manager'||m.id===account.user.id));
    if(active.role!=='manager'&&count!==assigned)rows.push({id:'',name:'Без назначения'});
    return `<article class="r-section"><div class="r-head"><h3>Распределение клиентов</h3><button class="g" data-reports>Аналитика</button></div>
      <p class="r-quiet">${count} доступно · ${assigned} назначено · ${leads.filter(isDue).length} задач на сегодня и раньше</p>
      <div class="r-roster">${rows.map(p=>{
        const mine=leads.filter(l=>l.assignee===p.id);
        const income=mine.reduce((sum,l)=>sum+Radar.crm.sales(l).reduce((a,v)=>a+v.value,0),0);
        return `<div class="r-head"><div><b>${esc(display(p.id)||p.name)}</b><p class="r-quiet">Клиентов · ${mine.length}　Сделок · ${mine.filter(l=>l.st==='deal').length}</p></div><b>${fmtN(Math.round(income))} ₽</b></div>`;
      }).join('')}</div>
      <div class="r-line"><button class="b" data-personal>${icon('ContactRound')} К клиентам</button>
       ${canAssign()?'<button class="g" data-file>Из файла</button><button class="g" data-backup>Скачать копию</button>':''}</div>
      ${canAssign()?'<p class="r-help">В «Лидах» выдели карточки и выбери массовое назначение ответственного.</p>':''}</article>`;
  }
  function roster(){
    if(!canAssign())return '';
    return `<div class="r-grid"><article class="r-section"><div class="r-head"><h3>Команда · ${active.members.length}</h3>
      ${active.members.length<2?'<button class="b" data-invite>Пригласить менеджера</button>':'<span class="r-badge">2 из 2</span>'}</div>
      <div class="r-roster">${active.members.map(p=>`<div class="r-head"><div><b>${esc(display(p.id))}</b><p class="r-quiet">${roles[p.role]} · с ${Radar.date(p.joined)}</p></div>
       ${p.role!=='owner'?`<button class="g" data-member="${esc(p.id)}">Убрать из команды</button>`:''}</div>`).join('')}</div>
       ${active.invites?.length?'<h3>Открытые приглашения</h3>':''}
       ${(active.invites||[]).map(i=>`<div class="r-head r-hint"><div>${roles[i.role]} · ${esc(i.id.slice(0,6))}<p class="r-quiet">До ${stamp(i.expires)}</p></div><button class="g" data-revoke="${esc(i.id)}">Отозвать</button></div>`).join('')}</article>
       <article class="r-section"><h3>Журнал команды</h3>
       <ul class="r-activity">${(active.activity||[]).map(a=>`<li><span class="r-quiet">${stamp(a.at)} · ${esc(a.author)}</span><div>${esc(a.summary)}</div></li>`).join('')}</ul>
       <p class="r-quiet">Последние 100 действий. Заметки и переписка доступны в карточках.</p></article></div>`;
  }
  function render(){
    const w=$('#w');indicator();
    if(!enabled){w.innerHTML=publicInfo();return;}
    const me=account?.user;
    w.innerHTML=`<article class="r-section r-stack" id="teamIntro">
       <div class="r-head"><h2>${esc(active?.name||'Общая CRM')}</h2><span class="r-badge">${icon('LockKeyhole')} ${active?roles[active.role]:'Закрытый доступ'}</span></div>
       ${account?`<div class="r-head"><div>${esc(me?.name||'Вход через ChatGPT')} <span class="r-quiet">${esc(account.email||'')}</span></div><a class="r-link" href="/signout-with-chatgpt" target="_top">Выйти</a></div>`:''}
       ${issue?`<div class="r-hint" role="alert">${esc(issue)} <button class="g" data-retry>Повторить</button></div>`:''}
       ${!account&&!issue?'<p role="status">Проверяю доступ…</p>':''}
       ${account&&!me?`<form id="teamRegister" class="r-stack"><p>Зарегистрируй профиль в этой CRM. Коллеги увидят твоё имя в карточках и комментариях.</p><label class="r-field">Имя для команды<input name="name" autocomplete="name" required maxlength="60" placeholder="Например, Анна"></label><div><button class="b">Создать профиль</button></div></form>`:''}
       ${invite&&me?'<div class="r-hint"><p>У тебя есть приглашение в команду. Личные клиенты останутся на этом устройстве.</p><button class="b" data-join>Принять приглашение</button> <button class="g" data-dismiss>Скрыть</button></div>':''}
       ${me?`<div class="r-line"><button class="g" data-create>${icon('Plus')} Создать команду</button><button class="g" data-token>Ввести приглашение</button>${active?'<button class="g" data-local>Личная CRM</button>':''}</div>
       ${!active?'<p class="r-help">Сейчас открыта личная CRM этого браузера. Выбери команду для синхронизации клиентов и задач. Перенос выполняется вручную.</p>':''}
       ${account.teams.filter(t=>t.id!==active?.team).map(t=>`<div class="r-head"><b>${esc(t.name)}</b><div class="r-line"><span class="r-quiet">${roles[t.role]}</span><button class="b" data-enter="${esc(t.id)}">Открыть команду</button></div></div>`).join('')}`:''}
       ${active?`<p class="r-help">${({owner:'Только владелец назначает исполнителей, управляет доступом, удаляет карточки и делает выгрузки.',manager:'Видны только назначенные тебе клиенты. Новые карточки автоматически закрепляются за тобой.',viewer:'Команда доступна для чтения. Редактирование и выгрузка отключены.'})[active.role]} Общие карточки синхронизируются при открытой вкладке. Поиск, черновики и личная CRM остаются в браузере.</p>`:''}
       </article>${active?summary()+roster():''}<input id="teamFile" type="file" accept=".csv,.json" hidden>`;
    w.querySelector('#teamRegister')?.addEventListener('submit',e=>{
      e.preventDefault();const name=new FormData(e.target).get('name');
      job(async()=>{account=await api('register',{name});render();});
    });
    $('#teamFile').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)job(()=>readFile(f));};
  }
  function alertUser(e){
    issue=e?.message||'Проверь данные и подключение.';
    if(document.querySelector('dialog[open] .r-notice'))Radar.notice(issue);else {render();toast(issue);}
    indicator();
  }
  async function job(fn){
    if(busy)return;
    busy=true;issue='';
    try{await fn();}catch(e){alertUser(e);}finally{busy=false;}
  }
  function auth(){return api('account').then(a=>{account=a;render();});}
  const editing=()=>!!document.querySelector('[data-dirty],dialog[open],#leadAddPanel[open],#spotHistory:focus,.det:focus-within');
  function clearForms(){
    for(const node of document.querySelectorAll('#leadAddPanel input,#leadAddPanel textarea,#qadd input,#qadd textarea,#q,#globalSearch,#chkText,#chkUrl,#cu,#cCity,#cName,#pitch')){
      if(node.type==='checkbox')node.checked=false;else node.value='';
    }
    $('#leadAddPanel').open=false;$('#qadd').classList.add('hide');
    $('#globalResults').replaceChildren();$('#globalResults').classList.add('hide');
    Radar.audit?.cancel();
    $('#chkResult').replaceChildren();chk={url:'',res:null};
    $('#pitchName').textContent='';$('#pitchTabs').replaceChildren();
    for(const s of ['#openMail','#openWa'])$(s).removeAttribute('href');
    for(const s of ['#flt','#leadManager','#leadTag','#leadTown'])if($(s))$(s).selectedIndex=0;
    for(const d of document.querySelectorAll('dialog[open]'))d.close();
    rejected=null;issue=stale='';
  }
  async function local(force=false){
    if(!active)return;
    if(!force&&editing()&&!confirm('Выйти из команды? Несохранённые поля будут сброшены.'))return;
    generation++;
    await Radar.store.flush();
    active=null;clearForms();
    await Radar.store.activateLocal();
    if(force)account=null;
    render();
  }
  async function fetchState(team,version){
    const first=await api('sync',{team,version});let cursor=first.cursor;
    while(cursor){
      const page=await api('sync',{team,cursor,cursorVersion:first.version});
      first.rows.push(...page.rows);cursor=page.cursor;
    }
    return first;
  }
  async function enter(team,manual=false){
    if(reading||Radar.store.pending)return;
    const switching=active?.team!==team,token=++generation;
    if((switching||manual)&&editing()&&!confirm('Обновить рабочее пространство? Несохранённые правки в форме будут потеряны.'))return;
    reading=true;
    try{
      const data=await fetchState(team,switching||manual?undefined:active.version);
      if(generation!==token||Radar.store.pending)return;
      last=Date.now();issue='';
      if(data.unchanged){indicator();return;}
      if(!manual&&!switching&&editing()&&data.role===active.role){
        stale='Команда обновилась. Сохрани текст и обнови данные.';indicator();return;
      }
      if(switching||active?.role!==data.role)clearForms();
      stale='';active=data;
      await Radar.store.activateTeam(data.rows.sort((a,b)=>b.created-a.created));
      delete active.rows;render();
      if(switching)toast('Команда · '+active.name);
    }catch(e){
      if(generation!==token)return;
      if(['identity','membership','unregistered'].includes(e.code)&&active?.team===team){
        await local(true);goTab('w');
      }
      if(!switching&&!manual&&active){issue=e.message;indicator();return;}
      throw e;
    }finally{reading=false;}
  }
  async function refresh(){
    if(!enabled)return;
    if(!active)return auth();
    const id=active.team;
    await enter(id,true);
    if(active)await auth();
  }
  async function follow(){
    if(!active||document.hidden||busy||reading||Radar.store.pending)return;
    try{await enter(active.team);}catch(e){alertUser(e);}
  }
  async function persist(data,options){
    if(!active||!canAdd()){toast('Эта CRM доступна только для чтения.');return false;}
    if(stale){toast('Сначала обнови командную CRM.');return false;}
    const team=active.team,prev=new Map(JSON.parse(savedLeadData).map(l=>[l.id,l]));
    const all=JSON.parse(data),changes=[];
    for(const l of all){
      const old=prev.get(l.id);
      if(!old||JSON.stringify(l)!==JSON.stringify(old))changes.push({id:l.id,revision:old?.revision||0,card:l});
      prev.delete(l.id);
    }
    for(const l of prev.values())changes.push({id:l.id,revision:l.revision,delete:true});
    if(!changes.length)return true;
    if(changes.length>250){toast('Для одной командной операции выбери максимум 250 клиентов.');return false;}
    generation++;
    const shell=document.querySelector('.app-shell');
    if(shell)shell.inert=true;
    try{
      const result=await api('save',{team,changes});
      const fresh=new Map(result.rows.map(l=>[l.id,Radar.store.normalize(l)]));
      for(const row of leads)if(fresh.has(row.id))Object.assign(row,fresh.get(row.id));
      savedLeadData=JSON.stringify(all.map(l=>fresh.get(l.id)||l));
      issue=stale='';last=Date.now();rejected=null;
      if(active.version===result.from){
        active.version=result.version;
        if(active.activity)active.activity.unshift({author:author(),at:last,summary:'Изменения в CRM · '+changes.length});
      }
      emit('saved',{options});render();return true;
    }catch(e){
      if(['membership','identity','unregistered'].includes(e.code)){
        setTimeout(()=>job(async()=>{await local(true);goTab('w');await auth();}),80);
      }else if(!['forbidden','duplicate','invalid','too_large'].includes(e.code)){
        stale='Запись не подтверждена сервером. Обнови данные.';
        rejected=changes.map(c=>c.card).filter(Boolean).map(c=>[c.name,c.task,c.note,c.history?.[0]?.v].filter(Boolean).join('\n')).join('\n\n').slice(0,100000);
      }
      issue=e.message;indicator();toast(issue);return false;
    }finally{if(shell)shell.inert=false;}
  }
  function form(title,fields,submit,handler){
    const d=modal(title,`<form class="r-stack">${fields}<div class="r-notice" role="status"></div>
      <div class="r-line"><button class="b" type="submit">${esc(submit)}</button><button type="button" class="g" data-close>Отмена</button></div></form>`);
    d.querySelector('form').onsubmit=e=>{
      e.preventDefault();const inputs=Object.fromEntries(new FormData(e.target));
      job(()=>handler(inputs,d));
    };
    return d;
  }
  async function join(input,d){
    const token=input.token.trim().split('#join=').at(-1);
    const data=await api('join',{token});d?.close();
    invite='';await auth();await enter(data.team);
  }
  function invitation(){
    form('Пригласить сотрудника',`<p>Сначала предоставь коллеге доступ к закрытому сайту в настройках Sites. Для команды нужна отдельная ссылка на 48 часов, привязанная к почте аккаунта ChatGPT.</p>
      <label class="r-field">Почта аккаунта<input name="email" type="email" required maxlength="320" autocomplete="off"></label><input name="role" type="hidden" value="manager">
      <p class="r-quiet">Новая ссылка отменяет прежнее приглашение. Радар не отправляет письма.</p>`,'Создать ссылку',async(input,d)=>{
        const result=await api('invite',{team:active.team,...input});
        d.close();
        const link=location.origin+location.pathname+'#join='+result.token;
        const show=modal('Одноразовое приглашение',`<div class="r-stack"><p>Для ${esc(input.email)} · ${roles[input.role]} · ${esc(result.invite.slice(0,6))}</p>
          <label class="r-field">Скопируй сейчас. Ссылка действует до ${stamp(result.expires)}<textarea rows="4" readonly>${esc(link)}</textarea></label>
          <div class="r-line"><button class="b" data-linkcopy>Скопировать ссылку</button><button class="g" data-close>Готово</button></div></div>`);
        show.querySelector('button[data-linkcopy]').onclick=async e=>{const b=e.currentTarget;b.textContent=await copyText(link)?'Скопировано':'Выдели адрес вручную';};
        show.addEventListener('close',()=>job(()=>enter(active.team,true)),{once:true});
      });
  }
  function manage(person){
    if(confirm('Закрыть доступ для '+display(person)+'? Клиенты останутся у тебя.'))job(async()=>{
      await api('remove',{team:active.team,version:active.version,person});await enter(active.team,true);
    });
  }
  function chat(){
    const team=active.team,peer=active.members.find(p=>p.id!==account.user.id)?.id;
    if(!peer)return;
    const d=modal('Чат · '+display(peer),`<form class="r-stack">
      <button type="button" class="g" data-earlier hidden>Ранее</button>
      <div role="log" style="overflow:auto;height:40dvh;overflow-wrap:anywhere"></div>
      <textarea class="r-input" maxlength="2000" rows="3" placeholder="Сообщение" aria-label="Сообщение" required></textarea>
      <div class="r-notice"></div><button class="b">Отправить</button></form>`);
    const box=d.querySelector('[role=log]'),input=d.querySelector('textarea'),older=d.querySelector('[data-earlier]');
    let pending=false,items=new Map();
    async function update(body,before){
      if(pending||active?.team!==team)return;
      pending=true;
      try{
        const {rows}=await api('chat',{team,peer,body,before});
        const bottom=box.scrollHeight-box.scrollTop-box.clientHeight<50,old=box.scrollHeight;
        for(const row of rows)items.set(row.n,row);
        if(before||!items.size||items.size===rows.length)older.hidden=rows.length<100;
        box.innerHTML=[...items.values()].sort((a,b)=>a.n-b.n).map(r=>`<div class="r-hint" style="white-space:pre-wrap;margin-${r.sender===peer?'right':'left'}:12%"><div class="r-quiet">${esc(display(r.sender))} · ${stamp(r.at)}</div>${esc(r.body)}</div>`).join('')||'Пока сообщений нет';
        if(before)box.scrollTop+=box.scrollHeight-old;else if(bottom||body)box.scrollTop=box.scrollHeight;
        if(body&&input.value===body)input.value='';
        d.querySelector('.r-notice').textContent='';
      }catch(e){d.querySelector('.r-notice').textContent=e.message;}
      finally{pending=false;}
    }
    older.onclick=()=>update(undefined,Math.min(...items.keys()));
    d.querySelector('form').onsubmit=e=>{e.preventDefault();if(input.value.trim())update(input.value);};
    const timer=setInterval(()=>{if(!document.hidden)update();},5000);
    d.addEventListener('close',()=>clearInterval(timer),{once:true});update();
  }
  async function readFile(file){
    if(!canAssign())return;
    if(file.size>35*1024*1024)throw Error('Максимальный размер файла 35 МБ.');
    const text=await file.text();let raw;
    try{raw=file.name.toLowerCase().endsWith('.csv')?Radar.store.csvRows(text):JSON.parse(text.replace(/^\uFEFF/,''));}
    catch(e){throw Error('Проверь формат JSON или CSV.');}
    if(raw?.format==='client-radar-aesgcm-1'){
      form('Открыть файл',`<label class="r-field">Пароль копии<input name="pw" type="password" autocomplete="off" required></label><p class="r-help">Файл расшифровывается в этом браузере.</p>`,'Проверить',async(input,d)=>{
        let plain;try{plain=await Radar.store.unseal(raw,input.pw);}catch{throw Error('Не удалось прочитать файл. Проверь пароль.');}
        d.close();preview(plain);
      });
    }else preview(raw);
  }
  function preview(data){
    const cards=Radar.store.clean(Array.isArray(data)?data:data?.leads);
    const plan=Radar.store.mergePlan(cards,leads,false);
    const ids=new Set(leads.map(l=>l.id)),all=plan.rows.filter(l=>!ids.has(l.id));
    if(!all.length)throw Error('Нет новых клиентов. Проверь дубли.');
    const stamp=savedLeadData,team=active.team;
    const d=modal('Перенос в «'+active.name+'»',`<div class="r-stack">
       <p>Новых карточек · ${all.length}. Пропущено совпадений · ${plan.dups.length}. В общую базу попадут только выбранные клиенты с деловыми полями, историей и заметками. Личные шаблоны, переписка помощника и подборки останутся на этом устройстве.</p>
       <label class="r-field">Найти клиента<input type="search" data-find></label>
       <div class="r-line"><button class="g" data-pick>Выбрать до 250</button><button class="g" data-clear>Снять выбор</button></div>
       <div class="r-pick-list"></div>
       <div class="r-line"><button class="g" data-prev>Назад</button><span data-page></span><button class="g" data-next>Дальше</button></div>
       <div class="r-notice"></div><button class="b" data-confirm-copy>Перенести</button></div>`);
    let list=all,page=0;const picked=new Set(),find=s=>d.querySelector(s),button=find('[data-confirm-copy]');
    function renderList(){
      const n=40;
      find('.r-pick-list').innerHTML=list.slice(page*n,page*n+n).map(l=>`<label class="r-check"><input type="checkbox" value="${esc(l.id)}" ${picked.has(l.id)?'checked':''}><span>${esc(l.name)} · ${esc(l.city||l.niche||'Город не указан')}</span></label>`).join('');
      find('[data-page]').textContent=(page+1)+' из '+Math.max(1,Math.ceil(list.length/n));
      find('[data-prev]').disabled=!page;find('[data-next]').disabled=(page+1)*n>=list.length;
      button.textContent='Перенести · '+picked.size;button.disabled=!picked.size;
    }
    find('[data-prev]').onclick=()=>{page--;renderList();};find('[data-next]').onclick=()=>{page++;renderList();};
    find('[data-find]').oninput=e=>{const q=e.target.value.toLowerCase();list=all.filter(l=>(l.name+' '+l.city+' '+l.niche).toLowerCase().includes(q));page=0;renderList();};
    find('[data-pick]').onclick=()=>{picked.clear();list.slice(0,250).forEach(l=>picked.add(l.id));renderList();};
    find('[data-clear]').onclick=()=>{picked.clear();renderList();};
    find('.r-pick-list').onchange=e=>{
      if(!e.target.checked)picked.delete(e.target.value);
      else if(picked.size<250)picked.add(e.target.value);else Radar.notice('За один раз можно перенести до 250 карточек.');
      renderList();
    };
    button.onclick=()=>job(async()=>{
      if(!canAssign()||active?.team!==team||stamp!==savedLeadData)throw Error('Команда уже изменилась. Выбери файл повторно.');
      const rows=all.filter(l=>picked.has(l.id)).map(c=>({...c,revision:0,assignee:'',manager:''}));
      if(!rows.length)return;
      if(await Radar.store.bulkInsert(rows)){d.close();renderLeads();render();toast('Перенесено · '+rows.length);}
      else Radar.notice(issue||'Не удалось сохранить выбранные карточки.');
    });
    renderList();
  }
  function click(e){
    const b=e.target.closest('button');
    if(!b)return;
    const x=b.dataset;
    if('backup' in x)return Radar.store.center();
    if('personal' in x)return goTab('l');
    if('reports' in x)return goTab('r');
    if('workspace' in x)return goTab('w');
    if(!enabled)return;
    if('enter' in x)return job(()=>enter(x.enter));
    if('chat' in x)return chat();
    if('refresh' in x||'retry' in x)return job(refresh);
    if('local' in x)return job(()=>local());
    if('draft' in x)return modal('Не удалось сохранить правки',`<p>Скопируй важный текст перед обновлением и сверь его с текущей версией карточки.</p><textarea class="r-input" readonly rows="9">${esc(rejected||'')}</textarea>`);
    if('create' in x)return form('Новая команда','<label class="r-field">Название команды<input name="name" maxlength="70" required placeholder="Студия"></label><p class="r-help">Новая команда откроется с пустой CRM.</p>','Создать команду',async(input,d)=>{
      const result=await api('create',input);d.close();await auth();await enter(result.team);
    });
    if('join' in x)return job(()=>join({token:invite}));
    if('dismiss' in x){invite='';render();return;}
    if('token' in x)return form('Присоединиться к команде','<label class="r-field">Ссылка приглашения<input name="token" autocomplete="off" required maxlength="500"></label>','Присоединиться',join);
    if(!canAssign())return;
    if('invite' in x)return invitation();
    if('file' in x)return $('#teamFile').click();
    if('member' in x)return manage(x.member);
    if('revoke' in x)return job(async()=>{
      if(!confirm('Отозвать эту одноразовую ссылку?'))return;
      await api('revoke',{team:active.team,version:active.version,invite:x.revoke});await enter(active.team,true);
    });
  }
  function init(){
    document.querySelector('.page-intro').insertAdjacentHTML('beforebegin','<div class="r-head r-hint" id="teamBar" hidden></div>');
    $('#teamBar').onclick=click;$('#w').onclick=click;
    if(!enabled){render();return;}
    if(!location.hash)history.replaceState(null,'','#team');
    const joinLink=()=>{
      if(/^#join=[a-f0-9]{64}$/.test(location.hash)){
        invite=location.hash.slice(6);history.replaceState(null,'','#team');goTab('w');render();
      }
    };
    joinLink();window.addEventListener('hashchange',joinLink);
    render();job(auth);
    // Refresh only while a user actually has a team open.
    setInterval(follow,20000);
    window.addEventListener('focus',follow);
    window.addEventListener('online',follow);
    document.addEventListener('visibilitychange',follow);
    Radar.on('tab',k=>{if(k==='w'&&active)follow();});
    window.addEventListener('pageshow',e=>{if(e.persisted&&active)location.reload();});
  }
  return {managerId:()=>active?.members.find(p=>p.role==="manager")?.id,init,enabled,canEdit,canAdd,canAssign,canExport:canAssign,workspaceId,display,assignees,author,persist,
    refresh,local,get id(){return active?.team||'';},get role(){return active?.role||'';},get issue(){return issue;}};
})();
