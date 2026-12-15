const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const ctx=vm.createContext({URL});
vm.runInContext(html.slice(html.indexOf('const SCAN_BAD='),html.indexOf('const scanNorm=')),ctx);
const input=JSON.parse(fs.readFileSync(0,'utf8'));
for(const [id,t] of Object.entries(input)){
 const info=ctx.scanExtract(t);
 input[id]=ctx.scanClosed(t)||info.website||info.unknownSite||!t.name&&!t['name:ru']
   ?null:Object.values(info.contacts).flat();
}
process.stdout.write(JSON.stringify(input));
