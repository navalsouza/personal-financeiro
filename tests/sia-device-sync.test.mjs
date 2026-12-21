import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {chromium} from 'playwright';

const origin='https://personal-financeiro.pages.dev',key='personalFinanceiro.real.v1',account='ficticio';
const html=readFileSync(new URL('../real/index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../real/app-v17.js',import.meta.url),'utf8');
const quick=readFileSync(new URL('../real/quick-expense-v1.js',import.meta.url),'utf8');
const initial=vm.runInNewContext(app.slice(app.indexOf('const defaultState='),app.indexOf('let state=load();'))+';defaultState;');
initial.profile.name='Anotação inicial fictícia';
const marker='pf-real-snapshot-v1';
const drive=new Map();
const root={id:'file-0',name:'PF-SNAPSHOT-REAL-fixture.json',createdTime:'2026-12-19T08:00:00.000Z',appProperties:{aplicativo:marker,parent:'root',nonce:'fixture'}};
drive.set(root.id,{meta:root,body:{formato:marker,ficticio:false,parent:'root',nonce:'fixture',state:initial}});
const browser=await chromium.launch({executablePath:process.env.SIA_CHROME_PATH||undefined});
const dialogs=[];
function device({viewport,local,base,offline=false,decline=false,otherAccount=false}){
 return (async()=>{
  const context=await browser.newContext({viewport,serviceWorkers:'block'});
  await context.addInitScript(({key,account,local,base,offline})=>{
   localStorage.setItem(key+'.cloudAccount',account);
   if(local)localStorage.setItem(key,JSON.stringify(local));
   if(base)localStorage.setItem(key+'.cloudBase',JSON.stringify(base));
   const interval=window.setInterval.bind(window),later=window.setTimeout.bind(window);
   window.testSync={poll:[],hold:false,network:!offline,requests:[],tick:0};
   Object.defineProperty(navigator,'onLine',{get:()=>testSync.network});
   const now=Date.now.bind(Date);Date.now=()=>now()+testSync.tick;
   window.setInterval=(fn,ms,...a)=>{if(ms===60000)testSync.poll.push(fn);return interval(fn,ms,...a)};
   window.setTimeout=(fn,ms,...a)=>later(fn,ms===12000?(testSync.hold?600000:30):ms,...a);
  },{key,account,local,base,offline});
  const page=await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('dialog',async dialog=>{dialogs.push(dialog.message());await dialog.dismiss()});
  await context.route('**/*',async route=>{
   const req=route.request(),{pathname,origin:host}=new URL(req.url());
   if(host===origin&&pathname==='/real/')return route.fulfill({contentType:'text/html',body:html});
   if(host===origin&&pathname==='/real/app-v17.js')return route.fulfill({contentType:'application/javascript',body:app});
   if(host===origin&&pathname==='/real/quick-expense-v1.js')return route.fulfill({contentType:'application/javascript',body:quick});
   if(host==='https://accounts.google.com'&&pathname==='/gsi/client')return route.fulfill({contentType:'application/javascript',body:`
    window.google={accounts:{oauth2:{
     initTokenClient:({callback,error_callback})=>({requestAccessToken:({prompt})=>{testSync.requests.push(prompt);queueMicrotask(()=>{
      if(${decline}&&prompt==='none')error_callback({type:'popup_failed_to_open'});
      else callback({access_token:'token-ficticio',expires_in:3600});
     })}}),
     hasGrantedAllScopes:()=>true
    }}};`});
   if(host==='https://www.googleapis.com'){
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    assert.equal(req.headers().authorization,'Bearer token-ficticio');
    const send=json=>route.fulfill({headers,json});
    if(pathname==='/drive/v3/about')return send({user:{permissionId:otherAccount?'diferente':account,emailAddress:'ficticio@example.invalid'}});
    if(pathname==='/drive/v3/files'){assert.equal(otherAccount,false,'never list files before verifying the linked account');return send({files:[...drive.values()].map(x=>x.meta)});}
    if(pathname.startsWith('/drive/v3/files/')){
     const row=drive.get(pathname.split('/').at(-1));
     assert.ok(row);
     return send(row.body);
    }
    if(pathname==='/upload/drive/v3/files'){
     assert.equal(req.method(),'POST');
     const boundary=req.headers()['content-type'].split('boundary=')[1];
     const [meta,body]=req.postData().split('--'+boundary).slice(1,3).map(part=>JSON.parse(part.slice(part.indexOf('\r\n\r\n')+4).trim()));
     assert.equal(body.parent,[...drive.keys()].at(-1),'never upload over an unrelated version');
     const record={...meta,id:'file-'+drive.size,createdTime:new Date().toISOString()};
     drive.set(record.id,{meta:record,body});
     return send(record);
    }
   }
   return route.abort();
  });
  await page.goto(origin+'/real/');
  return page;
 })();
}
const local=(page,keyName=key)=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),keyName);
const requireName=(page,name)=>page.waitForFunction(([k,v])=>JSON.parse(localStorage.getItem(k))?.profile.name===v,[key,name]);
const sync=page=>page.evaluate(()=>{for(const test of window.testSync.poll)test()});
const settings=page=>page.locator('#nav [data-page=settings]').click();
async function rename(page,name,save=true){
 await settings(page);
 await page.locator('#setName').fill(name);
 if(save)await page.locator('#content [data-action=save-settings]').click();
}
try{
 const [pc,phone]=await Promise.all([device({viewport:{width:1280,height:800}}),device({viewport:{width:390,height:844}})]);
 await Promise.all([requireName(pc,initial.profile.name),requireName(phone,initial.profile.name)]);
 assert.equal(drive.size,1);
 await rename(pc,'Mudança do computador');
 await pc.waitForFunction(k=>JSON.parse(localStorage.getItem(k+'.cloudBase'))?.id==='file-1',key);
 await sync(phone);
 await requireName(phone,'Mudança do computador');
 assert.equal((await local(phone,key+'.beforeAutoReceive')).profile.name,initial.profile.name);
 await sync(phone);assert.equal(drive.size,2);
 await rename(phone,'Mudança do celular');
 await phone.waitForFunction(k=>JSON.parse(localStorage.getItem(k+'.cloudBase'))?.id==='file-2',key);
 await sync(pc);
 await requireName(pc,'Mudança do celular');
 assert.equal(drive.size,3);
 await rename(phone,'Rascunho no celular',false);
 await rename(pc,'Segunda mudança do computador');
 await pc.waitForFunction(k=>JSON.parse(localStorage.getItem(k+'.cloudBase'))?.id==='file-3',key);
 await sync(phone);
 assert.equal(await phone.locator('#setName').inputValue(),'Rascunho no celular');
 assert.equal((await local(phone)).profile.name,'Mudança do celular','remote must not replace an open draft');
 await phone.evaluate(()=>{window.testSync.hold=true});
 await phone.locator('#content [data-action=save-settings]').click();
 await requireName(phone,'Rascunho no celular');
 await sync(phone);
 await phone.locator('#pfCloudStatus').filter({hasText:/alterações.*cópias foram preservadas/}).waitFor();
 assert.equal((await local(phone)).profile.name,'Rascunho no celular');
 assert.equal(drive.get('file-3').body.state.profile.name,'Segunda mudança do computador');
 assert.equal(drive.size,4,'no duplicate or conflicting upload');
 const unrelated=structuredClone(initial);unrelated.profile.name='Dados locais sem referência';
 unrelated.settings.driveAutoSync=false;unrelated.settings.businessAutoSync=false;
 const newDevice=await device({viewport:{width:400,height:830},local:unrelated});
 await settings(newDevice);
 await newDevice.locator('#pfCloudStatus').filter({hasText:/sem uma versão de referência/}).waitFor();
 assert.equal((await local(newDevice)).profile.name,unrelated.profile.name);
 const fresh=await device({viewport:{width:390,height:844}});
 await requireName(fresh,'Segunda mudança do computador');
 await pc.getByRole('button',{name:'Lançar gasto'}).click();
 await pc.getByRole('dialog').getByRole('textbox').fill('87,40 no mercado no Pix');
 await pc.getByRole('dialog').getByRole('button',{name:'Lançar',exact:true}).click();
 await pc.waitForFunction(k=>JSON.parse(localStorage.getItem(k+'.cloudBase'))?.id==='file-4',key);
 await sync(fresh);
 await fresh.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.transactions.some(x=>x.value===87.4&&x.source==='Chat do Personal'),key);
 assert.equal((await local(fresh)).transactions.length,1);
 assert.equal(drive.get('file-3').body.state.transactions.length,0);
 const desktop={width:1366,height:800};
 const waking=await device({viewport:desktop,offline:true});
 assert.deepEqual(await waking.evaluate(()=>testSync.requests),[]);
 await waking.evaluate(()=>{testSync.network=true;window.dispatchEvent(new Event('online'));});
 await requireName(waking,'Segunda mudança do computador');
 await waking.waitForFunction(()=>document.querySelector('#pfGoogleHome')?.textContent==='Conectado ao Google');
 await waking.evaluate(()=>{testSync.tick=3700000;window.dispatchEvent(new Event('focus'));});
 await waking.waitForFunction(()=>document.querySelector('#pfGoogleHome')?.textContent==='Conectado ao Google');
 assert.deepEqual(await waking.evaluate(()=>testSync.requests),['none','none']);
 await settings(waking);
 await waking.locator('#pfCloudDisconnect').click();
 await waking.evaluate(()=>{window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('online'));});
 assert.deepEqual(await waking.evaluate(()=>testSync.requests),['none','none']);
 const blocked=await device({viewport:desktop,decline:true});
 await blocked.waitForFunction(()=>document.querySelector('#pfSyncSummary')?.textContent.includes('Conexão automática não disponível'));
 await blocked.evaluate(()=>{window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('online'));});
 assert.deepEqual(await blocked.evaluate(()=>testSync.requests),['none']);
 await blocked.locator('#pfGoogleHome').click();
 await requireName(blocked,'Segunda mudança do computador');
 assert.deepEqual(await blocked.evaluate(()=>testSync.requests),['none','select_account']);
 const wrong=await device({viewport:desktop,otherAccount:true,local:unrelated});
 await wrong.waitForFunction(()=>document.querySelector('#pfSyncSummary')?.textContent.includes('Conexão automática não disponível'));
 assert.equal((await local(wrong)).profile.name,unrelated.profile.name);
 assert.equal(drive.size,5);
 assert.deepEqual(dialogs,[],'no dialogs in normal sync or protected conflict');
}finally{await browser.close();}
console.log('Dois aparelhos: inicialização, envio e atualização automática, backup, rascunho e edições concorrentes sem sobrescrita.');
