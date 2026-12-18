/* Client Radar · public files only. Team pages never install this worker. */
'use strict';
const revision='670', prefix='client-radar-static:'+self.registration.scope+':';
const cacheName=prefix+revision;
const absolute=p=>new URL(p,self.registration.scope).href;
const staticFiles=[
  'index.html','manifest.webmanifest','favicon.svg','icon-192.png','icon-512.png','licenses/places.txt',
  'css/workspace.css?v='+revision,
  ...['runtime','evidence','search','store','crm','reports','advice','proposal','coach','audit','team','navigation']
    .map(js=>'js/'+js+'.js?v='+revision),
  ...['dexie.min.js','lucide.min.js','chart.umd.min.js','Sortable.min.js','driver.js.iife.js','driver.css',
    'jspdf.umd.min.js','noto-fonts.js','leaflet/leaflet.js','leaflet/leaflet.css',
    'leaflet/images/marker-icon.png','leaflet/images/marker-icon-2x.png','leaflet/images/marker-shadow.png',
    'leaflet/images/layers.png','leaflet/images/layers-2x.png'].map(file=>'vendor/'+file)
].map(absolute);
const files=new Set(staticFiles),entry=absolute('index.html');
const valid=async r=>{
  if(!r.ok||r.redirected||!r.headers.get('Content-Type')?.includes('text/html'))return false;
  const html=await r.clone().text();
  return !html.includes('name="radar-private"')&&html.includes('id="radarData"')&&
    html.includes('js/runtime.js?v='+revision+'"')&&html.includes('const startupReady=')&&html.trimEnd().endsWith('</html>');
};
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const shell=await fetch(entry,{cache:'reload',credentials:'omit'});
  if(!await valid(shell))throw Error('Release unavailable');
  const cache=await caches.open(cacheName);
  await cache.addAll(staticFiles.slice(1).map(url=>new Request(url,{cache:'reload',credentials:'omit'})));
  await cache.put(entry,shell);
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith(prefix)&&name!==cacheName)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const r=event.request;
  if(r.method!=='GET'||r.headers.has('authorization'))return;
  const u=new URL(r.url);u.search='';u.hash='';
  if(r.mode==='navigate'&&(u.href===entry||u.href===absolute('./'))){
    event.respondWith((async()=>{
      const cache=await caches.open(cacheName);
      let result;
      try{
        const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),12000);
        try{
          result=await fetch(r,{cache:'no-cache',signal:ctrl.signal});
          if(await valid(result))await cache.put(entry,result.clone());
        }finally{clearTimeout(timer);}
        if(result.ok)return result;
      }catch{}
      return await cache.match(entry)||result||Response.error();
    })());return;
  }
  if(!files.has(r.url)||r.url===entry)return;
  event.respondWith(caches.open(cacheName).then(async cache=>(await cache.match(r))||fetch(r)));
});
