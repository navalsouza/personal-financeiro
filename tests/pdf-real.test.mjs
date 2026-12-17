// Browser test with generated synthetic document. No real financial data or production access.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
const origin='https://personal-financeiro.pages.dev';
const read=name=>readFileSync(new URL('../real/'+name,import.meta.url),'utf8');
const app=read('app-v17.js');
function part(a,b){const start=app.indexOf(a),end=app.indexOf(b,start+1);assert.ok(start>=0&&end>start);return app.slice(start,end)}
const fixture=part('function parseMoneyBR(','function normalizeDesc(')+part('async function extractPdfLines(','function parseBBPdf(')+part('function pfBpText(','function pfBpHistory(')+'\nwindow.readBP=async f=>{const lines=await extractPdfLines(f);return {lines,recognized:pfIsBP(lines),data:pfParseBP(lines)}};';
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({serviceWorkers:'block'});
const page=await context.newPage(),errors=[],blocked=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errors.push(m.text())});
await context.route('**/*',async route=>{
 const req=route.request(),u=new URL(req.url());
 if(req.method()==='GET'&&u.origin===origin){
  if(u.pathname==='/real/test-fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><script src="test-fixture.js"></script>'});
  if(u.pathname==='/real/test-fixture.js')return route.fulfill({contentType:'text/javascript',body:fixture});
  if(u.pathname==='/real/pdf-reader.html')return route.fulfill({contentType:'text/html',body:read('pdf-reader.html')});
  if(u.pathname==='/real/pdf-reader-v1.js')return route.fulfill({contentType:'text/javascript',body:read('pdf-reader-v1.js')});
  if(u.pathname==='/favicon.ico')return route.fulfill({status:204,body:''});
 }
 if(req.method()==='GET'&&u.origin==='https://cdn.jsdelivr.net'&&['pdf.min.mjs','pdf.worker.min.mjs'].some(n=>u.pathname==='/npm/pdfjs-dist@5.4.624/build/'+n))return route.continue();
 blocked.push(req.method()+' '+req.url());return route.abort();
});
function makePdf(lines){
 const stream=Buffer.from('BT /F1 12 Tf 50 780 Td '+lines.map((line,i)=>(i?'0 -24 Td ':'')+'('+line.replace(/[\\()]/g,'\\$&')+') Tj').join('\n')+' ET\n','ascii');
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',Buffer.concat([Buffer.from('<< /Length '+stream.length+' >>\nstream\n'),stream,Buffer.from('endstream')])];
 const chunks=[Buffer.from('%PDF-1.4\n')],offsets=[0];let pos=chunks[0].length;
 for(let i=0;i<objects.length;i++){offsets.push(pos);const obj=Buffer.concat([Buffer.from((i+1)+' 0 obj\n'),Buffer.from(objects[i]),Buffer.from('\nendobj\n')]);chunks.push(obj);pos+=obj.length}
 chunks.push(Buffer.from('xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF\n'));
 return Buffer.concat(chunks).toString('base64');
}
const lines=['MARINHA DO BRASIL - PAPEM - FICTICIO','BILHETE DE PAGAMENTO','MES DE PAGAMENTO: NOVEMBRO / 2026','ESTADO: EM PAGAMENTO','DESCRICAO PAGAMENTOS DESCONTOS','SOLDO 1.000,00 -','FUSMA - 50,00','TOTAL PAGAMENTO TOTAL DESCONTO TOTAL LIQUIDO','R$ 1.000,00 R$ 50,00 R$ 950,00'];
try{
 await page.goto(origin+'/real/test-fixture.html');
 const readBP=pdf=>page.evaluate(async b64=>window.readBP(new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],'bp-ficticio.pdf',{type:'application/pdf'})),pdf);
 const result=await readBP(makePdf(lines));
 assert.equal(result.recognized,true);assert.equal(result.data.month,'2026-11');
 assert.equal(result.data.gross,100000);assert.equal(result.data.deductions,5000);assert.equal(result.data.net,95000);assert.equal(result.data.rows.length,2);
 await assert.rejects(()=>readBP(makePdf(lines.map(x=>x.replace('R$ 950,00','R$ 951,00')))),/Rubricas não conferem/);
 assert.deepEqual(blocked,[]);
 console.log('PDF real fictício: leitura no iframe isolado, identificação PAPEM, competência, rubricas, totais e rejeição de inconsistência aprovados.');
}catch(e){console.error('Diagnóstico:',errors,blocked);throw e}finally{await browser.close()}
