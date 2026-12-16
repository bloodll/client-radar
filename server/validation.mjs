/* Shared server validation. There is intentionally no client-controlled author,
   role, workspace identity or uniqueness key. */
const encoder=new TextEncoder();
export const uid=()=>crypto.randomUUID();
export const size=v=>encoder.encode(v).byteLength;
export const json=v=>JSON.stringify(v);
export const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
export const digest=async s=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(s)));
export class Problem extends Error {
  constructor(status,code,message){super(message);this.status=status;this.code=code;}
}
export function check(pass,message='Проверь поля формы.',code='invalid',status=400){
  if(!pass)throw new Problem(status,code,message);
}
export const allowed=bool=>check(bool,'Для этого действия нет прав.','forbidden',403);
export const current=bool=>check(bool,'Данные уже изменились. Обнови командную CRM.','conflict',409);
export const exists=bool=>check(bool,'Команда недоступна или доступ отозван.','membership',403);
export const text=(s,n=120)=>typeof s==='string'?s.slice(0,n).trim():'';
export function label(s,n=70){
  check(typeof s==='string'&&s.trim().length>0&&s.trim().length<=n&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s),'Укажи название длиной до '+n+' символов.');
  return s.trim().replace(/\s+/g,' ');
}
export function id(value){
  check(typeof value==='string'&&/^[a-zA-Z0-9._-]{1,128}$/.test(value),'Некорректный идентификатор.');
  return value;
}
export const isObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
export const role=r=>{check(['manager','viewer'].includes(r),'Выбери роль.');return r;};
export const limited=(v,max)=>{check(Array.isArray(v)&&v.length<=max,'Превышен размер списка.');return v;};
export const int=(v,limit=9e15)=>{check(Number.isSafeInteger(v)&&v>=0&&v<=limit,'Проверь дату или номер версии.');return v;};
const money=v=>{check(Number.isFinite(v)&&v>=0&&v<=1e13,'Проверь сумму заказа.');return v;};
function field(s,n){
  if(s==null)return '';
  check(typeof s==='string'&&s.length<=n&&s.indexOf('\0')<0,'Проверь текст или длину поля.');
  return s;
}
function url(s){
  const v=field(s,4096);let u;
  try{u=new URL(v);}catch{}
  check(u&&['http:','https:'].includes(u.protocol)&&u.hostname.includes('.')&&!u.username&&!u.password,'Проверь ссылку на источник.');
  return v;
}
const stages=new Set(['new','sent','reply','talk','deal','dead']);
const times=['created','contactedAt','repliedAt','wonAt','lostAt','siteChecked'];
const lengths={name:600,niche:500,city:200,addr:750,contact:16000,source:3000,note:100000,site:2500,task:500,reason:500};
function historyRow(h,author,now){
  check(isObject(h)&&h.v);
  return {t:now||int(h.t,8640000000000000),v:field(h.v,16000),kind:field(h.kind,28),author,stage:stages.has(h.stage)?h.stage:''};
}
export function cardData(raw,prev,context,people,now){
  const c={id:id(raw.id),updated:now,revision:(prev?.revision||0)+1};
  const owner=context.role==='owner', me=context.user;
  if(!owner){
    allowed(context.role==='manager'&&(!prev||prev.assignee===me.id));
    allowed(!prev?!raw.assignee||raw.assignee===me.id:raw.assignee===me.id);
  }
  c.assignee=owner?(raw.assignee?id(raw.assignee):''):me.id;
  const person=people.find(p=>p.id===c.assignee);
  check(!c.assignee||person&&person.role!=='viewer','Выбери действующего менеджера.');
  c.manager=person?.name||'';
  for(const [key,n] of Object.entries(lengths))c[key]=field(raw[key],n);
  check(c.name.trim()||c.contact.trim()||c.site.trim(),'Укажи компанию, контакт или сайт.');
  check(stages.has(raw.st),'Выбери этап сделки.');
  c.st=raw.st;c.value=money(raw.value??0);
  for(const k of times)c[k]=int(raw[k]??0,8640000000000000);
  c.created=prev?.created||c.created||now;
  c.fu=field(raw.fu,10);
  if(c.fu)check(/^\d{4}-\d\d-\d\d$/.test(c.fu)&&Number.isFinite(Date.parse(c.fu))&&new Date(c.fu+'T00:00:00Z').toISOString().slice(0,10)===c.fu,'Проверь дату.');
  c.noContact=raw.noContact===true||c.reason==='Просьба не писать';
  if(c.noContact)c.fu='';
  if(!owner&&prev?.noContact)allowed(c.noContact);
  c.favorite=!!raw.favorite;
  c.siteCheck=['no-site','site'].includes(raw.siteCheck)?raw.siteCheck:'';
  c.probs=limited(raw.probs??[],100).map(s=>field(s,80));
  c.tags=limited(raw.tags??[],40).map(s=>field(s,60));
  c.sources=limited(raw.sources??[],100).map(url);
  c.catalogIds=limited(raw.catalogIds??[],100).map(s=>field(s,1000));
  c.proofs=limited(raw.proofs??[],50).map(p=>{
    check(isObject(p));return {id:field(p.id,500),company:field(p.company,500),city:field(p.city,500),url:url(p.url),
      source:url(p.source),at:int(p.at,now+300000),kind:field(p.kind,20),basis:field(p.basis,450),public:false};
  });
  c.orders=limited(raw.orders??[],1200).map(o=>{
    check(isObject(o)&&o.value>0&&o.at>0);
    return {id:id(o.id),at:int(o.at,8640000000000000),value:money(o.value),label:field(o.label,250)};
  });
  check(new Set(c.orders.map(o=>o.id)).size===c.orders.length,'Повтор номера заказа.');
  // History can be extended but never modified or falsely attributed.
  const history=limited(raw.history??[],3500);
  const old=prev?.history||[],delta=history.length-old.length;
  current(delta>=0&&history.slice(delta).every((h,i)=>isObject(h)&&h.v===old[i].v&&h.t===old[i].t&&
    h.author===old[i].author&&h.kind===old[i].kind&&h.stage===old[i].stage));
  const added=history.slice(0,delta).map(h=>historyRow(h,me.name,prev?now:undefined));
  if(!prev){
    for(const h of added){h.author='Импорт · '+me.name;h.t=Math.min(h.t||now,now);}
    added.unshift({t:now,v:'Создана командная карточка',kind:'team',author:me.name,stage:c.st});
  }else if(!delta)added.push({t:now,v:'Карточка обновлена',kind:'team',author:me.name,stage:c.st!==prev.st?c.st:''});
  c.history=[...added,...old];
  check(size(json(c))<=196608,'Карточка больше 192 КБ. Сократи заметку или историю.','too_large',413);
  return c;
}
export function fingerprints(c){
  const keys=new Set(c.catalogIds.filter(Boolean).map(k=>'ref:'+k.toLowerCase()));
  const norm=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[^a-zа-я0-9]+/g,'');
  if(norm(c.city)&&norm(c.name)&&norm(c.addr))keys.add('addr:'+norm(c.city)+'|'+norm(c.name)+'|'+norm(c.addr));
  for(let key of [...c.contact.split(/[,;|\n]/),...c.contact.split(/\s+/)]){
    key=key.trim().toLowerCase().replace(/^(?:https?:\/\/)?(?:www\.|m\.)?/,'').replace(/[?#].*$/,'').replace(/\/$/,'');
    if(/^@[a-z][a-z0-9_]{3,31}$/.test(key))key='t.me/'+key.slice(1);
    key=key.replace(/^telegram\.me\//,'t.me/').replace(/^vk\.ru\//,'vk.com/').replace(/^vk\.com\/im\//,'vk.com/');
    if(/^(?:t\.me|vk\.com|vk\.me|wa\.me)\/[\w.+-]+$/.test(key))keys.add('social:'+key.replace('vk.me/','vk.com/'));
    if(/^(?:mailto:)?[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key))keys.add('mail:'+key.replace(/^mailto:/,''));
    if(/^(?:(?:tel:|wa\.me\/|t\.me\/)?\+?)[78][\d ()-]+$/.test(key)){
      const n=key.replace(/\D/g,'');if(n.length===11)keys.add('phone:7'+n.slice(1));
    }
  }
  check(keys.size<=180,'Слишком много контактов в карточке.');
  return [...keys];
}
