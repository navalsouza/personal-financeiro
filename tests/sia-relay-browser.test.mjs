import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const origin='https://personal-financeiro.pages.dev';
const html=readFileSync(new URL('../real/index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../real/app-v17.js',import.meta.url),'utf8');
const browser=await chromium.launch({executablePath:process.env.SIA_CHROME_PATH||undefined});
try {
 for(const viewport of [{width:390,height:844},{width:1400,height:900}]){
  const context=await browser.newContext({viewport,serviceWorkers:'block',timezoneId:'UTC'});
  await context.addInitScript(()=>{
   window.siaTest={storage:JSON.stringify(localStorage),tick:null};
   const setIntervalReal=window.setInterval.bind(window);
   window.setInterval=(fn,ms,...args)=>{
    if(ms===60000)window.siaTest.tick??=fn;
    return setIntervalReal(fn,ms,...args);
   };
  });
  let receipts=0;
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  await context.route('**/*',async route=>{
   const {pathname,origin:host,searchParams}=new URL(route.request().url());
   if(host===origin&&pathname==='/real/')return route.fulfill({contentType:'text/html',body:html});
   if(host===origin&&pathname==='/real/app-v17.js')return route.fulfill({contentType:'application/javascript',body:app});
   if(host==='https://accounts.google.com'&&pathname==='/gsi/client')return route.fulfill({contentType:'application/javascript',body:`
    let login;
    window.google={accounts:{id:{initialize:({callback})=>{login=callback},renderButton:node=>{
     const button=document.createElement('button');button.textContent='Google fictício';
     button.onclick=()=>login({credential:'ficticio'});node.append(button);
    }}}};`});
   if(pathname==='/v1/business-summary'){
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'authorization','access-control-allow-methods':'GET'};
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
    assert.equal(route.request().method(),'GET');
    assert.equal(route.request().headers().authorization,'Bearer ficticio');
    const month=searchParams.get('month');
    receipts++;
    return route.fulfill({headers,json:{observedAt:receipts===1?'2026-12-19T11:02:03Z':'2026-12-19T11:04:03Z',summary:{format:'central-personal-summary-v1',month,exportedAt:'2026-12-19T11:00:00.000Z',sales:50000,labor:2000,expenses:1000,cmv:null,purchases:5000,operatingResult:null}}});
   }
   return route.abort();
  });
  await page.goto(origin+'/real/');
  const fallback=page.locator('#pfSiaFallback'),manual=fallback.locator('[data-action="pf-open-central"]');
  assert.equal(await fallback.getAttribute('open'),null);
  assert.equal(await manual.isVisible(),false);
  assert.equal(receipts,0);
  await page.getByRole('button',{name:'Google fictício'}).click();
  await page.locator('#pfSiaSummary').getByText('Faturamento').waitFor();
  assert.match(await page.locator('#pfSiaStatus').textContent(),/08:02:03/);
  await page.evaluate(()=>window.siaTest.tick());
  await page.getByText(/08:04:03/).waitFor();
  assert.equal(await page.locator('#pfSiaSummary table').count(),1);
  await page.locator('#nav [data-page="income"]').click();
  await page.locator('#pfSiaSummary').getByText('Faturamento').waitFor();
  await fallback.locator('summary').click();
  assert.equal(await manual.isVisible(),true);
  assert.equal(await page.evaluate(()=>JSON.stringify(localStorage)===window.siaTest.storage),true);
  await context.close();
 }
} finally {await browser.close();}
console.log('Tela real do Personal em celular e computador: resumo automático e opções manuais recolhidas, sem gravação.');

await import('./period-overview-browser.test.mjs');
