const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const range=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)+1));
const c=vm.createContext({URL,URLSearchParams,AbortController,setTimeout,clearTimeout,console,scanStatus:()=>{}});
vm.runInContext(range('const focus=', 'function focusRows(')+range('const SCAN_TAGS=','let scanHistory=')+range('const SCAN_BAD=','function scanStatus('),c);
const t=x=>JSON.parse(JSON.stringify(x));
const f=(name,...args)=>t(c[name](...args));
const e=(id,tags,lat=55.75,lon=37.6)=>({type:'node',id,lat,lon,tags});
const named={shop:'hairdresser',name:'Барбер Тест'};
let s=f('scanExtract',{'contact:phone':'+79991234567',website:'t.me/s/PublicBarber; barber.clients.site','contact:vk':'https://vk.com/wall-123_42; @barber.test','contact:whatsapp':'https://api.whatsapp.com/send?phone=%2B79991112233'});
assert.equal(s.website,false);
assert.equal(s.landing,true);
assert.deepEqual(s.contacts,{tg:['https://t.me/publicbarber'],wa:['https://wa.me/79991112233'],vk:['https://vk.com/barber.test']});
assert.equal(f('scanExtract',{'contact:phone':'+79991234567'}).contacts.wa.length,0);
assert.equal(f('scanExtract',{website:'https://testbarber.ru'}).website,true);
assert.equal(f('scanExtract',{website:'см. вывеску'}).unknownSite,true);
assert.equal(f('scanExtract',{website:'https://t.me/joinchat/test'}).contacts.tg.length,0);
assert.equal(f('scanContact','tg','https://t.me/share'), '');
assert.equal(f('scanContact','tg','https://t.me.evil.org/PublicBarber'), '');
assert.equal(f('scanContact','wa','chat.whatsapp.com/groupcode'), '');
assert.equal(f('scanContact','wa','8 (999) 111-22-33'), 'https://wa.me/79991112233');
assert.equal(f('scanContact','wa','https://wa.me/79991112233?text=abc'), 'https://wa.me/79991112233');
assert.equal(f('scanContact','wa','https://wa.me/71234567'), '');
assert.equal(f('scanContact','vk','https://vk.com/id1234'), 'https://vk.com/id1234');
let r=f('scanRows',[
 e(1,{...named,'contact:telegram':'@samebarber'}),
 e(2,{...named,website:'https://testbarber.ru'},55.75001,37.60001),
 e(3,{...named,'contact:telegram':'@samebarber'},55.8,37.7),
 e(4,{...named,opening_hours:'off'}),
 e(5,{...named,'disused:shop':'hairdresser'}),
 e(6,{name:'Салон',shop:'hairdresser','contact:telegram':'@salononly'}),
 e(7,{shop:'hairdresser','name:ru':'Мужская парикмахерская','contact:telegram':'@newbarber'},55.81,37.7)
],'Барбершоп');
assert.deepEqual(r.rows.map(x=>x.id),['node/3','node/7']);
assert.equal(r.duplicates,1);assert.equal(r.sites,1);assert.equal(r.closed,2);
assert.match(f('scanBuildQuery','Барбершоп',102269),/rel\(102269\).*\.searchArea out ids/);
assert.match(f('scanBuildQuery','Барбершоп',102269,[55.7,37.53,55.8,37.7]),/55\.7,37\.53,55\.8,37\.7/);
assert.doesNotMatch(f('scanBuildQuery','Барбершоп',102269,[55.7,37.53,55.8,37.7]),/rel\(102269\)/);
assert.equal(f('scanContact','wa','https://wa.me/%2B79991112233'), 'https://wa.me/79991112233');
assert.equal(f('scanExtract',{website:'https://testbarber.2gis.biz'}).website,false);
vm.runInContext(range('const scanCheckKinds=','function scanSetReview('),c);
const links=f('scanSearchLinks','A & B','Владивосток','ул. Тестовая, 12А');
assert.equal(Object.keys(links).length,7);
assert.match(new URL(links.tg).searchParams.get('text'),/A & B Владивосток ул\. Тестовая, 12А site:t\.me/);
assert.match(new URL(links.site).searchParams.get('text'),/официальный сайт$/);
assert.equal(f('scanManualMatch',{name:'A',source:'Ручная проверка · Владивосток',note:'Проверено 04.12.2026: свой сайт не найден. Владивосток, Тестовая улица, 4А. Источник контакта: https://example.com'},'A','Владивосток','Тестовая улица, 4'),false);
if(process.argv[2]){
 const d=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
 console.log(JSON.stringify({dataDate:d.osm3s?.timestamp_osm_base,raw:d.elements.length,...f('scanRows',d.elements,'Барбершоп')},null,2));
}
console.log('PASS: contact parsing, false positives, branch deduplication, closures, geography');

vm.runInContext(range('function scanImportURL(', "$('#csvTemplate').onclick")+
 range('function scanOffline(', 'async function scanRun('),c);
c.scanHistory=[];
c.bundledResult=(niche,city)=>city==='Краснодар'?{rows:[{},{}]}:null;
c.scanSetCurrent=h=>{c.selection=h};
assert.equal(c.scanOffline('Парикмахерская','Краснодар',7373058),true);
assert.equal(c.selection.rows.length,2);
assert.equal(c.scanOffline('Парикмахерская','Казань',3437391),false);
c.setTimeout=(fn,ms)=>setTimeout(fn,ms/100);
async function testNetwork(){
 const controller=new AbortController();
 const query=c.scanBuildQuery('Парикмахерская',7373058);
 let aborted=0, calls=0;
 c.fetch=async(url,{signal})=>{
  if(++calls===1)return new Promise((resolve,reject)=>{
   signal.addEventListener('abort',()=>{aborted++;reject(Error('timeout'))});
  });
  if(calls===2)return {ok:true,json:async()=>({elements:[]})};
  return {ok:true,json:async()=>({elements:[{type:'area',id:3607373058},e(123,named)]})};
 };
 const data=await c.scanFetch(query,controller.signal,{area:7373058,attempts:3});
 assert.equal(data.elements[0].id,123);
 assert.equal(aborted,1);
 c.fetch=async()=>({ok:true,json:async()=>JSON.parse('<html>')});
 await assert.rejects(c.scanFetch(query,controller.signal),/не вернули данные/);
 controller.abort();
 await assert.rejects(c.scanFetch(query,controller.signal),/остановлен/);
 console.log('PASS: failover, invalid area, HTML response, cancellation, offline selection');
}
testNetwork().catch(error=>{console.error(error);process.exitCode=1});

const ui = {'#histQuery':{value:''},'#histKind':{value:''},'#scanHistory':{}};
const historyContext=vm.createContext({
 $:id=>ui[id],esc:String,scanNorm:v=>v.toLowerCase(),scanCurrent:null,scanStore:()=>true,
 scanHistory:[{city:'Краснодар',niche:'Парикмахерская',rows:[{contacts:{vk:['link']}}],at:1}]
});
vm.runInContext(range('function historyKind(', 'function scanStore('),historyContext);
historyContext.recordFailure('Кафе','Казань',{aborted:true},1);
assert.match(ui['#scanHistory'].innerHTML,/Отменено/);
ui['#histQuery'].value='красно';
historyContext.renderHistory();
assert.match(ui['#scanHistory'].innerHTML,/Краснодар/);
assert.doesNotMatch(ui['#scanHistory'].innerHTML,/Казань/);
ui['#histQuery'].value='';
ui['#histKind'].value='failed';
historyContext.renderHistory();
assert.doesNotMatch(ui['#scanHistory'].innerHTML,/Краснодар/);
assert.match(ui['#scanHistory'].innerHTML,/Повторить/);
console.log('PASS: history, search by city, failed request filter');
assert.deepEqual(f('scanExtract',{'contact:whatsapp':'+7 999 1234567'}).contacts.wa,['https://wa.me/79991234567']);
assert.deepEqual(f('scanExtract',{'phone':'+7 999 1234567','contact:mobile':'+79991234567'}).contacts.wa,[]);
assert.deepEqual(f('scanExtract',{'contact:tg':'@CafeTest','website':'https://t.me/s/cafetest/25'}).contacts.tg,['https://t.me/cafetest']);
assert.equal(f('scanExtract',{'contact:telegram':'@CafeTest','website':'https://example.org'}).website,true);
