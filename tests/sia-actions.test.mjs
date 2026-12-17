import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../real/index.html',import.meta.url),'utf8');
const js=readFileSync(new URL('../real/app-v17.js',import.meta.url),'utf8');
const sw=readFileSync(new URL('../real/sw.js',import.meta.url),'utf8');
for(const id of ['pfActions','pfAddFile','pfSmartFile','importFile','pfGoogleHome'])assert.equal([...html.matchAll(new RegExp('id="'+id+'"','g'))].length,1);
assert.match(html,/accept="\.json,\.pdf,\.csv,\.ofx,\.txt/);
assert.match(html,/app-v17\.js/);assert.match(sw,/pf-real-shell-v12/);
const start=js.indexOf('async function pfSmartKind('),end=js.indexOf("$('#pfAddFile').onclick=",start);
assert.ok(start>=0&&end>start);
const calls=[],ctx={toast:message=>calls.push(['message',message]),importLocalBackup:async f=>calls.push(['backup',f.name]),handleBankImport:async(f,kind)=>calls.push(['bank',f.name,kind]),render:()=>calls.push(['render']),page:'home'};
vm.runInNewContext(js.slice(start,end),ctx);
const file=(name,body)=>Object.assign(new Blob([body]),{name});
const examples=[
 ['fatura.txt','%PDF-1.7\n','pdf'],
 ['extrato.pdf','Data;Descrição;Valor\n2026-12-01;Teste;10,00','csv-semicolon'],
 ['extrato.txt','Date,Description,Amount\n2026-12-01,Teste,10','csv-comma'],
 ['extrato.csv','OFXHEADER:100\n<OFX><BANKMSGSRSV1>','ofx'],
 ['extrato.txt','<?xml version="1.0"?><OFX>','ofx']
];
for(const [name,body,kind] of examples){await ctx.pfSmartImport(file(name,body));assert.deepEqual(calls.at(-1),['bank',name,kind]);}
assert.equal(ctx.page,'importer');
await ctx.pfSmartImport(file('backup.txt','{"profile":{},"incomeSources":[]}'));assert.deepEqual(calls.at(-1),['backup','backup.txt']);
await ctx.pfSmartImport(file('falso.pdf','texto qualquer'));assert.equal(calls.at(-1)[0],'message');
await ctx.pfSmartImport(file('falso.csv','nome;cidade\nA;B'));assert.equal(calls.at(-1)[0],'message');
assert.match(js,/if\(pfIsBP\(lines\)\)/);
assert.match(js,/pfValidateBackup\(parsed\)/);
assert.match(js,/pfBeforeReplace\(raw\)/);
const parserStart=js.indexOf('async function parseBankFile('),parserEnd=js.indexOf('function reviewImport(',parserStart);
assert.ok(parserStart>=0&&parserEnd>parserStart);
ctx.parseOFX=()=>['ofx'];ctx.parseDelimited=(text,sep)=>[sep];ctx.extractPdfLines=async()=>['BP'];ctx.pfIsBP=()=>true;ctx.pfParseBP=()=>({test:true});
vm.runInNewContext(js.slice(parserStart,parserEnd),ctx);
assert.equal((await ctx.parseBankFile(file('extrato.pdf',examples[1][1]))).transactions[0],';');
assert.equal((await ctx.parseBankFile(file('extrato.txt',examples[2][1]))).transactions[0],',');
assert.equal((await ctx.parseBankFile(file('extrato.csv',examples[3][1]))).transactions[0],'ofx');
assert.equal((await ctx.parseBankFile(file('contracheque.txt','%PDF-1.7\n'))).payroll.test,true);
await assert.rejects(()=>ctx.parseBankFile(file('falso.pdf','texto qualquer')),/Formato não suportado/);
console.log('SIA: assinatura real, documentos renomeados, roteamento aos leitores e rejeição de conteúdo incompatível aprovados.');

for(const bytes of [[255,216,255,0],[137,80,78,71,13,10,26,10]]){
 const photo=file('imagem.txt',new Uint8Array(bytes));assert.equal(await ctx.pfSmartKind(photo),'image');
 await ctx.pfSmartImport(photo);assert.deepEqual(calls.at(-1),['bank','imagem.txt','image']);
}
ctx.pfIsBP=()=>false;ctx.pfBpText=v=>v.toUpperCase();ctx.extractImage=async()=>['COMPROVANTE FICTICIO','TOTAL 92,00'];
ctx.parseBBPdf=()=>{throw Error('Documento genérico não é fatura');};
const generic=await ctx.parseBankFile(file('imagem.png',new Uint8Array([137,80,78,71,13,10,26,10])),'image');
assert.deepEqual([...generic.documentLines],['COMPROVANTE FICTICIO','TOTAL 92,00']);assert.equal(generic.transactions.length,0);
ctx.extractPdfLines=async()=>['COMPROVANTE FICTICIO','TOTAL 92,00'];
assert.equal((await ctx.parseBankFile(file('doc.pdf','%PDF-1.4'),'pdf')).transactions.length,0);
console.log('OCR: assinatura JPEG/PNG e documentos genéricos não tratados como faturas.');
