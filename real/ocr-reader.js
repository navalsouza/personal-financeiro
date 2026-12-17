(()=>{
'use strict';
const parentOrigin=new URL(location.href).origin;
let used=false;
async function extract(buffer,mime){
 if(buffer.byteLength>10*1024*1024)throw Error('Imagem maior que 10 MB.');
 const image=await createImageBitmap(new Blob([buffer],{type:mime}));
 let pixels;
 try{
  if(image.width*image.height>40000000)throw Error('Imagem muito grande. Reduza a resolução.');
  const scale=Math.min(1,2400/Math.max(image.width,image.height));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Não foi possível preparar a imagem.')),'image/png'));pixels=new Uint8Array(await blob.arrayBuffer());
 }finally{image.close()}
 if(!globalThis.Tesseract?.createWorker)throw Error('Biblioteca OCR indisponível.');
 const worker=await Tesseract.createWorker('por',1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js',corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0/',langPath:'https://cdn.jsdelivr.net/npm/@tesseract.js-data/por@1.0.0/4.0.0_best_int',cacheMethod:'none',workerBlobURL:true});
 try{
  const {data}=await worker.recognize(pixels);
  const lines=String(data.text||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  if(lines.length>5000||lines.join('').length>200000)throw Error('Texto reconhecido muito extenso.');
  if(!lines.length)throw Error('Nenhum texto legível. Fotografe novamente.');
  return lines;
 }finally{await worker.terminate()}
}
window.addEventListener('message',async e=>{
 if(e.source!==parent||e.origin!==parentOrigin||used||e.data?.type!=='pf-ocr-extract'||typeof e.data.id!=='string'||!(e.data.buffer instanceof ArrayBuffer)||!['image/jpeg','image/png'].includes(e.data.mime))return;
 used=true;const {id,buffer,mime}=e.data;
 try{const lines=await extract(buffer,mime);parent.postMessage({type:'pf-ocr-result',id,lines},parentOrigin)}
 catch(err){parent.postMessage({type:'pf-ocr-result',id,error:String(err?.message||err).slice(0,500)},parentOrigin)}
});
parent.postMessage({type:'pf-ocr-ready'},parentOrigin);
})();