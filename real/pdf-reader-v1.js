(()=>{
'use strict';
const parentOrigin=new URL(location.href).origin;
const cdn='https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.624/build/';
let used=false;
async function extract(buffer){
 const lib=await import(cdn+'pdf.min.mjs');
 if(lib.version!=='5.4.624')throw Error('Versão do leitor inesperada.');
 lib.GlobalWorkerOptions.workerSrc=cdn+'pdf.worker.min.mjs';
 const task=lib.getDocument({data:new Uint8Array(buffer),isEvalSupported:false,enableScripting:false,useWasm:false,useWorkerFetch:false,disableFontFace:true,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,stopAtErrors:true});
 try{
  const pdf=await task.promise;
  if(pdf.numPages>200)throw Error('O PDF ultrapassa 200 páginas. Divida o extrato ou use CSV/OFX.');
  const lines=[];let chars=0;
  for(let p=1;p<=pdf.numPages;p++){
   const page=await pdf.getPage(p),tc=await page.getTextContent();
   const items=tc.items.filter(i=>typeof i.str==='string'&&i.transform&&i.str.trim()).map(i=>({s:i.str,x:i.transform[4],y:i.transform[5]})).sort((a,b)=>Math.abs(b.y-a.y)>2?b.y-a.y:a.x-b.x);
   let row=[],lastY=null;
   function flush(){if(!row.length)return;const line=row.sort((a,b)=>a.x-b.x).map(x=>x.s).join(' ');chars+=line.length;lines.push(line);row=[];if(chars>2000000||lines.length>50000)throw Error('Extrato muito extenso. Divida o arquivo.');}
   for(const it of items){if(lastY!==null&&Math.abs(it.y-lastY)>2)flush();row.push(it);lastY=it.y;}flush();page.cleanup();
  }
  if(!lines.length)throw Error('PDF sem camada de texto. Documentos digitalizados ainda precisam de reconhecimento de imagem.');
  return lines;
 }finally{await task.destroy();}
}
window.addEventListener('message',async e=>{
 if(e.source!==parent||e.origin!==parentOrigin||used||e.data?.type!=='pf-pdf-extract'||typeof e.data.id!=='string'||!(e.data.buffer instanceof ArrayBuffer))return;
 used=true;const {id,buffer}=e.data;
 try{if(buffer.byteLength>20*1024*1024)throw Error('PDF maior que 20 MB.');const lines=await extract(buffer);parent.postMessage({type:'pf-pdf-result',id,lines},parentOrigin);}
 catch(err){parent.postMessage({type:'pf-pdf-result',id,error:String(err?.message||err).slice(0,500)},parentOrigin);}
});
parent.postMessage({type:'pf-pdf-ready'},parentOrigin);
})();