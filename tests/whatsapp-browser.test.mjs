import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {fixture,api,origin,today,month} from './whatsapp-fixtures.mjs';

const f=fixture(), sample='Gastei 87,40 no mercado, no Pix.';
assert.equal((await f.deliver('desktop-closed',sample)).status,200);
assert.equal((await f.deliver('desktop-closed',sample)).status,200);
assert.equal((await f.deliver('same-value-again',sample)).status,200);
const files={
 '/real/':readFileSync(new URL('../real/index.html',import.meta.url),'utf8').replace("connect-src ","connect-src "+api+" "),
 '/real/whatsapp-staged-v1.js':readFileSync(new URL('../real/whatsapp-staged-v1.js',import.meta.url),'utf8').replace("const PF_WA_ENDPOINT='';","const PF_WA_ENDPOINT='"+api+"/v1/whatsapp-expenses';"),
 '/real/app-v17.js':readFileSync(new URL('../real/app-v17.js',import.meta.url),'utf8')
};
const browser=await chromium.launch({executablePath:process.env.SIA_CHROME_PATH||undefined});
const key='personalFinanceiro.real.v1';
const commonHeaders={'access-control-allow-origin':origin,'access-control-allow-headers':'authorization','access-control-allow-methods':'GET,OPTIONS'};
try{
 const devices=[];
 // A backdated fixture crosses a statement month boundary with a different merchant label.
 const historicMonth=month==='2025-02'?'2024-02':'2025-02';
 const nextMonth=historicMonth.slice(0,4)+'-03';
 const seed=f.db.prepare("INSERT INTO pf_wa_intake (event_id,status,cents,description,category,payment,purchase_date) VALUES (?,'saved',? ,?,'Supermercados',?,?)");
 seed.run('historic01',6700,'Mercado Histórico','Pix',historicMonth+'-28');
 seed.run('historic02',6700,'Segunda compra','Débito',nextMonth+'-01');
 seed.run('historic03',4700,'Compra em dinheiro','Dinheiro',nextMonth+'-01');
 seed.run('historic04',5700,'Fora do prazo','Pix',historicMonth+'-24');
 const requestedMonths=[];
 let failHistoric=false;
 for(const width of [390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
  await ctx.addInitScript(key=>{
   const fixture=JSON.stringify({profile:{name:'Histórico fictício'},expenses:[{id:1,name:'Registro anterior',cat:'Livre',value:50}],transactions:[]});
   localStorage.setItem(key,fixture);window.beforePersonalWhatsAppTest=fixture;
   const interval=window.setInterval.bind(window);window.setInterval=(fn,ms,...args)=>{if(ms===60000)window.whatsAppFixtureTicks=(window.whatsAppFixtureTicks||[]).concat(fn);return interval(fn,ms,...args)};
  },key);
  const page=await ctx.newPage();page.setDefaultTimeout(10000);
  await ctx.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin===origin&&files[u.pathname])return route.fulfill({contentType:u.pathname.endsWith('/')?'text/html':'application/javascript',body:files[u.pathname]});
   if(u.origin===api){
    if(req.method()==='GET')requestedMonths.push(u.searchParams.get('month'));
    if(failHistoric&&u.searchParams.get('month')===historicMonth&&req.method()==='GET')return route.fulfill({status:503,headers:commonHeaders,json:{code:'unavailable'}});
    const headers={...req.headers(),origin};
    const response=await f.worker.fetch(new Request(req.url(),{method:req.method(),headers}),f.env);
    return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
   }
   if(u.hostname==='accounts.google.com'&&u.pathname==='/gsi/client')return route.fulfill({contentType:'application/javascript',body:`
    let callback; window.google={accounts:{id:{initialize:function(x){callback=x.callback},renderButton:function(el){const b=document.createElement('button');b.textContent='Identidade Google fictícia';b.onclick=()=>callback({credential:'google-owner-fixture'});el.append(b)}}}};
   `});
   if(u.pathname==='/v1/business-summary')return route.fulfill(req.method()==='OPTIONS'?{status:204,headers:commonHeaders}:{status:404,headers:commonHeaders,json:{code:'summary_missing'}});
   return route.abort();
  });
  await page.goto(origin+'/real/');
  await page.getByRole('button',{name:'Identidade Google fictícia'}).click();
  const panel=page.locator('#pfWaPanel');
  await panel.getByText('2 compras neste mês',{exact:false}).waitFor();
  assert.match(await panel.innerText(),/174,80/);
  await panel.getByText('Ver lançamentos',{exact:true}).click();
  assert.equal(await panel.getByText('Mercado',{exact:true}).count(),2);
  assert.equal(await page.evaluate(k=>localStorage.getItem(k)===window.beforePersonalWhatsAppTest,key),true);
  devices.push(page);
 }
 assert.equal((await f.deliver('new-while-open','12,00 lanche')).status,200);
 for(const page of devices){
  await page.evaluate(()=>window.whatsAppFixtureTicks.forEach(run=>run()));
  await page.locator('#pfWaPanel').getByText('3 compras neste mês',{exact:false}).waitFor();
  assert.match(await page.locator('#pfWaPanel').innerText(),/186,80/);
 }
 const phone=devices[0];
 await phone.locator('[data-page=importer]').click();
 const csv='data;descrição;valor\n'+today.split('-').reverse().join('/')+';MERCADO X OLD;-87,40\n';
 await phone.locator('#bankImportFile').setInputFiles({name:'extrato-ficticio.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await phone.getByText('Possível compra já registrada pelo WhatsApp.',{exact:false}).waitFor();
 assert.equal(await phone.locator('.imp-pick').isChecked(),false);
 await phone.locator('#bankReviewClose').click();
 const bankDate='01/03/'+historicMonth.slice(0,4);
 const past='data;descrição;valor\n'+bankDate+';ESTABELECIMENTO X;-67,00\n'+bankDate+';ESTABELECIMENTO Y;-47,00\n'+bankDate+';ESTABELECIMENTO Z;-57,00\n';
 const sendPast=()=>phone.locator('#bankImportFile').setInputFiles({name:'extrato-antigo-ficticio.csv',mimeType:'text/csv',buffer:Buffer.from(past)});
 await sendPast();
 await phone.getByText('Mercado Histórico',{exact:false}).waitFor();
 await phone.getByText('Segunda compra',{exact:false}).waitFor();
 assert.ok(requestedMonths.includes(historicMonth)&&requestedMonths.includes(nextMonth));
 assert.deepEqual(await Promise.all([0,1,2].map(i=>phone.locator('.imp-pick').nth(i).isChecked())),[false,true,true]);
 assert.match(await phone.locator('#pfWaReviewStatus').textContent(),/não prova/);
 await phone.locator('#bankReviewClose').click();
 failHistoric=true;
 await sendPast();
 await phone.locator('#pfWaReviewStatus').getByText('Conferência parcial do WhatsApp:',{exact:false}).waitFor();
 await phone.getByText('Segunda compra',{exact:false}).waitFor();
 assert.equal(await phone.getByText('Mercado Histórico',{exact:false}).count(),0);
 assert.equal(await phone.evaluate(k=>localStorage.getItem(k)===window.beforePersonalWhatsAppTest,key),true);
}finally{await browser.close();}
console.log('WhatsApp no app real de teste: dois aparelhos, atualização automática, alerta em extrato e histórico local intacto.');
