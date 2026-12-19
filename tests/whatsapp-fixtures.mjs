import {createHmac} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {buildWorker} from '../server/pf-whatsapp/worker.mjs';
import {brazilDate} from '../server/pf-whatsapp/parse.mjs';
export const origin='https://personal-financeiro.pages.dev', api='https://fixture-pf-wa.example.invalid';
export const at=Date.now(),today=brazilDate(at),month=today.slice(0,7);
export function fixture(options={}){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('../server/pf-whatsapp/schema.sql',import.meta.url),'utf8'));
 const d1={prepare(sql){const stmt=db.prepare(sql);return {bind(...values){return {
  run:async()=>stmt.run(...values),first:async()=>stmt.get(...values)??null,all:async()=>({results:stmt.all(...values)})
 }}}}};
 const env={PF_WA_ENABLED:'true',PF_WA_RECEIPTS:'true',PF_WA_DB:d1,PF_ORIGIN:origin,PF_GOOGLE_AUD:'personal-ficticio',PF_GOOGLE_SUB:'owner-ficticio',META_WABA_ID:'1234567',META_PHONE_NUMBER_ID:'2345678',PF_WA_SENDER:'5511987654321',META_VERIFY_TOKEN:'verificacao-ficticia-com-32-caracteres',META_APP_SECRET:'segredo-meta-ficticio',META_GRAPH_VERSION:'v26.0',META_ACCESS_TOKEN:'graph-fixture'};
 const endpoint=options.production?'https://pf-whatsapp-producao.fixture.workers.dev':api;
 if(options.production){
  db.exec(readFileSync(new URL('../server/pf-whatsapp/migrate-production-ledger.sql',import.meta.url),'utf8'));
  delete env.PF_WA_DB;
  Object.assign(env,{PF_WA_MODE:'production',PF_WA_PRODUCTION_ENABLED:'true',PF_WA_PRODUCTION_DB:d1,
   PF_WA_PRODUCTION_ORIGIN:endpoint,PF_WA_PRODUCTION_START:new Date(at-60000).toISOString().replace(/\.\d{3}Z$/,'Z')});
 }
 const receipts=[];
 const worker=buildWorker({authorizeOwner:async token=>token==='google-owner-fixture',fetchGraph:async(url,args)=>{
  if(args.redirect!=='manual')throw new TypeError('Old Workers compatibility does not support redirect: error');
  const data=JSON.parse(args.body);
  receipts.push({url,data,rows:db.prepare('SELECT * FROM pf_wa_intake').all()});
  if(options.failGraph)throw Error('inconclusivo');
  if(options.graphResponse)return options.graphResponse();
  return Response.json({messaging_product:'whatsapp',messages:[{id:'wamid.fixture-response-'+receipts.length}]});
 }});
 async function deliver(id,text,overrides={},extra={}){
  const msg={id:'wamid.'+id,type:'text',from:env.PF_WA_SENDER,text:{body:text},timestamp:String(Math.floor(at/1000)),...overrides};
  const payload={object:'whatsapp_business_account',entry:[{id:env.META_WABA_ID,changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:env.META_PHONE_NUMBER_ID},messages:[msg]}}]}]};
  if(extra.edit)extra.edit(payload);
  const body=JSON.stringify(payload),sig=createHmac('sha256',extra.invalid?'incorrect':env.META_APP_SECRET).update(body).digest('hex');
  return worker.fetch(new Request(endpoint+'/webhook/whatsapp',{method:'POST',headers:{'x-hub-signature-256':'sha256='+sig},body}),env);
 }
 function query(token='google-owner-fixture',requestOrigin=origin,verb='GET',m=month){
  return worker.fetch(new Request(endpoint+'/v1/whatsapp-expenses?month='+m,{method:verb,headers:{origin:requestOrigin,authorization:'Bearer '+token}}),env);
 }
 return {db,env,worker,receipts,deliver,query};
}
