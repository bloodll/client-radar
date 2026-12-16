// Test-only adapter for the SQL subset used by Radar's Cloudflare D1 worker.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {teamApi} from '../server/team.mjs';
export function memoryDB(){
  const raw=new DatabaseSync(':memory:');
  const dir=new URL('../server/drizzle/',import.meta.url);
  for(const name of readdirSync(dir).filter(n=>n.endsWith('.sql')).sort())raw.exec(readFileSync(new URL(name,dir),'utf8'));
  return {raw,prepare(sql){
    return {bind(...args){
      const stmt=raw.prepare(sql);
      return {
        all(){return {results:stmt.all(...args)};},
        first(){return stmt.get(...args)||null;},
        run(){return {meta:{changes:Number(stmt.run(...args).changes)}};}
      };
    }};
  },batch(ops){
    raw.exec('BEGIN IMMEDIATE');
    try{const values=ops.map(op=>op.run());raw.exec('COMMIT');return values;}
    catch(e){raw.exec('ROLLBACK');throw e;}
  }};
}
export async function call(DB,who,data,opts={}){
  const origin='https://radar.example.org';
  const headers={'Content-Type':'application/json','Origin':origin,'X-Radar-Request':'1',...opts.headers};
  if(who){
    headers['oai-authenticated-user-id']='subject:'+who;
    headers['oai-authenticated-user-email']=who+'@example.org';
  }
  const r=await teamApi(new Request(origin+'/api/team',{method:opts.method||'POST',headers,
    body:opts.method==='GET'?undefined:opts.raw||JSON.stringify(data)}),{DB});
  return {status:r.status,...await r.json()};
}
