/* Site checks run in the current browser. No scripts or external images from
   the target are mounted in the live document. */
'use strict';
Radar.audit=(()=>{
  let running,sequence=0;
  const maxBytes=3*1024*1024;
  function publicURL(raw){
    const u=scanURL(raw);if(!u)return '';
    const host=u.hostname.toLowerCase().replace(/\.$/,'');
    if(u.port||host.includes(':')||/^[\d.]+$/.test(host)||/(\.|^)(local|localhost|test|invalid|lan|internal|onion|intranet|home|localdomain|arpa)$/.test(host))return '';
    if(!host.includes('.')||!host.split('.').every(p=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(p)))return '';
    u.hash='';u.search='';u.hostname=host;
    return u.href;
  }
  function parse(raw){
    const template=document.createElement('template');
    template.innerHTML=String(raw||'').slice(0,maxBytes);
    const root=template.content;
    root.querySelectorAll('script,style,noscript,svg,iframe,object,embed,template').forEach(el=>el.remove());
    return root;
  }
  function extract(raw){
    const root=parse(raw),groups={phones:new Set(),emails:new Set(),tg:new Set(),wa:new Set(),vk:new Set(),ig:new Set()};
    const links=[...root.querySelectorAll('a[href],area[href]')].map(a=>a.getAttribute('href')?.trim()||'');
    for(const node of root.querySelectorAll('div,br,p,li,td,span,a,section,address,footer,article'))node.after(' ');
    const plain=(root.textContent||'').replace(/\u00a0/g,' ');
    const social=u=>{
      const parsed=scanURL(u);if(!parsed||parsed.port)return;
      const kind=scanSocialType(parsed);
      if(kind){const canonical=scanContact(kind,u);if(canonical)groups[kind].add(canonical);}
      else if(/^(?:www\.)?instagram\.com$/i.test(parsed.hostname)&&/^\/[A-Za-z0-9_.]{2,30}\/?$/.test(parsed.pathname)&&!/^\/(?:accounts|reel|stories|direct|explore|about)\/?$/i.test(parsed.pathname))
        groups.ig.add('https://www.instagram.com/'+parsed.pathname.replaceAll('/','').toLowerCase());
    };
    const number=s=>{
      const p=normPhone(s);
      if(p&&/^\+7 [3489]/.test(p)&&!/^(\d)\1{9}$/.test(p.replace(/\D/g,'').slice(1)))groups.phones.add(p);
    };
    const email=s=>{
      s=s.toLowerCase();
      if(directKind('mailto:'+s)==='email'&&!/\.(png|jpe?g|gif|svg|webp|css|js|woff2?|ttf|ico|map)$/i.test(s))groups.emails.add(s);
    };
    for(let href of links){
      if(/^tel:/i.test(href)){try{href=decodeURIComponent(href);}catch{}number(href.slice(4).split(/[;?]/)[0]);}
      else if(/^mailto:/i.test(href))email(href.slice(7).split('?')[0]);
      else social(href.startsWith('//')?'https:'+href:href);
    }
    const without=plain.replace(/(?:https?:\/\/|www\.|(?:t\.me|telegram\.me|telegram\.dog|(?:m\.)?vk\.(?:ru|com)|wa\.me|(?:api\.|web\.)?whatsapp\.com|instagram\.com)\/)[^\s<>"'«»]+/ig,(s,offset,full)=>{
      if(offset===0||/[\s(>{\[:;,'«"—]/.test(full[offset-1]))social(s.replace(/[.,:;)!\]}]+$/g,''));
      return ' ';
    });
    for(const m of without.matchAll(/(?<![\d+])(?:\+7|8)[\s\-()]*\d{3}[\s\-()]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2}(?!\d)/g))number(m[0]);
    for(const m of without.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g))email(m[0]);
    for(const m of without.matchAll(/(?:телеграм(?:м)?|telegram|tg|тг)\s*[:—-]?\s*(@[a-z][a-z0-9_]{3,31})\b/ig)){
      const link=scanContact('tg',m[1]);if(link)groups.tg.add(link);
    }
    return Object.fromEntries(Object.entries(groups).map(([k,a])=>[k,[...a].slice(0,20)]));
  }
  const combine=c=>[...new Set(['tg','vk','wa','emails','phones','ig'].flatMap(k=>c[k]||[]))].join(', ');
  function compare(c){
    const keys=new Set(Radar.search.leadKeys({contact:combine(c)})),out=[];
    if(!keys.size)return out;
    for(const l of leads){
      const matches=Radar.search.leadKeys(l).filter(k=>keys.has(k));
      if(matches.length)out.push({id:l.id,name:l.name,count:matches.length});
    }
    return out.sort((a,b)=>b.count-a.count).slice(0,10);
  }
  async function load(url,allowProxy,signal){
    const candidates=[url];
    if(allowProxy)candidates.push('https://api.allorigins.win/raw?url='+encodeURIComponent(url));
    for(const endpoint of candidates){
      if(signal.aborted)return null;
      try{
        const r=await fetch(endpoint,{signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
        if(!r.ok||!r.body||+r.headers.get('Content-Length')>maxBytes||!/^text\/(plain|html)|^application\/xhtml/i.test(r.headers.get('Content-Type')||''))continue;
        const reader=r.body.getReader(),decoder=new TextDecoder();
        let data='',bytes=0;
        while(true){
          const {value,done}=await reader.read();
          if(done)break;
          bytes+=value.byteLength;
          if(bytes>maxBytes){await reader.cancel();data='';break;}
          data+=decoder.decode(value,{stream:true});
        }
        data+=decoder.decode();
        if(data.length>80&&/<(?:html|title|body|main|head|div|footer|section)\b/i.test(data))
          return {html:data,proxy:endpoint!==url};
      }catch{}
    }
    return null;
  }
  function cancel(){
    sequence++;running?.abort();running=null;
    const b=$('#chkGo');if(b)b.disabled=false;
  }
  async function run(raw){
    cancel();
    const u=publicURL(raw),btn=$('#chkGo'),msg=$('#chkMsg');
    chk={url:'',res:null};renderCheck();
    if(!u){msg.textContent='Укажи публичный адрес сайта без логина и пароля. Адреса локальной сети и IP недоступны.';return;}
    const serial=sequence,ctrl=running=new AbortController();
    const timeout=setTimeout(()=>ctrl.abort(),15000);
    const proxy=$('#chkProxy').checked;
    $('#chkProxy').checked=false;
    btn.disabled=true;msg.textContent='Проверяю страницу без параметров запроса · до 15 секунд';
    const result=await load(u,proxy,ctrl.signal);clearTimeout(timeout);
    if(sequence!==serial)return;
    running=null;btn.disabled=false;
    if(!result){
      chk={url:u,res:{url:u,probs:[],dead:true,contacts:extract(''),title:'',size:0}};
      msg.textContent='Браузер не смог прочитать страницу. Она может работать. Открой сайт и вставь текст или исходный HTML для локального разбора.';
    }else{
      chk={url:u,res:analyzeSite(result.html,u)};
      msg.textContent=(result.proxy?'Получено через AllOrigins. ':'Страница прочитана напрямую. ')+'Содержимое после выполнения скриптов может отличаться.';
    }
    renderCheck();
  }
  function paste(t){
    cancel();
    const url=publicURL($('#chkUrl').value.trim());
    const html=/<(?:html|title|meta|form|body|head)\b/i.test(t);
    const c=extract(t),n=Object.values(c).flat().length;
    const res=html?analyzeSite(t,url):{probs:[],contacts:c,title:'',size:0};
    chk={url:html?url:'',res:{...res,manual:true,html}};
    $('#chkMsg').textContent='Локальный разбор · найдено контактов '+n+'. Сверь принадлежность компании и роль человека по первоисточнику.';
    renderCheck();
  }
  return {run,paste,extract,combine,publicURL,compare,cancel,parse};
})();
