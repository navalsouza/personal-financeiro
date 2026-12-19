// These rules apply only to the dedicated production ledger, never the pilot.
const realOrigin='https://personal-financeiro.pages.dev';
const phoneId=x=>typeof x==='string'&&/^\d{4,25}$/.test(x);
export function productionReady(env,url,now=Date.now()){
 const start=env.PF_WA_PRODUCTION_START;
 return env.PF_WA_MODE==='production'&&env.PF_WA_PRODUCTION_ENABLED==='true'
  &&!!env.PF_WA_PRODUCTION_DB&&!env.PF_WA_DB&&env.PF_ORIGIN===realOrigin
  &&typeof env.PF_GOOGLE_AUD==='string'&&env.PF_GOOGLE_AUD.length>0
  &&typeof env.PF_GOOGLE_SUB==='string'&&/^[0-9A-Za-z._-]{5,200}$/.test(env.PF_GOOGLE_SUB)
  &&env.PF_WA_RECEIPTS==='true'&&typeof env.META_ACCESS_TOKEN==='string'&&env.META_ACCESS_TOKEN.length>0
  &&typeof env.PF_WA_PRODUCTION_ORIGIN==='string'
  &&/^https:\/\/pf-whatsapp-producao\.[a-z0-9-]+\.workers\.dev$/.test(env.PF_WA_PRODUCTION_ORIGIN)
  &&url.origin===env.PF_WA_PRODUCTION_ORIGIN
  &&phoneId(env.META_WABA_ID)&&phoneId(env.META_PHONE_NUMBER_ID)
  &&env.META_WABA_ID!=='1499142685507450'&&env.META_PHONE_NUMBER_ID!=='1545297628661422'
  &&typeof start==='string'&&/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(start)
  &&Number.isFinite(Date.parse(start))&&new Date(start).toISOString().replace('.000','')===start
  &&Date.parse(start)<=now;
}
const messageId=/^wamid\.[A-Za-z0-9_.=+\/-]{1,512}$/;
export async function eventKey(id){
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id));
 return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function reverseQuotedExpense(db,msg){
 if(msg.type!=='text'||!/^desfazer[.!]?$/i.test(msg.text?.body?.trim()??''))return false;
 const ref=msg.context?.id;
 if(typeof ref!=='string'||!messageId.test(ref))return false;
 // One statement: a retry or another correction against the same expense cannot reverse it twice.
 await db.prepare(`INSERT INTO pf_wa_reversal (event_id,expense_id)
  SELECT ?,event_id FROM pf_wa_receipt_reference WHERE reference_id=?
  ON CONFLICT DO NOTHING`).bind(await eventKey(msg.id),await eventKey(ref)).run();
 return true;
}
export async function rememberReceipt(db,id,providerId){
 await db.prepare(`INSERT INTO pf_wa_receipt_reference(reference_id,event_id)
  SELECT ?,event_id FROM pf_wa_intake WHERE event_id=? AND status='saved' AND pilot=0
  ON CONFLICT DO NOTHING`).bind(await eventKey(providerId),id).run();
}
