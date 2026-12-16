/* This adapter trusts the Sites sign-in gateway only. Never expose an HTTP
   listener that accepts identity headers from the open Internet. */
import {uid,size,json,hex,digest,Problem,check,allowed,current,exists,text,label,id,isObject,role,limited,int,cardData,fingerprints} from './validation.mjs';
function service(db,identity){
  const stmt=(sql,...args)=>db.prepare(sql).bind(...args);
  const first=(sql,...args)=>stmt(sql,...args).first();
  const all=async(sql,...args)=>(await stmt(sql,...args).all()).results;
  const now=Date.now();
  // Only a successful compare-and-set in this atomic batch can make subsequent
  // statements effective. A lost race has no effect on cards, grants or logs.
  const gate='EXISTS(SELECT 1 FROM teams WHERE id=? AND marker=?)';
  async function mutation(ctx,kind,summary,build){
    const {user,version,team}=ctx, marker=uid();
    const guarded=(sql,...args)=>stmt(sql,...args,team,marker);
    const ops=[
      stmt('UPDATE teams SET version=version+1, marker=? WHERE id=? AND version=?',marker,team,version),
      ...build(guarded,gate,version+1),
      guarded('INSERT INTO activity(team,actor,author,at,kind,summary,version) SELECT ?,?,?,?,?,?,? WHERE '+gate,
        team,user.id,user.name,now,kind,summary,version+1)
    ];
    const result=await db.batch(ops);
    current(result[0].meta.changes===1);
    return {version:version+1};
  }
  async function member(team,user){
    const row=await first('SELECT t.name,t.version,m.role FROM teams t JOIN members m ON t.id=m.team WHERE t.id=? AND m.person=?',team,user.id);
    exists(row);
    return {...row,user,team};
  }
  const members=team=>all("SELECT p.id,p.name,m.role,m.joined FROM members m JOIN people p ON m.person=p.id WHERE m.team=? ORDER BY CASE WHEN m.role='owner' THEN 0 ELSE 1 END,m.joined,p.id",team);
  async function account(user){
    const teams=user?await all('SELECT t.id,t.name,t.version,m.role FROM teams t JOIN members m ON t.id=m.team WHERE m.person=? ORDER BY m.joined DESC',user.id):[];
    return {user:user?{id:user.id,name:user.name}:null,teams,email:identity.email};
  }
  async function create(user,input){
    const name=label(input.name);
    const count=await first("SELECT COUNT(*) AS n FROM members WHERE person=? AND role='owner'",user.id);
    check(count.n<20,'У аккаунта уже 20 команд.');
    const team=uid();
    await db.batch([
      stmt('INSERT INTO teams(id,name,created,version,marker) VALUES(?,?,?,1,?)',team,name,now,uid()),
      stmt("INSERT INTO members(team,person,role,joined) VALUES(?,?,'owner',?)",team,user.id,now),
      stmt("INSERT INTO activity(team,actor,author,at,kind,summary,version) VALUES(?,?,?,?,'create','Команда создана',1)",team,user.id,user.name,now)
    ]);
    return {team};
  }
  async function invite(ctx,input){
    allowed(ctx.role==='owner');
    allowed(input.role==='manager');
    check((await members(ctx.team)).length===1,'Менеджер уже подключён.');
    const email=text(input.email,320).toLowerCase(), r=role(input.role);
    check(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)&&email!==identity.email,'Нужна почта другого аккаунта ChatGPT.');
    const count=await first("SELECT COUNT(*) AS n FROM invitations WHERE team=? AND state='pending' AND expires>?",ctx.team,now);
    check(count.n<100,'Слишком много открытых приглашений. Отзови лишние.');
    const token=hex(crypto.getRandomValues(new Uint8Array(32))), tokenHash=await digest(token), invite=uid();
    const recipient=await digest(ctx.team+'|'+email),expires=now+48*3600*1000;
    const result=await mutation(ctx,'invite',r==='manager'?'Создано приглашение менеджера':'Создано приглашение для просмотра',(guarded,g)=>[
      guarded("UPDATE invitations SET state='revoked' WHERE team=? AND state='pending' AND "+g,ctx.team),
      guarded("INSERT INTO invitations(id,team,token,recipient,role,expires,created,state) SELECT ?,?,?,?,?,?,?,'pending' WHERE "+g,invite,ctx.team,tokenHash,recipient,r,expires,now)
    ]);
    return {...result,invite,token,expires};
  }
  async function join(user,input){
    check(typeof input.token==='string'&&/^[a-f0-9]{64}$/.test(input.token),'Некорректная ссылка приглашения.');
    const bad='Приглашение недействительно, истекло или предназначено для другой почты.';
    const row=await first("SELECT i.id,i.team,i.recipient,i.role,t.version FROM invitations i JOIN teams t ON t.id=i.team WHERE i.token=? AND i.expires>? AND i.state='pending'",await digest(input.token),now);
    check(row&&identity.email&&row.recipient===await digest(row.team+'|'+identity.email),bad,'invite',403);
    check(!await first('SELECT 1 FROM members WHERE team=? AND person=?',row.team,user.id),'Ты уже в этой команде.');
    const list=await members(row.team);
    check(list.length===1&&row.role==='manager','В команде только два места.');
    const result=await mutation({...row,user},'join','Участник принял приглашение',(guarded,g)=>[
      guarded("UPDATE invitations SET state='used' WHERE id=? AND "+g,row.id),
      guarded('INSERT INTO members(team,person,role,joined) SELECT ?,?,?,? WHERE '+g,row.team,user.id,row.role,now)
    ]);
    return {...result,team:row.team};
  }
  async function access(ctx,input){
    allowed(ctx.role==='owner');
    const team=ctx.team;
    current(ctx.version===input.version);
    if(input.op==='revoke'){
      const inv=id(input.invite);
      check(await first("SELECT 1 FROM invitations WHERE team=? AND id=? AND state='pending'",team,inv),'Приглашение уже отменено.');
      return mutation(ctx,'revoke','Приглашение отозвано',(guarded,g)=>[
        guarded("UPDATE invitations SET state='revoked' WHERE team=? AND id=? AND "+g,team,inv)
      ]);
    }
    const person=id(input.person),target=(await members(team)).find(p=>p.id===person);
    allowed(target&&person!==ctx.user.id&&target.role!=='owner');
    const next=input.op==='remove'?'':role(input.role);
    check(next!==target.role,'Роль уже назначена.');
    const summary=next?(next==='manager'?'Назначен менеджером · ':'Доступ для просмотра · ')+target.name:'Доступ отозван · '+target.name;
    return mutation(ctx,input.op,summary,(guarded,g)=>{
      const ops=[next?guarded('UPDATE members SET role=? WHERE team=? AND person=? AND '+g,next,team,person):
        guarded('DELETE FROM members WHERE team=? AND person=? AND '+g,team,person)];
      if(next!=='manager')ops.push(guarded("UPDATE cards SET assignee='',revision=revision+1,updated=?,data=json_set(data,'$.assignee','','$.manager','','$.revision',revision+1,'$.updated',?) WHERE team=? AND assignee=? AND "+g,
        now,now,team,person));
      return ops;
    });
  }
  async function read(ctx,input){
    const {team,user,version,role}=ctx;
    if(input.version===version&&!input.cursor)return {unchanged:true,version,role};
    const cursor=input.cursor?id(input.cursor):'';
    if(cursor)current(input.cursorVersion===version);
    const result={version,role,team,name:ctx.name};
    if(!cursor){
      result.members=await members(team);
      if(role==='owner'){
        result.activity=await all('SELECT version,actor,author,at,kind,summary FROM activity WHERE team=? ORDER BY version DESC LIMIT 100',team);
        result.invites=await all("SELECT id,expires,created,role FROM invitations WHERE team=? AND state='pending' AND expires>? ORDER BY created DESC",team,now);
      }
    }
    const fields=['team=?','id>?'],args=[team,cursor];
    if(role==='manager'){fields.push('assignee=?');args.push(user.id);}
    const where=fields.join(' AND ');
    const lens=await all('SELECT id,length(CAST(data AS BLOB)) AS bytes FROM cards WHERE '+where+' ORDER BY id LIMIT 251',...args);
    let limit=0,bytes=0;
    for(const l of lens){
      if(limit>=250||bytes+l.bytes>1250000)break;
      bytes+=l.bytes;limit++;
    }
    const list=limit?await all('SELECT id,data FROM cards WHERE '+where+' ORDER BY id LIMIT ?',...args,limit):[];
    current((await member(team,user)).version===version);
    result.rows=list.map(row=>JSON.parse(row.data));
    result.cursor=lens.length>limit?list.at(-1).id:'';
    return result;
  }
  async function save(ctx,input){
    const {team,user,role,version}=ctx;
    allowed(role==='owner'||role==='manager');
    const changed=limited(input.changes,250);
    check(changed.length>0,'Нет изменений.');
    const ids=changed.map(x=>id(x?.id));
    check(new Set(ids).size===ids.length,'В запросе повторяются номера карточек.');
    const idsJson=json(ids);
    const stored=await all('SELECT id,data FROM cards WHERE team=? AND id IN (SELECT value FROM json_each(?))',team,idsJson);
    const previous=new Map(stored.map(x=>[x.id,JSON.parse(x.data)]));
    const people=await members(team);
    const encoded=[],keys=[],returned=[],identities=new Set();
    let added=0,removed=0;
    for(const entry of changed){
      const prev=previous.get(entry.id);
      if(role==='manager'&&prev)allowed(prev.assignee===user.id);
      current((prev?.revision||0)===int(entry.revision));
      if(entry.delete===true){
        allowed(role==='owner');current(!!prev);
        removed++;
        continue;
      }
      check(isObject(entry.card)&&entry.card.id===entry.id);
      const c=cardData(entry.card,prev,ctx,people,now);
      if(!prev)added++;
      for(const key of fingerprints(c)){
        check(!identities.has(key),'В списке есть одинаковые компании или контакты.','duplicate',409);
        identities.add(key);
        keys.push([key,c.id]);
      }
      encoded.push([c.id,c.revision,c.assignee,json(c)]);
      returned.push(c);
    }
    const rowsJson=json(encoded),keysJson=json(keys);
    check(size(rowsJson)<1550000&&size(keysJson)<1250000,'Уменьши число выбранных карточек.','too_large',413);
    const updated=changed.length-removed-added;
    const summary=[added?'Добавлено '+added:'',updated?'Изменено '+updated:'',removed?'Удалено '+removed:'',
      changed.length===1?(returned[0]||previous.get(ids[0]))?.name.slice(0,120):''].filter(Boolean).join(' · ');
    try{
      const result=await mutation(ctx,'cards',summary,(guarded,g)=>[
        guarded('DELETE FROM identifiers WHERE team=? AND card IN (SELECT value FROM json_each(?)) AND '+g,team,idsJson),
        guarded('DELETE FROM cards WHERE team=? AND id IN (SELECT value FROM json_each(?)) AND '+g,team,idsJson),
        guarded("INSERT INTO cards(team,id,revision,assignee,updated,data) SELECT ?,json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),?,json_extract(value,'$[3]') FROM json_each(?) WHERE "+g,team,now,rowsJson),
        guarded("INSERT INTO identifiers(team,fingerprint,card) SELECT ?,json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?) WHERE "+g,team,keysJson)
      ]);
      return {...result,from:version,rows:returned};
    }catch(e){
      if(/unique constraint failed:\s*identifiers\./i.test(e.message))throw new Problem(409,'duplicate','Компания или её контакт уже есть в командной CRM. Обратись к владельцу.');
      throw e;
    }
  }
  async function handle(input){
    check(isObject(input));
    const subject=await digest('radar|'+identity.subject);
    let user=await first('SELECT id,name FROM people WHERE subject=?',subject);
    if(input.op==='register'){
      check(!user,'Аккаунт уже создан.');
      const name=label(input.name,60);
      await stmt('INSERT INTO people(id,subject,name,created) VALUES(?,?,?,?) ON CONFLICT(subject) DO NOTHING',uid(),subject,name,now).run();
      user=await first('SELECT id,name FROM people WHERE subject=?',subject);
    }
    if(['register','account'].includes(input.op))return account(user);
    check(user,'Сначала зарегистрируйся.','unregistered',403);
    if(input.op==='create')return create(user,input);
    if(input.op==='join')return join(user,input);
    const ctx=await member(id(input.team),user);
    if(input.op==='sync')return read(ctx,input);
    if(input.op==='save')return save(ctx,input);
    if(input.op==='invite')return invite(ctx,input);
    if(input.op==='chat'){
      const peer=(await members(ctx.team)).find(p=>p.id!==user.id);
      allowed(peer&&ctx.role!=='viewer'&&peer.role!=='viewer');
      check(input.peer===peer.id,'Участник изменился. Обнови команду.');
      if(input.body!==undefined){
        check(typeof input.body==='string'&&input.body.trim()&&input.body.length<=2000,'Введите до 2000 символов.');
        const r=await stmt('INSERT INTO chat(team,sender,peer,body,at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM teams WHERE id=? AND version=?)',ctx.team,user.id,peer.id,input.body.trim(),now,ctx.team,ctx.version).run();
        current(r.meta.changes===1);
      }
      const rows=await all('SELECT n,sender,at,body FROM chat WHERE team=? AND ((sender=? AND peer=?) OR (sender=? AND peer=?)) AND n<? ORDER BY n DESC LIMIT 100',ctx.team,user.id,peer.id,peer.id,user.id,int(input.before??9e15));
      current((await member(ctx.team,user)).version===ctx.version);
      return {rows:rows.reverse()};
    }
    if(['remove','revoke'].includes(input.op))return access(ctx,input);
    throw new Problem(400,'op','Неизвестная команда.');
  }
  return {handle};
}

function answer(payload,status=200){
  return Response.json(payload,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}});
}
async function body(request){
  const max=1400000;
  check(Number(request.headers.get('Content-Length')||0)<=max,'Выбери меньше карточек.','too_large',413);
  const reader=request.body?.getReader();
  check(reader,'Пустой запрос.');
  let count=0,s='',decoder=new TextDecoder();
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    count+=value.byteLength;
    if(count>max){await reader.cancel();throw new Problem(413,'too_large','Выбери меньше карточек.');}
    s+=decoder.decode(value,{stream:true});
  }
  try{return JSON.parse(s+decoder.decode());}catch{throw new Problem(400,'json','Не удалось прочитать данные.');}
}
export async function teamApi(request,env){
  try{
    check(request.method==='POST','Разрешён только POST.','method',405);
    const h=request.headers,origin=new URL(request.url).origin;
    check(h.get('Origin')===origin&&(!h.has('Sec-Fetch-Site')||h.get('Sec-Fetch-Site')==='same-origin')&&
      h.get('X-Radar-Request')==='1'&&/^application\/json(?:$|;)/i.test(h.get('Content-Type')||''),'Недопустимый источник запроса.','origin',403);
    const subject=h.get('oai-authenticated-user-id'),email=text(h.get('oai-authenticated-user-email'),320).toLowerCase();
    check(subject&&subject.length<1024,'Войди через ChatGPT.','identity',401);
    check(env.DB,'Серверное хранилище не подключено.','storage',503);
    const input=await body(request);
    const db=env.DB.withSession?env.DB.withSession('first-primary'):env.DB;
    return answer(await service(db,{subject,email}).handle(input));
  }catch(e){
    if(e instanceof Problem)return answer({error:e.message,code:e.code},e.status);
    // Keep SQL, invitation links, client records and session details out of logs.
    console.error('Team storage error',e?.name==='TypeError'?'type':'database');
    return answer({error:'Не удалось завершить операцию. Обнови данные и попробуй снова.',code:'storage'},500);
  }
}
