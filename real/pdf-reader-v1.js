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
  if(pdf.numPages>200)throw Error('O PDF ultrapassa 200 páginas. Divida o documento.');
  const lines=[],scans=[];let chars=0,scanBytes=0;
  for(let p=1;p<=pdf.numPages;p++){
   const page=await pdf.getPage(p),tc=await page.getTextContent();
   const items=tc.items.filter(i=>typeof i.str==='string'&&i.transform&&i.str.trim()).map(i=>({s:i.str,x:i.transform[4],y:i.transform[5]})).sort((a,b)=>Math.abs(b.y-a.y)>2?b.y-a.y:a.x-b.x);
   if(!items.length){
    if(scans.length>=3)throw Error('PDF com mais de 3 páginas digitalizadas. Divida o documento antes de importar.');
    const initial=page.getViewport({scale:1}),scale=Math.min(4,2400/Math.max(initial.width,initial.height));
    if(!Number.isFinite(scale)||scale<=0)throw Error('Dimensões inválidas da página.');
    const viewport=page.getViewport({scale}),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
    const canvasContext=canvas.getContext('2d',{alpha:false});
    // Hidden frames may not receive animation frames. Print intent uses a non-visual scheduler.
    const render=page.render({canvas,canvasContext,viewport,background:'white',intent:'print',annotationMode:lib.AnnotationMode.DISABLE});
    let timeout;try{await Promise.race([render.promise,new Promise((_,reject)=>{timeout=setTimeout(()=>{render.cancel();reject(Error('Tempo limite ao renderizar página '+p+'.'));},25000)})])}finally{clearTimeout(timeout)}
    const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Não foi possível renderizar a página.')),'image/png'));
    const image=await blob.arrayBuffer();scanBytes+=image.byteLength;
    if(image.byteLength>10*1024*1024||scanBytes>20*1024*1024)throw Error('Páginas digitalizadas muito grandes. Divida o documento.');
    scans.push({at:lines.length,page:p,buffer:image});canvas.width=canvas.height=1;page.cleanup();continue;
   }
   let row=[],lastY=null;
   function flush(){if(!row.length)return;const line=row.sort((a,b)=>a.x-b.x).map(x=>x.s).join(' ');chars+=line.length;lines.push(line);row=[];if(chars>2000000||lines.length>50000)throw Error('Documento muito extenso. Divida o arquivo.');}
   for(const it of items){if(lastY!==null&&Math.abs(it.y-lastY)>2)flush();row.push(it);lastY=it.y;}flush();page.cleanup();
  }
  return {lines,scans};
 }finally{await task.destroy();}
}
window.addEventListener('message',async e=>{
 if(e.source!==parent||e.origin!==parentOrigin||used||e.data?.type!=='pf-pdf-extract'||typeof e.data.id!=='string'||!(e.data.buffer instanceof ArrayBuffer))return;
 used=true;const {id,buffer}=e.data;
 try{if(buffer.byteLength>20*1024*1024)throw Error('PDF maior que 20 MB.');const {lines,scans}=await extract(buffer);parent.postMessage({type:'pf-pdf-result',id,lines,scans},parentOrigin,scans.map(x=>x.buffer));}
 catch(err){parent.postMessage({type:'pf-pdf-result',id,error:String(err?.message||err).slice(0,500)},parentOrigin);}
});
parent.postMessage({type:'pf-pdf-ready'},parentOrigin);
})();