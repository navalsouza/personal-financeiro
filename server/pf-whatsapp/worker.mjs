import {createRemoteJWKSet,jwtVerify} from 'jose';
import {parseExpense} from './parse.mjs';
import {productionReady,eventKey,reverseQuotedExpense,rememberReceipt} from './production-ledger.mjs';
import {privacyNotice} from './privacy.mjs';
import {isPilotPrivateView,pilotPrivateView} from './private-site-bridge.mjs';

const jwks=createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const bytes=new TextEncoder(), money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const maxBody=128*1024;
const pilotTexts=new Set(['TESTE 87,40 mercado no Pix.','TESTE mercado sem valor.']);
// The live pilot is separately enabled for an explicit UTC time window and only predefined test messages.
function pilotOpen(env,at=Date.now()){
 const value=env.PF_WA_PILOT_UNTIL;
 if(typeof value!=='string'||!/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value))return false;
 const until=Date.parse(value);
 return Number.isFinite(until)&&new Date(until).toISOString().replace('.000','')===value&&at<until&&until-at<=24*3600000;
}
const normalizedPhone=x=>typeof x==='string'&&/^\d{8,15}$/.test(x);
const configuredOwnerId=x=>typeof x==='string'&&/^[0-9A-Za-z._-]{5,200}$/.test(x);
const validOrigin=x=>typeof x==='string'&&/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(x);
const noStore={'cache-control':'no-store','x-content-type-options':'nosniff'};
const answer=(body,status=200)=>new Response(body,{status,headers:noStore});
const json=(body,status,env)=>Response.json(body,{status,headers:{...noStore,'access-control-allow-origin':env.PF_ORIGIN,vary:'Origin'}});
function fromHex(hex){return Uint8Array.from(hex.match(/../g),b=>parseInt(b,16))}
async function verifySignature(body, signature, secret){
 if(!/^sha256=[a-f0-9]{64}$/.test(signature??'')||typeof secret!=='string'||secret.length<16)return false;
 const key=await crypto.subtle.importKey('raw',bytes.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 return crypto.subtle.verify('HMAC',key,fromHex(signature.slice(7)),body);
}
async function boundedBody(req){
 const reader=req.body?.getReader();
 if(!reader)return new Uint8Array();
 const chunks=[];let n=0;
 while(true){
  const {value,done}=await reader.read();if(done)break;
  n+=value.byteLength;if(n>maxBody){await reader.cancel();return null}
  chunks.push(value);
 }
 const out=new Uint8Array(n);let i=0;for(const c of chunks){out.set(c,i);i+=c.byteLength}return out;
}
function acceptedEvents(payload,env){
 const accepted=new Map();
 if(payload?.object!=='whatsapp_business_account'||!Array.isArray(payload.entry))return accepted;
 for(const entry of payload.entry){
  if(entry?.id!==env.META_WABA_ID||!Array.isArray(entry.changes))continue;
  for(const change of entry.changes){
   const value=change?.value;
   if(change?.field!=='messages'||value?.messaging_product!=='whatsapp'||value?.metadata?.phone_number_id!==env.META_PHONE_NUMBER_ID||!Array.isArray(value.messages))continue;
   for(const msg of value.messages){
    if(msg?.from!==env.PF_WA_SENDER||typeof msg.id!=='string'||!/^wamid\.[A-Za-z0-9_.=+\/-]{1,240}$/.test(msg.id)||!/^[0-9]{10}$/.test(msg.timestamp??''))continue;
    const t=Number(msg.timestamp)*1000;
    if(t>Date.now()+300000||t<Date.now()-8*86400000)continue;
    accepted.set(msg.id,msg);
   }
  }
 }
 return accepted;
}
export function googleOwnerVerifier(keys=jwks){
 return async (token,env)=>{
  const {payload}=await jwtVerify(token,keys,{issuer:['https://accounts.google.com','accounts.google.com'],audience:env.PF_GOOGLE_AUD,algorithms:['RS256'],requiredClaims:['sub','iat','exp']});
  return payload.sub===env.PF_GOOGLE_SUB&&(!payload.azp||payload.azp===env.PF_GOOGLE_AUD);
 };
}
async function save(db,msg,pilot){
 const body=pilot?msg.text.body.slice('TESTE '.length):msg.text?.body;
 const p=msg.type==='text'?parseExpense(body,Number(msg.timestamp)*1000):null;
 const id=await eventKey(msg.id);
 const fields=[id,p?'saved':'clarify',p?.cents??null,p?.description??null,p?.category??null,p?.payment??null,p?.date??null];
 // The ordinary schema stays compatible; only an isolated pilot has the marker column.
 const sql=pilot
  ?'INSERT INTO pf_wa_intake (event_id,status,cents,description,category,payment,purchase_date,pilot) VALUES (?,?,?,?,?,?,?,1) ON CONFLICT(event_id) DO NOTHING'
  :'INSERT INTO pf_wa_intake (event_id,status,cents,description,category,payment,purchase_date) VALUES (?,?,?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING';
 await db.prepare(sql).bind(...fields).run();
 return id;
}
function responseCode(value){
 return Number.isSafeInteger(value)&&value>0&&value<=2147483647?value:null;
}
async function sendReceipt(db,id,msg,env,send,pilot,production){
 if(env.PF_WA_RECEIPTS!=='true')return;
 const row=await db.prepare("UPDATE pf_wa_intake SET receipt='claimed' WHERE event_id=? AND receipt='ready' RETURNING status,cents,description,payment,purchase_date").bind(id).first();
 if(!row)return;
 const body=row.status==='saved'
  ? 'Registrado: '+money.format(row.cents/100)+' · '+row.description+' · '+row.payment+' · '+row.purchase_date.split('-').reverse().join('/')+'.'+(production?' Para cancelar este lançamento, responda a esta mensagem com DESFAZER.':'')
  : 'Não registrei. Envie uma compra por mensagem, com valor e descrição. Ex.: 87,40 mercado no Pix.';
 let state='unconfirmed',httpStatus=null,graphCode=null,graphSubcode=null,outcome='transport';
 try{
  // Never follow credentialed redirects. The manual mode also works on older Workers compatibility dates.
  const response=await send('https://graph.facebook.com/'+env.META_GRAPH_VERSION+'/'+env.META_PHONE_NUMBER_ID+'/messages',{
   method:'POST',redirect:'manual',headers:{authorization:'Bearer '+env.META_ACCESS_TOKEN,'content-type':'application/json'},
   body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:msg.from,...(production?{}:{context:{message_id:msg.id}}),type:'text',text:{body,preview_url:false}}),
   signal:AbortSignal.timeout(6000)
  });
  httpStatus=response.status;
  outcome=response.ok?'invalid_response':'provider_http';
  let payload;
  try{payload=await response.json()}catch{/* No provider metadata to retain. */}
  if(response.ok&&typeof payload?.messages?.[0]?.id==='string'&&/^wamid\.[A-Za-z0-9_.=+\/-]{1,512}$/.test(payload.messages[0].id)){
   state='sent';outcome='accepted';
   if(production&&row.status==='saved')try{await rememberReceipt(db,id,payload.messages[0].id)}catch{/* Preserve the accepted provider result. */}
  }else if(!response.ok){
   graphCode=responseCode(payload?.error?.code);
   graphSubcode=responseCode(payload?.error?.error_subcode);
  }
 }catch{/* The send may have reached Meta: never auto-send a second receipt. */}
 if(pilot&&env.PF_WA_PILOT_RECEIPT_DIAGNOSTICS==='true'){
  try{
   await db.prepare("UPDATE pf_wa_intake SET receipt=?, receipt_http=?, receipt_code=?, receipt_subcode=?, receipt_outcome=? WHERE event_id=? AND pilot=1 AND receipt='claimed'")
    .bind(state,httpStatus,graphCode,graphSubcode,outcome,id).run();
   return;
  }catch{/* An optional pilot migration cannot break receipt processing. */}
 }
 await db.prepare("UPDATE pf_wa_intake SET receipt=? WHERE event_id=? AND receipt='claimed'").bind(state,id).run();
}
export function buildWorker({fetchGraph=(...args)=>fetch(...args),authorizeOwner=googleOwnerVerifier()}={}){
 return {async fetch(req,env){
  const url=new URL(req.url);
  if(url.pathname==='/privacidade')return privacyNotice(req,env);
  if(isPilotPrivateView(url))return pilotPrivateView(req,env,url);
  if(env.PF_WA_ENABLED!=='true')return answer('Not Found',404);
  const production=env.PF_WA_MODE==='production';
  if(url.hostname.startsWith('pf-whatsapp-producao.')&&!production)return answer('Not Found',404);
  if(production&&!productionReady(env,url))return answer('Not Found',404);
  const db=production?env.PF_WA_PRODUCTION_DB:env.PF_WA_DB;
  if(url.pathname==='/webhook/whatsapp'){
   if(!db||!normalizedPhone(env.PF_WA_SENDER)||!/^\d{4,25}$/.test(env.META_WABA_ID??'')||!/^\d{4,25}$/.test(env.META_PHONE_NUMBER_ID??''))return answer('Unavailable',503);
   if(req.method==='GET'){
    const mode=url.searchParams.get('hub.mode'), token=url.searchParams.get('hub.verify_token'), challenge=url.searchParams.get('hub.challenge');
    return mode==='subscribe'&&typeof env.META_VERIFY_TOKEN==='string'&&env.META_VERIFY_TOKEN.length>=32&&token===env.META_VERIFY_TOKEN&&/^\d{1,128}$/.test(challenge??'')
     ?answer(challenge):answer('Forbidden',403);
   }
   if(req.method!=='POST')return answer('Method Not Allowed',405);
   if(env.PF_WA_RECEIPTS==='true'&&(!env.META_ACCESS_TOKEN||!/^v\d{2}\.0$/.test(env.META_GRAPH_VERSION??'')))return answer('Unavailable',503);
   try{
    const body=await boundedBody(req);
    if(!body)return answer('Too Large',413);
    if(!await verifySignature(body,req.headers.get('x-hub-signature-256'),env.META_APP_SECRET))return answer('Forbidden',403);
    let payload;try{payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body))}catch{return answer('Bad Request',400)}
    const incoming=acceptedEvents(payload,env);
    if(incoming.size>25)return answer('Too Large',413);
    const saved=[];
    const pilot=env.PF_WA_MODE==='pilot';
    if(pilot&&!pilotOpen(env))return answer('OK');
    if(env.PF_WA_MODE&&!pilot&&!production)return answer('Unavailable',503);
    for(const msg of incoming.values()){
     if(pilot&&(msg.type!=='text'||!pilotTexts.has(msg.text?.body)))continue;
     if(production&&Number(msg.timestamp)*1000<Date.parse(env.PF_WA_PRODUCTION_START))continue;
     if(production&&await reverseQuotedExpense(db,msg))continue;
     if(production&&/^teste(?:\s|$)/iu.test(msg.text?.body?.trim()??''))continue;
     saved.push([await save(db,msg,pilot),msg]);
    }
    await Promise.all(saved.map(([id,msg])=>sendReceipt(db,id,msg,env,fetchGraph,pilot,production)));
    return answer('OK');
   }catch{return answer('Unavailable',503)}
  }
  if(url.pathname==='/v1/whatsapp-expenses'){
   if(!validOrigin(env.PF_ORIGIN)||req.headers.get('origin')!==env.PF_ORIGIN)return answer('Forbidden',403);
   if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...noStore,vary:'Origin','access-control-allow-origin':env.PF_ORIGIN,'access-control-allow-headers':'authorization','access-control-allow-methods':'GET, OPTIONS'}});
   if(req.method!=='GET')return json({code:'method'},405,env);
   const token=req.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9._-]{3,8192})$/)?.[1];
   if(!token||!env.PF_GOOGLE_AUD||!configuredOwnerId(env.PF_GOOGLE_SUB))return json({code:'authentication'},401,env);
   let authorized;try{authorized=await authorizeOwner(token,env)}catch{return json({code:'authentication'},401,env)}
   if(!authorized)return json({code:'forbidden'},403,env);
   const month=url.searchParams.get('month');
   if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month??''))return json({code:'month'},400,env);
   try{
    const {results}=await db.prepare(`SELECT i.description,i.category,i.payment,i.cents,i.purchase_date AS date,count(*) OVER () AS full_count,sum(i.cents) OVER () AS full_total
       FROM pf_wa_intake i WHERE i.status='saved' AND i.pilot=? AND i.purchase_date BETWEEN ? AND ?
       ${production?'AND NOT EXISTS (SELECT 1 FROM pf_wa_reversal r WHERE r.expense_id=i.event_id)':''}
       ORDER BY i.purchase_date DESC, i.recorded_at DESC,i.event_id DESC LIMIT 100`).bind(env.PF_WA_MODE==='pilot'?1:0,month+'-01',month+'-31').all();
    const entries=results.map(({description,category,payment,cents,date})=>({description,category,payment,cents,date}));
    return json({month,count:results[0]?.full_count??0,totalCents:results[0]?.full_total??0,entries},200,env);
   }catch{return json({code:'unavailable'},503,env)}
  }
  return answer('Not Found',404);
 },async scheduled(_event,env){
  if(env.PF_WA_MODE!=='pilot'||!env.PF_WA_DB)return;
  // No unmarked row is deleted. Only the dedicated test Worker should configure this trigger.
  await env.PF_WA_DB.prepare("DELETE FROM pf_wa_intake WHERE pilot=1 AND recorded_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')").bind().run();
 }};
}
export default buildWorker();
