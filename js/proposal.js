'use strict';
// On-demand local PDF generator with embedded Cyrillic fonts.
Radar.proposal=(()=>{
  let resources;
  const asset=src=>new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='./vendor/'+src;script.onload=resolve;script.onerror=reject;document.head.append(script);
  });
  const clean=v=>String(v||'').normalize('NFC').replace(/[\u0000-\u0009\u000b-\u001f]/g,' ').replace(/[\u2010-\u2015\u2212]/g,'-')
    .replace(/[\u00a0\u202f]/g,' ').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu,'').trim();
  function price(){
    const kind=$('#ct').value,base=Number(BASE[kind])||0;
    const extras=$$('#ce input:checked').map(i=>i.value);
    const coefficient=Math.min(100,Math.max(.1,Number($('#cm').value)||1));
    const sum=(base+extras.reduce((s,k)=>s+(EXTRA[k]||0),0))*coefficient*Number($('#cs').value||1);
    const round=n=>Math.round(n/1000)*1000;
    const support=SUPP[$('#csm').value]||0;
    return {kind,extras,support,min:round(sum*.85),max:round(sum*1.2),total:Math.round(sum)};
  }
  function plain(p){
    return ['Предложение для «'+p.company+'»',p.project,p.body,'Стоимость проекта · '+p.price,p.support?'Поддержка · '+p.support:'',p.terms?'Срок · '+p.terms:'',p.author,p.contact].filter(Boolean).join('\n\n');
  }
  async function build(p){
    resources??=Promise.all([asset('jspdf.umd.min.js'),asset('noto-fonts.js')]);
    try{await resources;}catch{resources=null;throw Error('Не удалось открыть библиотеку PDF. Обнови приложение.');}
    const doc=new window.jspdf.jsPDF({unit:'mm',format:'a4',compress:true,putOnlyUsedFonts:true});
    for(const [w,font] of Object.entries(window.RadarPdfFonts)){
      doc.addFileToVFS('NotoSans-'+w+'.ttf',font);
      doc.addFont('NotoSans-'+w+'.ttf','Noto',w==='Bold'?'bold':'normal');
    }
    const ink='#1B1A32',muted='#585774',violet='#5A3CC4',soft='#F0EDFC';
    const font=(size=11,color=ink,bold=false)=>doc.setFont('Noto',bold?'bold':'normal').setFontSize(size).setTextColor(color);
    const left=20,width=170;
    const label='КОММЕРЧЕСКОЕ ПРЕДЛОЖЕНИЕ';
    let page=1,y=0;
    function header(first){
      const h=first?24:20;
      doc.setFillColor('#25213D').rect(0,0,210,h,'F');
      doc.setFillColor('#987CFF').circle(left+2.6,h/2,2.6,'F');
      doc.setFillColor('#25213D').circle(left+2.6,h/2,1.15,'F');
      font(8.5,'#F1EFFF',true).text(label,left+9,h/2+1.1);
      font(9,'#F1EFFF').text(new Date().toLocaleDateString('ru-RU'),190,h/2+1.2,{align:'right'});
      y=h+14;
    }
    function space(h){
      if(y+h>272){doc.addPage();page++;header(false);}
    }
    function paragraph(value,opts={}){
      const {size=11,color=ink,bold=false,col=left,extent=width,line=5.8,gap=3}=opts;
      const str=clean(value);if(!str)return;
      const lines=font(size,color,bold).splitTextToSize(str,extent);
      for(const row of lines){
        space(line);
        font(size,color,bold).text(row,col,y);y+=line;
      }
      y+=gap;
    }
    header(true);
    paragraph('Для «'+clean(p.company)+'»',{size:22,bold:true,line:10,gap:2});
    paragraph(p.project,{size:13,bold:true,color:violet,line:7,gap:3});
    doc.setDrawColor('#DBD9E7').setLineWidth(.3).line(left,y,190,y);y+=10;
    for(const chunk of clean(p.body).split('\n')){
      const s=chunk.trim();
      if(!s){y+=2;continue;}
      const title=/^#{1,2}\s/.test(s);
      if(title){space(19);y+=1;}
      paragraph(s.replace(/^#{1,2}\s/,''),title?{size:12.3,bold:true,line:6.5,color:violet,gap:1.6}:{gap:2});
    }
    let parts=[['Стоимость проекта',p.price],['Поддержка',p.support],['Срок',p.terms]].filter(([,v])=>clean(v));
    parts=parts.map(([k,v])=>[k,font(11,ink,true).splitTextToSize(clean(v),103)]);
    const height=parts.reduce((sum,[,lines])=>sum+Math.max(1,lines.length)*5.5+3,10);
    y+=2;space(height+6);
    doc.setFillColor(soft).roundedRect(left,y,width,height,3,3,'F');
    y+=9;
    for(const [k,lines] of parts){
      font(10,muted).text(k,left+6,y);
      for(const row of lines){font(11,ink,true).text(row,left+60,y);y+=5.5;}
      y+=3;
    }
    y+=9;
    const contact=clean([p.author,p.contact].filter(Boolean).join('\n'));
    if(contact){
      space(23);
      paragraph('Для связи',{size:10,color:violet,bold:true,gap:1});
      paragraph(contact,{size:11,bold:false});
    }
    for(let i=1;i<=page;i++){
      doc.setPage(i);doc.setDrawColor('#DEDBEB').line(left,279,190,279);
      font(8,muted).text('Предложение по разработке сайта',left,286);
      font(8,muted).text(i+' / '+page,190,286,{align:'right'});
    }
    doc.setProperties({title:'Предложение для '+clean(p.company),author:clean(p.author),subject:clean(p.project)});
    return doc;
  }
  async function download(p){
    const doc=await build(p);
    const name=clean(p.company).replace(/[\\/:*?"<>|]+/g,' ').replace(/\s+/g,'-').slice(0,60)||'Проект';
    downloadFile('КП-'+name+'-'+today()+'.pdf',doc.output('arraybuffer'),'application/pdf');
  }
  return {price,plain,build,download};
})();
