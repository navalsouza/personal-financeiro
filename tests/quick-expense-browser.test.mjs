import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

const origin='https://personal-financeiro.pages.dev',key='personalFinanceiro.real.v1';
const files=new Map(await Promise.all(['index.html','app-v17.js','install-v1.js','quick-expense-v1.js'].map(async x=>[x,await readFile(new URL('../real/'+x,import.meta.url))])));
const browser=await chromium.launch({executablePath:process.env.SIA_CHROME_PATH||undefined});
try{
 for(const width of [390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
  const external=[];
  await ctx.addInitScript(key=>{
   const d=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   const tx={id:'bank-old',description:'Mercadinho Exemplo',source:'OFX',value:20,date:d,month:d.slice(0,7),kind:'purchase',countAsExpense:true,category:'Supermercado'};
   window.pfTestOld=tx;
   if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({profile:{name:'Flávio teste'},incomeSources:[],transactions:[tx]}));
  },key);
  await ctx.route('**/*',route=>{
   const {origin:o,pathname:p}=new URL(route.request().url()),name=p.replace(/^\/real\//,'')||'index.html';
   if(o===origin&&files.has(name))return route.fulfill({contentType:name.endsWith('.js')?'application/javascript':'text/html',body:files.get(name)});
   if(o!==origin&&!o.includes('accounts.google.com'))external.push(o);
   return route.abort();
  });
  const page=await ctx.newPage(), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/real/');
  await page.getByRole('button',{name:'Lançar gasto'}).click();
  const dialog=page.getByRole('dialog'),text=dialog.getByRole('textbox'),state=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  assert.ok((await dialog.boundingBox()).width<width);
  await text.fill('mercado');await text.press('Enter');
  await dialog.getByText('Não encontrei uma compra clara', {exact:false}).waitFor();
  assert.equal((await state()).transactions.length,1);
  await text.fill('87,40 no mercado no Pix');await text.press('Enter');await text.press('Enter');
  await dialog.getByText('Salvo neste aparelho', {exact:false}).waitFor();
  let s=await state();assert.equal(s.transactions.length,2);
  assert.equal(s.transactions[1].value,87.4);assert.equal(s.transactions[1].category,'Supermercado');assert.equal(s.transactions[1].payment,'Pix');
  assert.deepEqual(s.transactions[0],await page.evaluate(()=>window.pfTestOld));
  await text.fill('20 no mercado no Pix');await text.press('Enter');await text.press('Enter');
  await dialog.getByText('Já existe um gasto', {exact:false}).waitFor();assert.equal((await state()).transactions.length,2);
  await dialog.getByRole('button',{name:'É outra compra, lançar'}).click();
  assert.equal((await state()).transactions.length,3);
  await dialog.getByRole('button',{name:'Desfazer último'}).click();
  s=await state();assert.equal(s.transactions.length,3);assert.equal(s.transactions[2].countAsExpense,false);assert.ok(s.transactions[2].quickCancelledAt);
  await dialog.getByRole('button',{name:'Fechar'}).click();
  await page.reload();assert.equal((await state()).transactions.length,3);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  await ctx.close();
 }
}finally{await browser.close();}
console.log('Chat no Personal: celular e PC, lançamento, gesto repetido, alerta de duplicidade, desfazer, histórico e recarga.');
