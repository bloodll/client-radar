'use strict';
Radar.nav=(()=>{
  const {icon,modal}=Radar;
  const tabs={d:['Сегодня','House','today'],s:['Поиск','Search','search'],l:['Лиды','ContactRound','leads'],
    a:['Помощник','Sparkles','assistant'],r:['Аналитика','ChartNoAxesCombined','reports'],
    w:['Команда','UsersRound','team'],t:['Инструменты','Wrench','tools']};
  const routes=new Map(Object.entries(tabs).map(([k,a])=>[a[2],k]));
  let current='d',tour=null,initialized=false;
  function change(k){
    current=k;if(!initialized)return;
    if(document.querySelector('.tabs .tab[data-t="'+k+'"]'))$('#moreNav')?.classList.toggle('on',['r','w','t'].includes(k));
    if(location.protocol.startsWith('http')&&tabs[k]&&location.hash!=='#'+tabs[k][2]&&!location.hash.startsWith('#join=')){
      history.replaceState(null,'','#'+tabs[k][2]);
    }
    Radar.emit('tab',k);
  }
  function more(){
    const mobile=matchMedia('(max-width:700px)').matches;
    const nav=mobile?['r','w','t'].filter(k=>k!=='w'||Radar.team):[];
    const dlg=modal(mobile?'Ещё':'Настройки и помощь',`<div class="r-stack">
       ${nav.map(k=>`<button class="g r-menuitem" data-goto="${k}">${icon(tabs[k][1])} ${tabs[k][0]}</button>`).join('')}
       <button class="g r-menuitem" data-choice="tasks">${icon('CalendarDays')} Задачи</button>
       <button class="g r-menuitem" data-choice="backup">${icon('DatabaseBackup')} Резервные копии</button>
       <button class="g r-menuitem" data-choice="audit">${icon('ScanSearch')} Аудит сайта</button>
       <button class="g r-menuitem" data-choice="goal">${icon('Goal')} Цель на месяц</button>
       <button class="g r-menuitem" data-choice="tour">${icon('Route')} Как начать</button>
       <button class="g r-menuitem" data-choice="keys">${icon('Keyboard')} Горячие клавиши</button>
       <button class="g r-menuitem" data-choice="storage">${icon('HardDrive')} Хранилище и перенос данных</button>
       <div class="r-quiet">Клиент-радар · ${esc(document.querySelector('meta[name=app-version]').content.split('-')[0])}<br>${Radar.store.inTeam()?'Сейчас открыта общая база.':'Сейчас открыта личная CRM в этом браузере.'}<br>${esc(radarCacheStatus)}</div>
      </div>`);
    dlg.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b||b.hasAttribute('data-close'))return;
      const {choice,goto}=b.dataset;
      dlg.close();
      if(goto)return goTab(goto);
      if(choice==='tasks')Radar.crm.tasks();
      if(choice==='backup')Radar.store.center();
      if(choice==='audit')$('#navAudit').click();
      if(choice==='goal')$('#goalEdit').click();
      if(choice==='tour')guide();
      if(choice==='keys')shortcuts();
      if(choice==='storage'){
        const data=modal('Хранилище и перенос',`<div class="r-stack"><h3>Личная CRM</h3>
         <p>Лиды хранятся в ${Radar.store.localFallback?'localStorage':'IndexedDB'} текущего браузера. Подборки, отметки и черновики тоже привязаны к этому адресу сайта. Для переноса скачай защищённый JSON, открой Радар на другом устройстве и выбери «Импорт».</p>
         <div id="storageStats" class="r-quiet"></div>
         <p>Очистка данных сайта и выход из приватного окна могут удалить локальные записи. Не публикуй резервные копии.</p>
         <h3>Команда</h3><p>Общая база ведётся отдельно. При импорте в команду проверь, какие сведения будут доступны сотрудникам.</p>
         <div class="r-line"><button class="b" data-save>Управление копиями</button><button class="g" data-persist>Запросить постоянное хранение</button></div><div class="r-notice" role="status"></div></div>`);
        data.querySelector('[data-save]').onclick=()=>{data.close();Radar.store.center();};
        const status=data.querySelector('#storageStats');
        async function capacity(){
          const estimate=await navigator.storage?.estimate?.();
          const persisted=await navigator.storage?.persisted?.();
          if(estimate)status.textContent='Данные этого сайта · '+fmtN(Math.ceil(estimate.usage/1048576))+' МБ из '+fmtN(Math.round(estimate.quota/1048576))+' МБ. '+(persisted?'Браузер выделил постоянное хранилище.':'Постоянное хранение не выделено.');
        }
        capacity().catch(()=>{});
        data.querySelector('[data-persist]').onclick=async()=>{
          const ok=await navigator.storage?.persist?.().catch(()=>false);
          Radar.notice(ok?'Хранение разрешено. Копии по-прежнему нужны.':'Браузер не предоставил разрешение. Сохрани файл резервной копии.');
          capacity().catch(()=>{});
        };
      }
    });
  }
  function shortcuts(){
    const entries=[['Ctrl / ⌘ K','Найти клиента'],['Alt N','Добавить лида'],['Alt 1–7','Разделы по порядку'],['Alt V','Владельцы'],['Alt B','Резервные копии'],['Alt J','Задачи'],['?','Список команд'],['Esc','Закрыть окно']];
    modal('Горячие клавиши','<div class="r-stack">'+entries.map(([key,label])=>`<div class="r-head"><span>${label}</span><kbd>${key}</kbd></div>`).join('')+'<p class="r-quiet">Команды Alt доступны вне форм, если их не перехватывает система.</p></div>');
  }
  function guide(){
    const begin=current;
    if(!window.driver?.js?.driver)return shortcuts();
    const steps=[
      ['s','.scan-form','Найди бизнес','Выбери нишу и город. Для прямого контакта открой «Только владельцы» и посмотри источник роли.'],
      ['s','.scan-results','Отбери компании','Уточни канал и проверь сайт. Выбранные карточки можно сохранить в подборку или перенести в CRM.'],
      ['l','#crmTools','Организуй работу','Выбери клиентов. Для группы можно назначить задачу, менеджера или этап.'],
      ['d','#boardArea','Веди переговоры','Перетаскивай карточки или выбирай этап из списка. На телефоне удерживай карточку перед перемещением.'],
      ['a','#coachIntro','Подготовь предложение','Выбери компанию, добавь факты и проверь текст перед отправкой. Радар не рассылает сообщения.'],
      ['r','#rp-kpis','Сверь показатели','Конверсия считается по дате добавления. Суммы заказов учитываются по дате продажи.'],
      ['w','#teamIntro','Работай с коллегами','Личная и командная CRM разделены. Перед переходом сохрани резервную копию.']
    ].filter(([,target])=>$(target));
    function move(i){
      if(i<0||i>=steps.length){tour?.destroy();return;}
      goTab(steps[i][0]);
      requestAnimationFrame(()=>tour?.drive(i));
    }
    tour=window.driver.js.driver({animate:false,showProgress:true,progressText:'{{current}} из {{total}}',
      nextBtnText:'Дальше',prevBtnText:'Назад',doneBtnText:'Готово',allowKeyboardControl:false,
      steps:steps.map(([,element,title,description],i)=>({element,popover:{title,description,
        onNextClick:()=>move(i+1),onPrevClick:()=>move(i-1)}})),
      onDestroyed:()=>{tour=null;goTab(begin);}});
    move(0);
  }
  function keydown(e){
    if(tour){
      if(e.key==='Escape')tour.destroy();
      return;
    }
    if(e.repeat||document.querySelector('dialog[open]')||e.target.matches('input,textarea,select,[contenteditable=true]'))return;
    if(e.key==='?'){e.preventDefault();return shortcuts();}
    if(!e.altKey||e.ctrlKey||e.metaKey)return;
    const section=Object.keys(tabs)[Number(e.code.replace('Digit',''))-1];
    if(section&&(section!=="w"||Radar.team)){e.preventDefault();goTab(section);return;}
    const action={KeyN:()=>$('#quickAdd').click(),KeyJ:Radar.crm.tasks,KeyB:Radar.store.center,KeyV:()=>{goTab('s');Radar.people.openOwners();}}[e.code];
    if(action){e.preventDefault();action();}
  }
  function init(){
    for(const [k,[label,svg]] of Object.entries(tabs)){
      const b=document.querySelector('.tabs [data-t="'+k+'"]');
      if(!b)continue;
      b.querySelector('svg')?.remove();b.insertAdjacentHTML('afterbegin',icon(svg,20));b.title=label;b.setAttribute('aria-label',label);
      if(!Radar[({a:'coach',w:'team',r:'reports'})[k]]&&['w','a','r'].includes(k))b.hidden=true;
    }
    $('#moreNav').innerHTML=icon('Menu',20)+'<span class="nav-text">Ещё</span>';
    $('#navSettings').innerHTML=icon('Settings2',20)+'<span class="nav-text">Настройки</span>';
    $('#navSettings').title='Настройки и помощь';
    $('#moreNav').onclick=$('#navSettings').onclick=more;
    $('#quickHelp').innerHTML=icon('CircleHelp',20);$('#quickHelp').onclick=guide;
    document.addEventListener('keydown',keydown);
    function url(){
      if(location.hash==='#vet'){
        goTab('s');openVets();return;
      }
      if(location.hash==='#owners'){
        goTab('s');Radar.people.openOwners();return;
      }
      const k=routes.get(location.hash.slice(1));
      if(k&&document.querySelector('.tabs [data-t="'+k+'"]:not([hidden])'))goTab(k);
    }
    window.addEventListener('hashchange',url);
    initialized=true;url();
  }
  return {init,change,guide,more,shortcuts,get current(){return current;},get tour(){return tour;}};
})();
