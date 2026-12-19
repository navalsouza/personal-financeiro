'use strict';
// Empty unless a build deliberately enables an authenticated WhatsApp channel.
const PF_WA_ENDPOINT='';
const PF_WA_CHANNEL='homologacao';
const pfWhatsapp=(()=>{
 let credential=null,generation=0,busy=false,result=null,checkedAt=null;
 let message='Conecte o Google em Início para consultar os gastos do WhatsApp.';
 const fmt=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
 const zone='America/Sao_Paulo';
 const month=()=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit'}).format(new Date());
 const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function isEntry(e,m){
  return !!e&&typeof e.description==='string'&&e.description.length>0&&e.description.length<=90
   &&['Supermercados','Restaurantes','Transporte','Saúde','Outros'].includes(e.category)
   &&['Pix','Crédito','Débito','Dinheiro','Não informado'].includes(e.payment)
   &&Number.isSafeInteger(e.cents)&&e.cents>0&&e.cents<=100000000
   &&typeof e.date==='string'&&e.date.startsWith(m+'-')&&/^20\d\d-\d\d-(0[1-9]|[12]\d|3[01])$/.test(e.date)
   &&Number.isFinite(Date.parse(e.date))&&new Date(e.date).toISOString().slice(0,10)===e.date;
 }
 function validated(x,m){
  if(x?.month!==m||!Array.isArray(x.entries)||x.entries.length>100||!x.entries.every(e=>isEntry(e,m))
   ||!Number.isSafeInteger(x.count)||x.count<x.entries.length||x.entries.length!==Math.min(x.count,100)
   ||!Number.isSafeInteger(x.totalCents)||x.totalCents<0)throw Error('Resposta inválida.');
  const listed=x.entries.reduce((n,e)=>n+e.cents,0);
  if(x.totalCents<listed||(x.count<=100&&x.totalCents!==listed))throw Error('Total incompatível.');
  return x;
 }
 function resultMarkup(){
  const data=result?.month===month()?result:null;
  if(!data)return '';
  const recent=data.entries.map(e=>'<li><strong>'+esc(e.description)+'</strong> · '+esc(fmt.format(e.cents/100))+'<div class="muted">'+esc(e.date.split('-').reverse().join('/')+' · '+e.category+' · '+e.payment)+'</div></li>').join('');
  return '<p><strong>'+esc(fmt.format(data.totalCents/100))+'</strong> · '+data.count+' '+(data.count===1?'compra':'compras')+' neste mês</p>'+
   (recent?'<details><summary>'+ (data.count>100?'Ver 100 mais recentes':'Ver lançamentos')+'</summary><ul>'+recent+'</ul></details>':'');
 }
 function markup(){
  if(!PF_WA_ENDPOINT)return '';
  return '<div id="pfWaPanel" class="card span-12"><h3>Gastos pelo WhatsApp</h3><p class="muted">'+(PF_WA_CHANNEL==='producao'?'Compras recebidas automaticamente, mesmo com o aplicativo fechado. Não somadas ao extrato bancário.':'Homologação: estes gastos ainda não são somados aos extratos bancários.')+'</p><p id="pfWaStatus" role="status">'+esc(message)+'</p><div id="pfWaData">'+resultMarkup()+'</div></div>';
 }
 function mount(){
  if(!PF_WA_ENDPOINT)return;
  const node=document.getElementById('pfWaStatus'),data=document.getElementById('pfWaData');
  if(node&&node.textContent!==message)node.textContent=message;
  if(data){
   const html=resultMarkup();
   if(data.dataset.previous!==html){
    const open=!!data.querySelector('details[open]');pfRenderHtml(data,html);
    if(open&&data.querySelector('details'))data.querySelector('details').open=true;
    data.dataset.previous=html;
   }
  }
 }
 async function refresh(){
  if(!PF_WA_ENDPOINT||!credential||busy)return;
  const g=generation,m=month(),token=credential;
  if(result?.month!==m){result=null;checkedAt=null;}
  if(navigator.onLine===false){message='Sem internet. A consulta será retomada automaticamente.';mount();return;}
  busy=true;
  try{
   const url=new URL(PF_WA_ENDPOINT);url.searchParams.set('month',m);
   const response=await fetch(url,{method:'GET',headers:{Authorization:'Bearer '+token},credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(7500)});
   if(g!==generation||m!==month())return;
   if(response.status===401||response.status===403){
    credential=null;result=null;checkedAt=null;
    message='Conta sem acesso a este canal ou sessão encerrada. Conecte o Google em Início.';
    window.dispatchEvent(new Event('pf-whatsapp-session-expired'));
   }else{
    if(!response.ok)throw Error('Canal indisponível.');
    const next=validated(await response.json(),m);
    if(g!==generation||m!==month())return;
    result=next;checkedAt=new Date();
    message='Conferido às '+checkedAt.toLocaleTimeString('pt-BR',{timeZone:zone,hour:'2-digit',minute:'2-digit'})+' (Brasília).';
   }
  }catch{if(g===generation&&m===month())message=checkedAt?'Falha ao atualizar. Mostrando a última consulta desta sessão.':'Não foi possível consultar. Nova tentativa automática.';}
  finally{if(g===generation){busy=false;mount();}}
 }
 function session(value){
  if(!PF_WA_ENDPOINT)return;
  credential=value;generation++;busy=false;result=null;checkedAt=null;
  message=value?'Consultando o WhatsApp…':'Conecte o Google em Início para consultar os gastos do WhatsApp.';
  mount();void refresh();
 }
 function start(){
  if(!PF_WA_ENDPOINT)return;
  setInterval(()=>void refresh(),60000);window.addEventListener('online',()=>void refresh());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh()});
  window.addEventListener('focus',()=>void refresh());
 }
 const dayMs=86400000, maxMonths=6;
 function dateMs(day){
  if(typeof day!=='string'||!/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(day))return NaN;
  const time=Date.parse(day+'T00:00:00Z');
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===day?time:NaN;
 }
 function bankPurchases(transactions){
  return transactions.flatMap((x,index)=>{
   const day=dateMs(x?.date),amount=Number(x?.value),cents=Math.round(amount*100);
   return x?.kind==='purchase'&&x.countAsExpense!==false&&Number.isFinite(day)&&Number.isSafeInteger(cents)&&cents>0
    ?[{day,cents,index}]:[];
  });
 }
 function reviewMonths(items){
  const all=new Set();
  for(const x of items)for(const offset of [-3,0,3]){
   const m=new Date(x.day+offset*dayMs).toISOString().slice(0,7);
   if(/^20\d\d-/.test(m))all.add(m);
  }
  return [...all].sort().reverse();
 }
 function rankMatches(items,records){
  const byAmount=new Map(),matches=new Map();
  for(const x of records){
   // Cash has no corresponding debit or card purchase. Do not equate installments, fees or credits with a shop purchase.
   if(x.payment==='Dinheiro')continue;
   const same=byAmount.get(x.cents)||[];
   same.push({...x,day:dateMs(x.date)});byAmount.set(x.cents,same);
  }
  for(const x of items){
   const candidates=(byAmount.get(x.cents)||[]).filter(y=>Math.abs(y.day-x.day)<=3*dayMs)
    .map(y=>({description:y.description,date:y.date,payment:y.payment,days:Math.abs(y.day-x.day)/dayMs}))
    .sort((a,b)=>a.days-b.days||b.date.localeCompare(a.date)||a.description.localeCompare(b.description,'pt-BR'));
   if(candidates.length)matches.set(x.index,candidates);
  }
  return matches;
 }
 async function review(transactions){
  const matches=new Map();
  if(!PF_WA_ENDPOINT)return {matches,message:''};
  const items=bankPurchases(transactions),months=reviewMonths(items);
  if(!months.length)return {matches,message:''};
  const g=generation, token=credential;
  if(!token||navigator.onLine===false)return {matches,message:'Não foi possível conferir o WhatsApp. Você pode revisar o extrato sem essa conferência.'};
  const read=async m=>{
   const url=new URL(PF_WA_ENDPOINT);url.searchParams.set('month',m);
   const response=await fetch(url,{method:'GET',headers:{Authorization:'Bearer '+token},credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
   if(!response.ok)throw Error('Consulta incompleta.');
   return validated(await response.json(),m);
  };
  // Only a month key leaves the browser; the whole bank extract and its descriptions stay local.
  const outcomes=await Promise.allSettled(months.slice(0,maxMonths).map(read));
  if(g!==generation)return {matches,message:'A conta mudou durante a consulta. O WhatsApp não foi conferido para este extrato.'};
  const checked=outcomes.filter(x=>x.status==='fulfilled').map(x=>x.value);
  if(!checked.length)return {matches,message:'Não foi possível conferir o WhatsApp. Você pode revisar o extrato sem essa conferência.'};
  const complete=checked.length===months.length&&checked.every(x=>x.entries.length===x.count);
  return {matches:rankMatches(items,checked.flatMap(x=>x.entries)),message:complete
   ?'WhatsApp conferido por valor e datas de até três dias de diferença. Uma coincidência não prova que seja a mesma compra.'
   :'Conferência parcial do WhatsApp: alguns meses ou lançamentos ficaram de fora.'};
 }
 return {markup,start,mount,session,review};
})();
