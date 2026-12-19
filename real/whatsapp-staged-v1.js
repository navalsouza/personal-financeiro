'use strict';
// Empty in the shared branch. Set only in an authenticated isolated staging build.
const PF_WA_ENDPOINT='';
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
  return '<div id="pfWaPanel" class="card span-12"><h3>Gastos pelo WhatsApp</h3><p class="muted">Homologação: estes gastos ainda não são somados aos extratos bancários.</p><p id="pfWaStatus" role="status">'+esc(message)+'</p><div id="pfWaData">'+resultMarkup()+'</div></div>';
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
    result=null;checkedAt=null;
    message='Conta sem acesso a este canal ou sessão encerrada. Conecte o Google em Início.';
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
 }
 function possibleMatches(transactions){
  if(!result||result.month!==month()||!checkedAt||Date.now()-checkedAt.getTime()>120000)return new Set();
  const keys=new Set(result.entries.map(x=>x.date+'|'+x.cents));const matches=new Set();
  transactions.forEach((x,i)=>{
   if(['purchase','installment','fee'].includes(x.kind)&&x.countAsExpense!==false&&Number(x.value)>0&&keys.has(x.date+'|'+Math.round(x.value*100)))matches.add(i);
  });
  return matches;
 }
 return {markup,start,mount,session,possibleMatches};
})();
