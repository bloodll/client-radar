/* build.mjs packages the worker, service and trusted assets together. */
import {teamApi} from './team.mjs';
function serve(path){
  const file=FILES[path];
  if(!file||!Object.hasOwn(FILES,path))return new Response('Страница не найдена',{status:404});
  const [type,data]=file;
  const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),c=>c.charCodeAt(0));
  const body=new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
  const headers={'Content-Type':type,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'Cache-Control':path==='/index.html'?'private, no-store':'private, max-age=300',
    'Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.tile.openstreetmap.org https://tile.openstreetmap.org; font-src 'self' data:; connect-src 'self' https:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'"};
  return new Response(body,{headers});
}
export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(path==='/api/team')return teamApi(request,env);
    if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
    const result=serve(path==='/'?'/index.html':path);
    return request.method==='HEAD'?new Response(null,{status:result.status,headers:result.headers}):result;
  }
};
