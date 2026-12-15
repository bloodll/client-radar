/* Shared primitives. Local business data never travels to the public repository. */
'use strict';
const Radar = (() => {
  const events = new EventTarget();
  const on = (name, fn) => events.addEventListener(name, e => fn(e.detail));
  const emit = (name, detail) => events.dispatchEvent(new CustomEvent(name, {detail}));
  let db;
  try {
    db = new Dexie('client-radar-workspace-v1');
    db.version(1).stores({
      state:'key', folders:'id,updated', snapshots:'++id,at', viewed:'id,at',
      evidence:'id,at', research:'id,at', outbox:'id,at'
    });
  } catch { db=null; }
  let offline=false;
  function storageIssue() {
    if(!offline) toast('Хранилище браузера недоступно. Скачай резервную копию перед выходом.');
    offline=true;
  }
  async function load(table,key) {
    try { if(db)return key===undefined?await db[table].toArray():await db[table].get(key); }
    catch { storageIssue(); }
    return key===undefined?[]:undefined;
  }
  async function put(table,row) {
    try { if(db){await db[table].put(row);return true;} }
    catch { storageIssue(); }
    return false;
  }
  async function remove(table,id) {
    try { if(db){await db[table].delete(id);return true;} }
    catch { storageIssue(); }
    return false;
  }
  function uid(){return crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16)).join('');}
  function icon(name,size=17) {
    if(!window.lucide?.icons[name])return '';
    const svg=lucide.createElement(lucide.icons[name]);
    svg.setAttribute('width',size);svg.setAttribute('height',size);
    svg.setAttribute('stroke-width','1.75');svg.setAttribute('aria-hidden','true');
    return svg.outerHTML;
  }
  function modal(title,content,wide=false) {
    const dlg=document.createElement('dialog');
    dlg.className='r-dialog'+(wide?' r-wide':'');
    const id='r-title-'+uid();
    dlg.setAttribute('aria-labelledby',id);
    dlg.innerHTML='<header><h2 id="'+id+'">'+esc(title)+'</h2><button class="g r-icon" type="button" aria-label="Закрыть" data-close>'+icon('X',19)+'</button></header><div class="r-dialog-body">'+content+'</div>';
    dlg.addEventListener('click',e=>{if(e.target.closest('[data-close]'))dlg.close()});
    const origin=document.activeElement;
    dlg.addEventListener('close',()=>{dlg.remove();if(origin?.isConnected)origin.focus({preventScroll:true});},{once:true});
    document.body.append(dlg); dlg.showModal();
    return dlg;
  }
  function csv(rows){
    const q=v=>'"'+String(v??'').replace(/^(?=\s*[=+@-]|[\t\r\n])/,"'").replace(/"/g,'""')+'"';
    return '\ufeff'+rows.map(row=>row.map(q).join(';')).join('\r\n');
  }
  const date=t=>Number.isFinite(+t)&&+t>0?new Date(+t).toLocaleDateString('ru-RU'):'—';
  const safeURL=u=>{
    try {
      const url=new URL(u);
      if(!['https:','http:'].includes(url.protocol)||url.username||url.password||!url.hostname.includes('.'))return '';
      return url.href;
    } catch {return '';}
  };
  const fullName=(row,h)=>[row.city||h?.city,row.addr].filter(Boolean).join(' · ');
  function notice(msg){let el=document.querySelector('dialog[open] .r-notice');if(el){el.textContent=msg;}else toast(msg);}
  const init=async()=>{
    for(const unit of [Radar.people,Radar.search,Radar.store,Radar.crm,Radar.reports,Radar.coach,Radar.team,Radar.nav]) {
      if(!unit?.init)continue;
      try{await unit.init()}catch(e){console.error('Не удалось запустить раздел',e);toast('Не удалось открыть один из разделов. Проверь доступ к памяти браузера.');}
    }
    emit('ready');
  };
  return {events,on,emit,db,load,put,remove,uid,icon,modal,csv,date,safeURL,fullName,notice,init};
})();
