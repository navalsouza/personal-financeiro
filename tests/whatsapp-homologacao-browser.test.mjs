import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fixture, today} from './whatsapp-fixtures.mjs';
import {buildHomologacao,stageOrigin,stageApiOrigin,stageKey} from '../scripts/build-whatsapp-homologacao.mjs';

const clientId='123456789123-testeexclusivosemcredencialreal.apps.googleusercontent.com';
await assert.rejects(buildHomologacao({clientId,origin:'https://personal-financeiro.pages.dev'}),/origens dedicadas/);
await assert.rejects(buildHomologacao({clientId,apiOrigin:'https://sia-relay-producao.cb-souza03.workers.dev'}),/origens dedicadas/);
await assert.rejects(buildHomologacao({clientId:'813189699634-kavqlsrb1sa3m0aeb5anhahd2oqhh6ba.apps.googleusercontent.com'}),/separado da produção/);
const files=await buildHomologacao({clientId});
const staging=fixture();
Object.assign(staging.env,{PF_ORIGIN:stageOrigin,PF_WA_MODE:'pilot'});
// The pilot record may be supplied from a manually verified, fictitious D1 row. It is never copied to the built site.
const observed=process.env.PF_WA_TEST_RECORD?JSON.parse(process.env.PF_WA_TEST_RECORD):
 {description:'Sample-only',cents:8740,category:'Supermercados',payment:'Pix',date:today};
assert.equal(observed.date,today,'Only a current synthetic verification record may enter this disposable test.');
assert.equal((await staging.query('google-owner-fixture','https://personal-financeiro.pages.dev')).status,403);
assert.equal((await staging.query('not-the-owner',stageOrigin)).status,403);
const b=await chromium.launch({executablePath:process.env.SIA_CHROME_PATH||undefined});
const forbidden=[];
const contexts=[];
let requireRelogin=false;
const insert=()=>staging.db.prepare("INSERT INTO pf_wa_intake(event_id,status,cents,description,category,payment,purchase_date,pilot) VALUES ('known-fictitious-intake','saved',?,?,?,?,?,1)").run(observed.cents,observed.description,observed.category,observed.payment,observed.date);
try{
 for(const viewport of [{width:1440,height:900},{width:390,height:850}]){
  const ctx=await b.newContext({viewport,serviceWorkers:'block'});
  await ctx.addInitScript(key=>{
   localStorage.setItem('personalFinanceiro.real.v1','preserve-production-storage-sentinel');
   const localFake=JSON.stringify({profile:{name:'Perfil apenas de teste'},expenses:[{id:1,name:'Histórico local de teste',cat:'Livre',value:15}],transactions:[]});
   localStorage.setItem(key,localFake);window.testHistory=localFake;
  },stageKey);
  const page=await ctx.newPage();
  await page.clock.install({time:new Date()});
  await ctx.route('**/*',async r=>{
   const req=r.request(),url=new URL(req.url());
   const path=url.pathname==='/real/'?'real/index.html':url.pathname.slice(1);
   if(url.origin===stageOrigin&&files.has(path)){
    const ext=path.split('.').at(-1);
    return r.fulfill({contentType:{html:'text/html; charset=utf-8',js:'application/javascript',png:'image/png',webmanifest:'application/manifest+json'}[ext],body:files.get(path)});
   }
   if(url.origin==='https://accounts.google.com'&&url.pathname==='/gsi/client')return r.fulfill({contentType:'application/javascript',body:`
    window.google={accounts:{id:{initialize(config){if(config.client_id!==${JSON.stringify(clientId)})throw Error('client incorreto');this.receive=config.callback},renderButton(node){const el=document.createElement('button');el.textContent='Google de teste';el.onclick=()=>this.receive({credential:'google-owner-fixture'});node.append(el)}}}};`});
   if(url.origin===stageApiOrigin&&url.pathname==='/v1/whatsapp-expenses'){
    const auth=req.headers().authorization;
    const headers={...req.headers(),origin:stageOrigin};
    if(requireRelogin&&auth)headers.authorization='Bearer rejected';
    const resp=await staging.worker.fetch(new Request(req.url(),{method:req.method(),headers}),staging.env);
    return r.fulfill({status:resp.status,headers:Object.fromEntries(resp.headers),body:await resp.text()});
   }
   if(url.origin!==stageOrigin)forbidden.push(url.origin);
   return r.abort();
  });
  await page.goto(stageOrigin+'/real/');
  const panel=page.locator('#pfWaPanel');
  assert.equal(await panel.locator('li').count(),0);
  await page.getByRole('button',{name:'Google de teste'}).click();
  await panel.getByText('0 compras neste mês').waitFor();
  contexts.push({ctx,page,panel});
 }
 // Insert only into the private memory replica after both screens are already open.
 insert();
 for(const {page,panel} of contexts){
  await page.clock.runFor(60010);
  await panel.getByText('1 compra neste mês').waitFor();
  await panel.getByText('Ver lançamentos').click();
  assert.equal(await panel.getByText(observed.description,{exact:true}).count(),1);
  assert.match(await panel.innerText(),new RegExp((observed.cents/100).toFixed(2).replace('.',',')));
  assert.equal(await page.evaluate(k=>localStorage.getItem(k)===window.testHistory,stageKey),true);
  assert.equal(await page.evaluate(()=>localStorage.getItem('personalFinanceiro.real.v1')),'preserve-production-storage-sentinel');
 }
 const phone=contexts[1];
 await phone.ctx.setOffline(true);
 await phone.page.clock.runFor(60010);
 await phone.panel.getByText('Sem internet.',{exact:false}).waitFor();
 await phone.ctx.setOffline(false);
 await phone.panel.getByText('Conferido às',{exact:false}).waitFor();
 requireRelogin=true;
 await phone.page.clock.runFor(60010);
 await phone.panel.getByText('Conta sem acesso',{exact:false}).waitFor();
 assert.equal(await phone.panel.locator('li').count(),0);
 requireRelogin=false;
 await phone.page.getByRole('button',{name:'Google de teste'}).click();
 await phone.panel.getByText('1 compra neste mês').waitFor();
 assert.deepEqual(forbidden,[]);
}finally{await b.close();}
console.log('Homologação: uma compra no celular e PC sem recarregar; rede retomada, sessão rejeitada limpa a tela, sem acesso a produção.');
