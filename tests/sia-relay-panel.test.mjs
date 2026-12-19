import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const js=readFileSync(new URL('../real/app-v17.js',import.meta.url),'utf8');
const source=js.slice(js.indexOf('const pfSiaRelay='),js.indexOf('function pfReviewCentral('));
const nodes={pfSiaLogin:{},pfSiaStatus:{},pfSiaSummary:{}};
const handlers={},requests=[];
const state={centralSummaries:[],incomeEntries:[{value:5}],transactions:[{value:10}]};
const original=JSON.stringify(state);
let login,tick,next,month='2026-12',renders=0;
const nav={onLine:true};
const google={accounts:{id:{
 initialize:({callback})=>{login=callback;},
 renderButton:node=>{node.firstChild={};}
}}};
const c={pfWa:{session(){}},state,URL,AbortSignal,navigator:nav,window:{google,addEventListener:(k,v)=>{handlers[k]=v;}},
 document:{readyState:'complete',getElementById:id=>nodes[id],addEventListener(){}},
 setInterval:(fn,ms)=>{assert.equal(ms,60000);tick=fn;},
 page:'home',monthKey:()=>month,pfValidateCentral:x=>x,
 pfCentralDetails:x=>'Resumo '+x.sales,
 pfBpEscape:x=>x,pfCentralFollow:null,pfCentralPending:null,pfFollowMessage:()=>'',card:(_title,body)=>body,
 pfRenderHtml:(node,html)=>{renders++;node.innerHTML=html;},
 fetch:async(url,{method,headers})=>{
  assert.equal(method,'GET');assert.match(headers.Authorization,/^Bearer ficticio$/);
  requests.push(url.searchParams.get('month'));return await next();
 }};
vm.runInNewContext(source+'\nthis.relay=pfSiaRelay;',c);
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const result=(status,body)=>({ok:status===200,status,json:async()=>body});
const summary={month,exportedAt:'2026-12-19T11:00:00Z',sales:500};
c.relay.start();
assert.equal(requests.length,0,'sem autorização, não consulta');
assert.match(c.pfCentralCard(),/<details id="pfSiaFallback"><summary>Opções manuais e cópia local/);
next=()=>result(200,{summary,observedAt:'2026-12-19T11:02:03Z'});
login({credential:'ficticio'});await settle();
assert.equal(nodes.pfSiaLogin.hidden,true);
assert.equal(nodes.pfSiaSummary.innerHTML,'Resumo 500');
assert.match(nodes.pfSiaStatus.textContent,/08:02:03.*Brasília/);
const afterFirst=renders;
next=()=>result(200,{summary,observedAt:'2026-12-19T11:03:03Z'});
tick();await settle();
assert.match(nodes.pfSiaStatus.textContent,/08:03:03/);
assert.equal(renders,afterFirst,'resumo igual não duplica nem recria o painel');
next=()=>result(503,{});
tick();await settle();
assert.match(nodes.pfSiaStatus.textContent,/Não foi possível atualizar.*08:03:03/);
assert.equal(nodes.pfSiaSummary.innerHTML,'Resumo 500');
nav.onLine=false;handlers.offline();
assert.match(nodes.pfSiaStatus.textContent,/Sem internet.*08:03:03/);
nav.onLine=true;next=()=>result(401,{});
handlers.online();await settle();
assert.equal(nodes.pfSiaLogin.hidden,false);
assert.doesNotMatch(nodes.pfSiaSummary.innerHTML,/500/);
assert.match(nodes.pfSiaStatus.textContent,/Sessão encerrada/);
let resolveOld;
next=()=>new Promise(resolve=>{resolveOld=resolve;});
login({credential:'ficticio'});
month='2027-01';
next=()=>result(404,{code:'summary_missing'});
resolveOld(result(200,{summary,observedAt:'2026-12-19T11:03:03Z'}));
await settle();
assert.equal(requests.at(-1),month);
assert.doesNotMatch(nodes.pfSiaSummary.innerHTML,/500/);
assert.match(nodes.pfSiaStatus.textContent,/não publicou/);
assert.equal(JSON.stringify(state),original);
console.log('Painel SIA: consulta automática, recebimento repetido, falha/retorno, sessão expirada e virada de mês sem gravação pessoal.');
