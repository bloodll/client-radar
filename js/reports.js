'use strict';
Radar.reports=(()=>{
  const {icon,modal}=Radar;
  const dimensions={niche:'Направление',city:'Город',manager:'Менеджер',source:'Источник',channel:'Канал в карточке'};
  const text=(x,def='Без данных')=>String(x||'').trim()||def;
  const money=n=>fmtN(Math.round(n))+' ₽';
  const ratio=(n,total)=>total?Math.round(n/total*1000)/10:null;
  const pct=(n,total)=>total?ratio(n,total).toLocaleString('ru-RU')+' %':'—';
  const avg=(n,d)=>d?n/d:null;
  const charts=[];
  const rgb=key=>getComputedStyle(document.documentElement).getPropertyValue(key).trim();
  let active=null,groupRows=[],cohort=[],allData=[],filters={},by='niche',order='income',direction=-1,ready=false;
  let cache=new WeakMap();
  function attribute(l,k){
    if(k==='manager')return text(Radar.crm.assignment(l),'Без назначения');
    if(k==='source')return text(l.source.split(' · ')[0]);
    if(k==='channel'){
      if(!cache.has(l)){
        const first=Radar.search.leadKeys(l)[0];
        let name='Нет контакта';
        if(first)name=first.startsWith('tel:')?'Телефон':first.startsWith('mailto:')?'Почта':scanNames[scanSocialType(new URL(first))]||'Другое';
        else if(l.contact)name='Другое';
        cache.set(l,name);
      }
      return cache.get(l);
    }
    return text(l[k]);
  }
  function inPeriod(t,f){
    return !!t&&t>=(f.start||0)&&t<(f.end||Infinity);
  }
  function analyze(input,f={}){
    const people=input.filter(l=>inPeriod(l.created,f));
    const orders=input.flatMap(l=>Radar.crm.sales(l).filter(o=>inPeriod(o.at,f)).map(o=>({...o,leadId:l.id,repeat:o.id!=='first'})));
    const contacted=people.filter(l=>Radar.crm.events(l).contacted).length;
    const replies=people.filter(l=>Radar.crm.events(l).replied).length;
    const won=people.filter(l=>l.st==='deal');
    const cycle=won.filter(l=>l.wonAt&&l.wonAt>=l.created);
    const lost=people.filter(l=>l.st==='dead');
    const reasons=new Map();
    for(const l of lost){
      const reason=text(l.reason,'Причина не указана');
      reasons.set(reason,(reasons.get(reason)||0)+1);
    }
    const income=orders.reduce((sum,o)=>sum+o.value,0);
    const repeatOrders=orders.filter(o=>o.repeat);
    const lengths=cycle.reduce((sum,l)=>sum+(l.wonAt-l.created)/86400000,0);
    return {people,orders,clients:people.length,contacted,replies,replyRate:ratio(replies,contacted),
      wins:won.length,conversion:ratio(won.length,people.length),income,check:avg(income,orders.length),cycle:avg(lengths,cycle.length),
      countOrders:orders.length,lost:lost.length,reasons,repeat:repeatOrders.length,repeatIncome:repeatOrders.reduce((a,b)=>a+b.value,0),
      backlog:people.filter(l=>!['dead','deal'].includes(l.st)).reduce((a,l)=>a+l.value,0)};
  }
  function groups(list,key,f){
    const map=new Map();
    for(const l of list){
      const label=attribute(l,key);
      if(!map.has(label))map.set(label,[]);
      map.get(label).push(l);
    }
    return [...map].map(([label,rows])=>({label,...analyze(rows,f)})).filter(a=>a.clients||a.countOrders);
  }
  function makePeriod(from,to){
    const start=from?new Date(from+'T00:00:00'):null;
    const end=to?new Date(to+'T00:00:00'):null;
    if(end)end.setDate(end.getDate()+1);
    return {start:start?.getTime()||0,end:end?.getTime()||0};
  }
  const shortDay=n=>n==null?'—':(Math.round(n*10)/10).toLocaleString('ru-RU')+' дн.';
  function kpi(label,value,detail,svg,style=''){
    return `<article class="r-kpi ${style}"><div>${esc(label)} ${icon(svg,17)}</div><strong>${esc(value)}</strong><small>${esc(detail)}</small></article>`;
  }
  function updateOptions(){
    for(const [key,name] of Object.entries(dimensions)){
      const el=$('#rp-'+key),old=el.value;
      const values=[...new Set(leads.map(l=>attribute(l,key)))].sort((a,b)=>a.localeCompare(b,'ru'));
      el.replaceChildren(new Option('Все', ''),...values.map(v=>new Option(v,v)));
      if(values.includes(old))el.value=old;
    }
  }
  function read(){
    const a=$('#rp-from').value,b=$('#rp-to').value;
    if(a&&b&&b<a){$('#rp-to').value=a;toast('Конец периода скорректирован');}
    filters=makePeriod(a,$('#rp-to').value);
    const constraints=Object.keys(dimensions).map(k=>[k,$('#rp-'+k).value]).filter(([,v])=>v);
    allData=leads.filter(l=>constraints.every(([k,v])=>attribute(l,k)===v));
    active=analyze(allData,filters);cohort=active.people;
    by=$('#rp-by').value;
    groupRows=groups(allData,by,filters);
  }
  const columns=[['clients','Лиды'],['contacted','Контакт'],['replies','Ответы'],['replyRate','Доля ответов'],['wins','Сделки'],['conversion','Конверсия'],['lost','Отказы'],['countOrders','Заказы'],['income','Сумма, ₽'],['check','Ср. чек, ₽'],['cycle','Цикл, дни'],['repeat','Повторные']];
  function formatCell(g,key){
    const n=g[key];
    if(n==null)return '—';
    if(key==='replyRate'||key==='conversion')return fmtN(n)+' %';
    if(key==='cycle')return fmtN(Math.round(n*10)/10);
    return fmtN(Math.round(n));
  }
  function table(){
    groupRows.sort((a,b)=>{
      if(order==='label')return direction*a.label.localeCompare(b.label,'ru');
      if(a[order]==null||b[order]==null)return Number(a[order]==null)-Number(b[order]==null);
      return direction*(a[order]-b[order])||b.clients-a.clients||a.label.localeCompare(b.label,'ru');
    });
    const descriptor=[['label',dimensions[by]],...columns];
    const head=descriptor.map(([k,label])=>`<th scope="col" ${k===order?'aria-sort="'+(direction===1?'ascending':'descending')+'"':''}><button data-sort="${k}">${esc(label)} ${k===order?icon(direction===1?'ArrowUp':'ArrowDown',14):''}</button></th>`).join('');
    const body=groupRows.map((g,i)=>`<tr><th scope="row"><button class="r-linkbtn" data-report-row="${i}">${esc(g.label)}</button></th>${columns.map(([key])=>'<td>'+formatCell(g,key)+'</td>').join('')}</tr>`).join('');
    $('#rp-table').innerHTML=groupRows.length?`<table class="r-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`:'<div class="r-empty">Пока нет данных по фильтрам</div>';
    $('#rp-download').disabled=!groupRows.length;
  }
  function detail(i){
    const g=groupRows[i];
    if(!g)return;
    const ids=new Set([...g.people.map(l=>l.id),...g.orders.map(o=>o.leadId)]);
    const items=allData.filter(l=>ids.has(l.id));
    const dlg=modal(g.label,`<div class="r-stack">
      <div class="r-hint">Лидов за период · ${fmtN(g.clients)}. Сделок из них · ${fmtN(g.wins)}. Заказов по дате продажи · ${fmtN(g.countOrders)} на ${money(g.income)}.</div>
      <input type="search" class="r-input" placeholder="Поиск по названию" aria-label="Поиск по названию">
      <div class="r-stack" id="rp-members"></div></div>`);
    function show(){
      const q=scanNorm(dlg.querySelector('input').value);
      const data=items.filter(l=>!q||scanNorm(l.name).includes(q));
      dlg.querySelector('#rp-members').innerHTML='<p class="r-quiet">Всего компаний · '+fmtN(data.length)+(data.length>120?' · показаны первые 120':'')+'</p>'+
        data.slice(0,120).map(l=>`<div class="r-head">
         <div><b>${esc(l.name)}</b><p>${esc(ST[l.st])} · ${esc(l.city||'Город не указан')} · ${money(Radar.crm.sales(l).filter(o=>inPeriod(o.at,filters)).reduce((a,v)=>a+v.value,0))}</p></div>
         <button class="g" data-report-lead="${esc(l.id)}">Открыть</button></div>`).join('');
    }
    dlg.querySelector('input').oninput=show;show();
    dlg.addEventListener('click',e=>{const id=e.target.closest('[data-report-lead]')?.dataset.reportLead;if(id){dlg.close();openLeadForEditing(id);}});
  }
  function download(){
    if(!Radar.store.permitted())return;
    const header=[dimensions[by],...columns.map(([,label])=>label)];
    const body=groupRows.map(g=>[g.label,...columns.map(([k])=>g[k]==null?'':String(Math.round(g[k]*100)/100).replace('.',','))]);
    downloadFile('radar-report-'+by+'-'+today()+'.csv',Radar.csv([header,...body]),'text/csv;charset=utf-8');
  }
  function plot(){
    charts.splice(0).forEach(c=>c.destroy());
    if(!window.Chart)return;
    const accent=rgb('--ac'),mu=rgb('--mu'),good=rgb('--good'),bd=rgb('--bd');
    const opts={responsive:true,maintainAspectRatio:false,animation:false,color:mu,
      plugins:{legend:{display:false},tooltip:{displayColors:false}},scales:{x:{ticks:{color:mu,maxRotation:0,autoSkip:true},grid:{display:false}},y:{beginAtZero:true,ticks:{color:mu,precision:0},grid:{color:bd}}}};
    const history=new Map();
    const get=d=>{if(!history.has(d))history.set(d,{total:0,n:0});return history.get(d);};
    for(const o of active.orders){
      const d=dstr(new Date(o.at)).slice(0,7);get(d).total+=o.value;get(d).n++;
    }
    const points=[...history].sort(([a],[b])=>a.localeCompare(b)).slice(-12);
    $('#rp-income-none').hidden=!!points.length;$('#rp-income').hidden=!points.length;
    if(points.length){
      charts.push(new Chart($('#rp-income'),{type:'bar',data:{
        labels:points.map(([d])=>new Date(d+'-01T12:00:00').toLocaleDateString('ru-RU',{year:'2-digit',month:'short'})),
        datasets:[{label:'Объём заказов, ₽',data:points.map(([,x])=>x.total),borderRadius:7,backgroundColor:good,maxBarThickness:60}]},
        options:{...opts,plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>money(c.raw)+' · '+points[c.dataIndex][1].n+' зак.'}}}}}));
    }
    const top=groupRows.filter(g=>g.clients).sort((a,b)=>b.clients-a.clients).slice(0,7);
    $('#rp-top-none').hidden=!!top.length;$('#rp-top').hidden=!top.length;
    if(top.length){
      charts.push(new Chart($('#rp-top'),{type:'bar',data:{labels:top.map(g=>g.label.length>20?g.label.slice(0,18)+'…':g.label),
        datasets:[{label:'Лиды',data:top.map(g=>g.clients),backgroundColor:accent,borderRadius:6,maxBarThickness:15},
                  {label:'Сделки',data:top.map(g=>g.wins),backgroundColor:good,borderRadius:6,maxBarThickness:15}]},
        options:{...opts,indexAxis:'y',plugins:{legend:{display:true,position:'bottom',labels:{color:mu,boxWidth:10}},
          tooltip:{callbacks:{title:c=>top[c[0].dataIndex].label}}},
          scales:{x:{beginAtZero:true,grid:{color:bd},ticks:{color:mu,precision:0}},y:{ticks:{color:mu},grid:{display:false}}}}}));
    }
  }

  function render(){
    if(!ready||$('#r').classList.contains('hide'))return;
    cache=new WeakMap();updateOptions();read();
    const a=active;
    $('#rp-kpis').innerHTML=[
      kpi('Добавлено лидов',fmtN(a.clients),'С контактом · '+fmtN(a.contacted),'Users'),
      kpi('Ответили',pct(a.replies,a.contacted),fmtN(a.replies)+' из '+fmtN(a.contacted)+' контактов','MessagesSquare'),
      kpi('Конверсия',pct(a.wins,a.clients),fmtN(a.wins)+' из '+fmtN(a.clients)+' в сделке','Target'),
      kpi('Заказы за период',money(a.income),'Основных и повторных · '+fmtN(a.countOrders),'Wallet','r-accent'),
      kpi('Средний чек',a.check==null?'—':money(a.check),'По всем заказам за период','Receipt'),
      kpi('Цикл сделки',shortDay(a.cycle),'От записи до первой сделки','Timer'),
      kpi('Повторные продажи',fmtN(a.repeat),money(a.repeatIncome)+' за период','Repeat2'),
      kpi('В работе',money(a.backlog),'Оценка открытых проектов','BriefcaseBusiness')
    ].join('');
    $('#rp-reasons').innerHTML=[...a.reasons].sort((a,b)=>b[1]-a[1]).map(([label,n])=>`<div><div class="r-head"><span>${esc(label)}</span><b>${fmtN(n)} · ${pct(n,a.lost)}</b></div>
      <div class="r-track"><div style="width:${n*100/a.lost}%"></div></div></div>`).join('')||'<div class="r-quiet">В выбранной группе нет отказов.</div>';
    $('#rp-top-title').textContent='Лиды и сделки · '+dimensions[by].toLowerCase();
    $('#rp-summary').textContent='Лидов за период · '+fmtN(a.clients)+' / Отказов · '+fmtN(a.lost)+' / До фильтра по дате · '+fmtN(allData.length);
    table();plot();
  }
  function init(){
    $('#r').innerHTML=`<div class="r-section">
      <div class="r-head"><div class="r-tabs" id="rp-period">
        <button data-period="all" aria-pressed="true">Всё время</button><button data-period="month">Месяц</button>
        <button data-period="quarter">90 дней</button><button data-period="year">Год</button>
      </div><button class="g" id="rp-reset">Сбросить</button></div>
      <div class="r-filtergrid"><label class="r-field">С<input type="date" id="rp-from"></label><label class="r-field">По<input type="date" id="rp-to"></label>
       <button class="g" id="rp-filter-toggle" aria-expanded="false">Все фильтры</button>
       ${Object.entries(dimensions).map(([k,v])=>`<label class="r-field r-attribute">${esc(v)}<select id="rp-${k}"></select></label>`).join('')}</div>
      <div class="r-help" id="rp-summary"></div></div>
      <div class="r-kpis" id="rp-kpis"></div>
      <div class="r-grid r-plots">
       <div class="r-section"><div class="r-head"><div><h3>Суммы заказов</h3><p>До 12 последних месяцев с продажами</p></div></div>
        <div class="r-plot"><canvas aria-label="Объём заказов по месяцам" role="img" id="rp-income"></canvas><div class="r-empty" id="rp-income-none">Здесь появятся данные закрытых сделок.</div></div>
       </div>
       <div class="r-section"><div class="r-head"><div><h3 id="rp-top-title">Лиды</h3><p>Семь крупнейших групп по числу лидов</p></div></div>
        <div class="r-plot"><canvas aria-label="Сравнение лидов и сделок" role="img" id="rp-top"></canvas><div class="r-empty" id="rp-top-none">За этот период новых лидов нет.</div></div>
       </div>
      </div>
      <div class="r-section"><div class="r-head"><div><h3>Показатели продаж</h3><p>Нажми на название группы, чтобы увидеть компании</p></div>
       <div class="r-line"><select class="r-input" id="rp-by" aria-label="Сравнить по">${Object.entries(dimensions).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('')}</select>
       <button class="g" id="rp-download">${icon('Download')} CSV</button></div></div>
       <div class="r-tablebox" tabindex="0" aria-label="Таблица показателей" id="rp-table"></div></div>
      <div class="r-grid">
        <div class="r-section"><div class="r-head"><h3>Почему отказались</h3></div><div id="rp-reasons" class="r-stack"></div></div>
        <div class="r-section"><h3>Как читать отчёт</h3>
         <p class="r-help">Лиды, ответы, отказы и конверсия относятся к клиентам, добавленным за период. Доля ответов от числа контактов. Конверсия от всех добавленных. Этапы «Переговоры» и «Сделка» подразумевают ответ.</p>
         <p class="r-help">Заказы, сумма и средний чек считаются по дате продажи. Учитываются давние клиенты и повторные заказы. Поступление денег проверяется отдельно. Для старых записей без даты сделки используется дата добавления.</p>
         <p class="r-help">Менеджер берётся из текущего назначения. Для группировки по каналу используется первый распознанный контакт. Фактический канал разговора может отличаться.</p></div></div>`;
    const period=key=>{
      const end=today();
      $('#rp-from').value=key==='quarter'?after(-89):key==='month'?end.slice(0,7)+'-01':key==='year'?end.slice(0,4)+'-01-01':'';
      $('#rp-to').value=key==='all'?'':end;
      for(const node of $$('[data-period]'))node.setAttribute('aria-pressed',String(node.dataset.period===key));
      render();
    };
    $('#r').addEventListener('change',e=>{
      if(e.target.type==='date')for(const el of $$('[data-period]'))el.setAttribute('aria-pressed','false');
      render();
    });
    $('#r').addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const d=b.dataset;
      if(d.period)period(d.period);
      if(d.reportRow!=null)detail(+d.reportRow);
      if(d.sort){direction=order===d.sort?-direction:d.sort==='label'?1:-1;order=d.sort;table();}
    });
    $('#rp-filter-toggle').onclick=e=>{
      const open=e.target.closest('.r-filtergrid').classList.toggle('open');
      e.target.setAttribute('aria-expanded',String(open));e.target.textContent=open?'Свернуть':'Все фильтры';
    };
    $('#rp-download').onclick=download;
    $('#rp-reset').onclick=()=>{
      for(const k of Object.keys(dimensions))$('#rp-'+k).value='';
      $('#rp-by').value='niche';order='income';direction=-1;period('all');
    };
    ready=true;
    Radar.on('saved',render);
    Radar.on('workspace',()=>{$('#rp-reset').click();});
    Radar.on('tab',k=>{if(k==='r')render();});
    $('#theme').addEventListener('click',()=>setTimeout(render,10));
  }
  return {init,render,analyze,groups,makePeriod,attribute,get data(){return active;},get rows(){return groupRows;}};
})();
