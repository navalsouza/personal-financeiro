import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {syntheticOfx,syntheticPdfLines} from './account-statement.test.mjs';
const paths=['index.html','app-v17.js','account-statement-v1.js','install-v1.js','quick-expense-v1.js','quick-capture-v1.js','voice-local-v1.js'];
const files=new Map(paths.map(x=>[x,readFileSync(new URL('../real/'+x,import.meta.url))]));
const origin='https://personal-financeiro.pages.dev',key='personalFinanceiro.real.v1';
const fixture={profile:{name:'Fictício'},incomeSources:[],
 incomeEntries:[{id:'pay',value:1000,date:'2026-02-03',month:'2026-02'},{id:'january',value:500,date:'2026-01-03',month:'2026-01'}],
 transactions:[{id:'card',kind:'payment',source:'Banco do Brasil / Ourocard',countAsExpense:false,value:300,date:'2026-02-04',month:'2026-02'},
 {id:'charge',kind:'purchase',source:'Banco do Brasil / Ourocard',value:60,date:'2026-02-10',statementMonth:'2026-02',category:'Compras'},
 {id:'chat',kind:'purchase',source:'Chat',value:45,date:'2026-02-09',month:'2026-02',category:'Supermercado'}]};
const browser=await chromium.launch({executablePath:process.env.SIA_CHROME_PATH||undefined});
try{
 for(const width of [390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:820},serviceWorkers:'block'});
  await ctx.addInitScript(({key,fixture})=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(fixture));},{key,fixture});
  await ctx.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
   const n=u.pathname==='/real/'?'index.html':u.pathname.replace('/real/','');
   if(n==='pdf-reader.html')return route.fulfill({contentType:'text/html',body:`<!doctype html><meta charset="utf-8"><script>
    addEventListener('message',e=>{
     if(e.source!==parent||e.data?.type!=='pf-pdf-extract')return;
     const broken=new Uint8Array(e.data.buffer).at(-1)===88;
     parent.postMessage({type:'pf-pdf-result',id:e.data.id,scans:[],lines:${JSON.stringify(syntheticPdfLines)}.map(x=>broken?x.replace('34,50 D','30,00 D'):x)},'*');
    });parent.postMessage({type:'pf-pdf-ready'},'*');
    </script>`});
   if(!files.has(n))return route.abort();
   return route.fulfill({body:files.get(n),contentType:n.endsWith('.html')?'text/html':'application/javascript'});
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(9000);await page.goto(origin+'/real/');
  const front=page.locator('.pf-month-head #pfBankCompare-home');
  const docs=page.locator('section.card').filter({has:page.getByRole('heading',{name:'Documentos e lançamentos'})});
  await front.getByText('Nenhum extrato guardado neste aparelho.').waitFor();
  await docs.getByRole('button',{name:'Adicionar extrato',exact:true}).waitFor();
  const launch=page.getByRole('button',{name:'Lançar gasto'}),d=page.locator('#pfQuickDialog');
  const data=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  const send=async(file)=>{if(!await d.isVisible())await launch.click();await d.getByRole('button',{name:'Anexar',exact:true}).click();const chooser=page.waitForEvent('filechooser');await d.getByRole('button',{name:'Arquivos',exact:true}).click();await (await chooser).setFiles(file);};
  const ofx={name:'conta-ficticia.ofx',mimeType:'application/x-ofx',buffer:Buffer.from(syntheticOfx)};
  await send(ofx);
  await page.getByRole('heading',{name:'Revisar extrato da conta'}).waitFor();
  assert.match(await page.locator('#modal').innerText(),/2 possível\(is\) correspondência/);
  assert.deepEqual(await data(),fixture);
  await page.getByRole('button',{name:'Guardar extrato',exact:true}).click();
  await front.getByText('Entrou na conta',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('Mês consultado').inputValue(),'2026-02');
  let latest=await data();assert.equal(latest.bankStatements.length,1);
  assert.deepEqual(latest.transactions,fixture.transactions);assert.deepEqual(latest.incomeEntries,fixture.incomeEntries);
  await send(ofx);
  await page.getByRole('heading',{name:'Extrato já registrado'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Guardar extrato'}).isVisible(),false);
  await page.locator('#pfStatementClose').click();
  await send({name:'conta-mal.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\nX')});
  await d.getByText('A soma não confere com o saldo informado pelo BB.',{exact:false}).waitFor();
  assert.deepEqual(await data(),latest);
  await send({name:'conta-bb.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\nT')});
  await page.getByRole('heading',{name:'Revisar extrato da conta'}).waitFor();
  await page.getByText('As datas coincidem com outro extrato.',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Guardar extrato',exact:true}).click();
  await d.waitFor({state:'hidden'});
  latest=await data();assert.equal(latest.bankStatements.length,2);
  assert.match(await front.innerText(),/1.000,00/);
  assert.doesNotMatch(await front.innerText(),/2.000,00/);
  assert.match(await front.innerText(),/Outros extratos do mês não foram somados/);
  assert.match(await page.locator('#pfHomeSpent').innerText(),/105,00/);
  await docs.getByRole('button',{name:'Abrir extrato',exact:true}).click();
  await page.locator('#pfStatementClose').waitFor();
  await page.locator('#pfStatementClose').click();
  assert.ok(await front.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.getByLabel('Mês consultado').selectOption('2026-01');
  await front.getByRole('button',{name:'Abrir último extrato'}).waitFor();
  assert.doesNotMatch(await front.innerText(),/1.000,00/);
  await page.getByLabel('Mês consultado').selectOption('2026-02');
  await page.locator('#nav [data-page=income]').click();
  assert.match(await page.locator('#pfBankCompare-income').innerText(),/1 de 1/);
  await page.locator('#nav [data-page=budget]').click();
  assert.match(await page.locator('#pfBankCompare-budget').innerText(),/494,50/);
  assert.match(await page.locator('#pfBankCompare-budget').innerText(),/34,50/);
  await page.locator('#nav [data-page=debts]').click();
  assert.match(await page.locator('#pfBankCompare-debts').innerText(),/300,00/);
  assert.match(await page.locator('#pfBankCompare-debts').innerText(),/1 de 1/);
  assert.deepEqual((await data()).transactions,fixture.transactions);
  await page.reload();await front.waitFor();
  assert.deepEqual(await data(),latest);
  const moves=[['20260208','-45.00','Compra no débito Supermercado'],['20260211','-18.00','Compra no débito Farmácia'],
   ['20260212','-60.00','Compra com cartão de crédito Teste'],['20260212','-70.00','Pix enviado Teste']];
  const extra=moves.map(([date,value,label],i)=>'<STMTTRN><DTPOSTED>'+date+'<TRNAMT>'+value+'<FITID>extra'+i+'<NAME>'+label+'</STMTTRN>').join('');
  const newer={...ofx,name:'conta-ficticia-estendida.ofx',buffer:Buffer.from(syntheticOfx.replace('</BANKTRANLIST>',extra+'</BANKTRANLIST>').replace('605.50','412.50').replace('20260207000000</LEDGERBAL>','20260212000000</LEDGERBAL>'))};
  await send(newer);
  await page.getByRole('button',{name:'Guardar extrato',exact:true}).click();
  await front.getByText('Entrou na conta',{exact:true}).waitFor();
  assert.match(await page.locator('#pfHomeSpent').innerText(),/123,00/);
  const categories=page.locator('section.card').filter({has:page.getByRole('heading',{name:'Maiores categorias',exact:true})});
  assert.match(await categories.innerText(),/Saúde\s+R\$\s*18,00/);
  assert.match(await categories.innerText(),/1 de 1 coincidem/);
  assert.match(await categories.innerText(),/1 possível\(is\) duplicidade/);
  await categories.getByText('Ver conferência do extrato',{exact:true}).click();
  await categories.getByText('Compra no débito Farmácia',{exact:false}).waitFor();
  await page.locator('#nav [data-page=budget]').click();
  await page.getByText('Compras só no extrato: R$ 18,00.',{exact:false}).waitFor();
  assert.deepEqual((await data()).transactions,fixture.transactions);
  assert.deepEqual((await data()).incomeEntries,fixture.incomeEntries);
  assert.deepEqual((await data()).bankStatements.slice(0,2),latest.bankStatements);
  await ctx.close();
 }
}finally{await browser.close();}
console.log('Clipes OFX/PDF: revisar, conferir saldos, guardar sem alterar renda/gastos, evitar repetição e mostrar um único extrato.');
