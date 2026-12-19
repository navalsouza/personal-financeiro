import assert from 'node:assert/strict';
import {at,fixture,month,today} from './whatsapp-fixtures.mjs';

const f=fixture({production:true}),env=f.env;
const expense='45,50 mercado no Pix';
const totals=async()=>{const r=await f.query();assert.equal(r.status,200);return await r.json()};
const postCount=()=>f.db.prepare('SELECT count(*) AS n FROM pf_wa_intake WHERE pilot=0').get().n;
assert.equal((await f.query('other-person')).status,403);
assert.equal((await f.query(undefined,'https://pf-wa-app-homologacao.pages.dev')).status,403);
assert.equal((await f.deliver('rejected',expense,{}, {invalid:true})).status,403);
for(const [key,val] of Object.entries({PF_WA_MODE:'pilot',META_PHONE_NUMBER_ID:'1545297628661422',META_WABA_ID:'1499142685507450',PF_WA_PRODUCTION_ENABLED:'false',PF_WA_PRODUCTION_ORIGIN:'https://pf-whatsapp-homologacao.fixture.workers.dev',PF_WA_DB:env.PF_WA_PRODUCTION_DB})){
 const original=env[key];env[key]=val;
 assert.equal((await f.deliver('disabled',expense)).status,404,key);
 assert.equal((await f.query()).status,404,key);
 if(original===undefined)delete env[key];else env[key]=original;
}
assert.equal((await f.deliver('old',expense,{timestamp:String(Math.floor(at/1000)-3600)})).status,200);
assert.equal((await f.deliver('test','TESTE 87,40 mercado no Pix.')).status,200);
assert.equal(postCount(),0);
const writes=await Promise.all([f.deliver('a',expense),f.deliver('a',expense),f.deliver('b',expense)]);
assert.ok(writes.every(r=>r.status===200));
assert.equal(postCount(),2);
assert.equal(f.receipts.length,2);
assert.ok(f.receipts.every(r=>!r.data.context&&/DESFAZER/.test(r.data.text.body)&&r.rows.every(x=>x.status==='saved')));
assert.equal((await totals()).totalCents,9100);
f.db.prepare(`INSERT INTO pf_wa_intake(event_id,status,cents,description,category,payment,purchase_date,pilot) VALUES ('pilot','saved',5,'Teste','Outros','Pix',?,1)`).run(today);
assert.equal((await totals()).count,2);
assert.equal((await f.deliver('badref','desfazer',{context:{id:'wamid.unknown'}})).status,200);
assert.equal((await f.deliver('wrong-sender','desfazer',{from:'551100001111',context:{id:'wamid.fixture-response-1'}})).status,200);
assert.equal((await totals()).count,2);
await Promise.all([f.deliver('undo','desfazer',{context:{id:'wamid.fixture-response-1'}}),
 f.deliver('undo','desfazer',{context:{id:'wamid.fixture-response-1'}}),
 f.deliver('undo-other','desfazer',{context:{id:'wamid.fixture-response-1'}})]);
assert.equal((await totals()).totalCents,4550);
assert.equal((await totals()).month,month);
assert.equal(postCount(),2);
assert.equal(f.db.prepare('SELECT count(*) n FROM pf_wa_reversal').get().n,1);
assert.ok(f.db.prepare("SELECT reference_id FROM pf_wa_receipt_reference").all().every(x=>/^[a-f0-9]{64}$/.test(x.reference_id)));
await f.worker.scheduled({},env);
assert.equal(postCount(),2);
assert.equal((await f.worker.fetch(new Request(env.PF_WA_PRODUCTION_ORIGIN+'/v1/pilot-private-view'),env)).status,404);
console.log('Produção simulada: bloqueio de configuração, separação do piloto, confirmação única e correção auditável aprovados.');

const {readFile}=await import('node:fs/promises');
const {enableWhatsAppProduction}=await import('../scripts/enable-whatsapp-production.mjs');
const input=Object.fromEntries(await Promise.all(Object.entries({wa:'whatsapp-staged-v1.js',index:'index.html',sw:'sw.js'})
 .map(async([key,path])=>[key,await readFile(new URL('../real/'+path,import.meta.url),'utf8')])));
assert.match(input.wa,/const PF_WA_ENDPOINT='';/);
assert.throws(()=>enableWhatsAppProduction({...input,origin:'https://pf-whatsapp-homologacao.fixture.workers.dev'}));
const enabled=enableWhatsAppProduction({...input,origin:env.PF_WA_PRODUCTION_ORIGIN});
assert.match(enabled.wa,/pf-whatsapp-producao\.fixture\.workers\.dev\/v1\/whatsapp-expenses/);
assert.match(enabled.wa,/const PF_WA_CHANNEL='producao';/);
assert.match(enabled.index,/connect-src https:\/\/pf-whatsapp-producao\.fixture\.workers\.dev/);
assert.match(enabled.sw,/pf-real-shell-v31-wa/);
