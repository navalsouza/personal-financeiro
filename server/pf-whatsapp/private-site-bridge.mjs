const bridgePath='/v1/pilot-private-view';
const ownOrigin='https://pf-whatsapp-homologacao.cb-souza03.workers.dev';
const publicHeaders={'cache-control':'no-store','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin','x-robots-tag':'noindex, noarchive'};
const unavailable=(status=404)=>new Response(null,{status,headers:publicHeaders});
const enc=new TextEncoder();
const ym=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit'});
async function allowed(req,hash){
 if(!/^[0-9a-f]{64}$/.test(hash??''))return false;
 const key=req.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
 if(!key)return false;
 const actual=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(key)));
 let difference=0;
 for(let i=0;i<32;i++)difference|=actual[i]^Number.parseInt(hash.slice(i*2,i*2+2),16);
 return difference===0;
}
export function isPilotPrivateView(url){return url.pathname===bridgePath;}
export async function pilotPrivateView(req,env,url){
 if(url.origin!==ownOrigin||env.PF_WA_MODE!=='pilot'||env.PF_WA_ENABLED!=='true'||!env.PF_WA_DB)return unavailable();
 if(req.method!=='GET'||url.search||req.headers.has('origin'))return unavailable();
 try{
  if(!await allowed(req,env.PF_WA_SITE_KEY_SHA256))return unavailable();
  const month=ym.format(new Date());
  const {results}=await env.PF_WA_DB.prepare(`SELECT description,category,payment,cents,purchase_date AS date
    FROM pf_wa_intake WHERE pilot=1 AND status='saved'
      AND recorded_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')
      AND purchase_date BETWEEN ? AND ?
    ORDER BY purchase_date DESC, recorded_at DESC,event_id DESC LIMIT 100`).bind(month+'-01',month+'-31').all();
  return Response.json({month,entries:results},{headers:publicHeaders});
 }catch{return unavailable(503);}
}
