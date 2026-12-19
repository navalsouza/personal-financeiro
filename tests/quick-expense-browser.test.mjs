import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

const origin='https://personal-financeiro.pages.dev',key='personalFinanceiro.real.v1';
const files=new Map(await Promise.all(['index.html','app-v17.js','install-v1.js','quick-expense-v1.js','quick-capture-v1.js'].map(async x=>[x,await readFile(new URL('../real/'+x,import.meta.url))])));
const browser=await chromium.launch({executablePath:process.env.SIA_CHROME_PATH||undefined});
try{
 for(const width of [320,390,1440]){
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
  const launch=page.getByRole('button',{name:'Lançar gasto'}),dialog=page.getByRole('dialog'),text=dialog.getByRole('textbox'),state=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  assert.equal(await dialog.isVisible(),false);
  assert.equal(await page.locator('.topbar #pfQuickLaunch').count(),0);
  assert.equal((await launch.textContent()).trim(),'');
  assert.equal(await launch.evaluate(el=>getComputedStyle(el).position),'fixed');
  assert.equal(await launch.evaluate(el=>getComputedStyle(el).borderRadius),'50%');
  const rect=await launch.boundingBox();
  assert.equal(rect.width,60);assert.equal(rect.height,60);
  assert.ok(width-(rect.x+rect.width)>=12&&width-(rect.x+rect.width)<44);
  assert.ok(850-(rect.y+rect.height)>=12&&850-(rect.y+rect.height)<44);
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
  assert.deepEqual(await launch.boundingBox(),rect);
  await launch.focus();await launch.press('Enter');
  assert.equal(await text.evaluate(el=>document.activeElement===el),true);
  await text.press('Escape');assert.equal(await dialog.isVisible(),false);
  assert.equal(await launch.evaluate(el=>document.activeElement===el),true);
  await launch.click();
  assert.ok((await dialog.boundingBox()).width<width);
  assert.equal(await dialog.locator('.pf-quick-head').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(7, 94, 84)');
  assert.equal(await dialog.locator('#pfQuickSent').isVisible(),false);
  assert.ok(await dialog.getByText('Ex.: 87,40 no mercado no Pix').isVisible());
  assert.deepEqual(await dialog.evaluate(el=>{const h=el.querySelector('.pf-quick-head').getBoundingClientRect(),t=el.querySelector('.pf-quick-thread').getBoundingClientRect(),f=el.querySelector('form').getBoundingClientRect();return [h.bottom<=t.top,t.bottom<=f.top];}),[true,true]);
  await text.fill('mercado');await text.press('Enter');
  await dialog.getByText('Não encontrei uma compra clara', {exact:false}).waitFor();
  assert.equal((await state()).transactions.length,1);
  await text.fill('87,40 no mercado no Pix');await text.press('Enter');await text.press('Enter');
  await dialog.getByText('Salvo neste aparelho', {exact:false}).waitFor();
  assert.equal(await dialog.locator('#pfQuickSentText').textContent(),'87,40 no mercado no Pix');
  assert.match(await dialog.locator('#pfQuickSentTime').textContent(),/^\d{2}:\d{2}$/);
  assert.equal(await dialog.locator('#pfQuickSent').evaluate(el=>getComputedStyle(el).alignSelf),'flex-end');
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
