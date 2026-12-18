// Build from a checkout containing frontend/, server/, drizzle/ and .openai/.
import fs from 'node:fs';
import {gzipSync} from 'node:zlib';
import path from 'node:path';
const read=f=>fs.readFileSync(f,'utf8');
const manifest=JSON.parse(read('.openai/hosting.json'));
if(!manifest.project_id||!manifest.d1||manifest.static)throw Error('Use a private worker Site with a D1 binding.');
const assets={};
function add(prefix){
  for(const entry of fs.readdirSync(prefix,{withFileTypes:true})){
    const file=path.join(prefix,entry.name);
    if(entry.isDirectory()){add(file);continue;}
    const type={'.html':'text/html; charset=utf-8','.txt':'text/plain; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8'}[path.extname(file)];
    if(!type||!entry.isFile())continue;
    let data=fs.readFileSync(file);
    if(file==='frontend/index.html'){
      let doc=data.toString('utf8').replace('<head>','<head>\n<meta name="radar-private" content="yes">\n<meta name="robots" content="noindex,nofollow">')
        .replaceAll('?v=670','?v=pair2').replace('Клиент-радар — Violet Workspace','Клиент-радар · Команда').replace('Клиент-радар · личная CRM для веб-разработчика','Клиент-радар · Закрытая версия')
        .replace(/Лиды хранятся только в этом браузере\.[^<]+/,'В общей CRM карточки и комментарии хранятся на сервере.');
      if(!doc.includes('./js/team.js'))throw Error('Missing private client');
      data=Buffer.from(doc);
    }
    assets[file.slice('frontend'.length)]=[type,gzipSync(data,{level:9}).toString('base64')];
  }
}
add('frontend');
const bundled=['validation','team','worker'].map(name=>read('server/'+name+'.mjs').replace(/^import .*?;$/gm,'').replace(/^export (?!default)/gm,'')).join('\n');
const worker=bundled+'\nconst FILES='+JSON.stringify(assets)+';\n';
fs.mkdirSync('dist/server',{recursive:true});fs.mkdirSync('dist/.openai',{recursive:true});
fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
fs.cpSync('drizzle','dist/drizzle',{recursive:true});
fs.writeFileSync('dist/server/index.js',worker);
const mod=await import('../dist/server/index.js');
if(typeof mod.default?.fetch!=='function')throw Error('No worker fetch handler');
const test=async route=>mod.default.fetch(new Request('https://radar.example.org'+route),{});
const entry=await test('/');
if(entry.status!==200||!(await entry.text()).includes('name="radar-private"'))throw Error('Invalid entry');
for(const [route,[type]] of Object.entries(assets)){
  const r=await test(route);
  if(r.status!==200||r.headers.get('Content-Type')!==type||!(await r.arrayBuffer()).byteLength)throw Error(route);
}
if((await test('/server/team.mjs')).status!==404||(await test('/api/team')).status!==405)throw Error('Server isolation');
console.log('Worker verified',Object.keys(assets).length,'assets, compressed bytes',gzipSync(worker).length);
