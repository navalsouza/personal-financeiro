

const PF_HOSTED_APP_URL = '';
const PF_MIGRATION_PREVIEW = true;
function pfHasGasBridge(){return !!(window.google&&google.script&&google.script.run)}
function pfGasCall(fn,...args){
  return new Promise((resolve,reject)=>{
    if(!pfHasGasBridge()) return reject(new Error('Ponte do Apps Script indisponível.'));
    let runner=google.script.run.withSuccessHandler(resolve).withFailureHandler(err=>reject(new Error(err&&err.message?err.message:String(err))));
    runner[fn](...args);
  });
}

const $=s=>document.querySelector(s);
const money=n=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const pct=n=>`${Number(n||0).toFixed(1).replace('.',',')}%`;
const KEY='personalFinanceiro.real.v1';
if(location.origin!=='https://personal-financeiro.pages.dev'||!/^\/real(?:\/|\/index\.html)?$/.test(location.pathname)){
 document.querySelector('#content').textContent='Ambiente real indisponível neste endereço. Acesse https://personal-financeiro.pages.dev/real/';throw Error('Origem ou caminho incorreto.');
}
let pfPersisted=null,pfLoadError=false;
const monthKey=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
const uid=()=>Date.now()+Math.floor(Math.random()*1000);

const defaultState={
  profile:{name:'',income:0,dependents:0,incomeType:'Mista'},
  incomeSources:[],
  incomeEntries:[],
  transactions:[],importHistory:[],categoryRules:[],
  expenses:[],
  debts:[],
  goals:[],
  investments:[],cards:[],subscriptions:[],provisions:[],assets:[],
  habits:{tracking:false,onTime:false,budget:false,contribution:false,consistent:false},
  settings:{emergencyMonths:6,barracaUrl:'',barracaEnabled:false,barracaUseWithdrawal:false,driveUrl:'',driveEnabled:false,driveAutoSync:true,lastDriveSync:'',businessAutoSync:true,businessDiscountMode:'compras'},
  businessData:{month:'',barracaProfit:0,barracaRevenue:0,barracaEmployees:0,barracaExpenses:0,stockPurchases:0,stockConsumption:0,stockReimbursable:0,adjustedProfit:0,lastSync:''},
  centralSummaries:[],
  history:[]
};

let state=load();
let page='home',pfOpenDraft=false;
document.getElementById('content').addEventListener('input',()=>{pfOpenDraft=true;});

function clone(x){return JSON.parse(JSON.stringify(x))}

/* Safe rendering boundary for generated UI: no executable markup, external URLs or inline events. */
function pfRenderHtml(target,html){
 const t=document.createElement('template');t.innerHTML=String(html);
 const tags=new Set(['DIV','STRONG','SMALL','NAV','BUTTON','LABEL','INPUT','HEADER','H1','H2','H3','P','SECTION','SPAN','TABLE','TBODY','THEAD','TFOOT','TR','TH','TD','SELECT','OPTION','BR','B','EM','I','UL','OL','LI','TEXTAREA','HR','DETAILS','SUMMARY']);
 const attrs=new Set(['class','id','type','value','accept','role','aria-live','aria-label','placeholder','selected','disabled','checked','multiple','readonly','min','max','step','size','colspan','rowspan','title','data-action','data-page','data-edit-income','data-delete','data-view-file','data-delete-rule','data-edit-tx','data-i']);
 for(const n of Array.from(t.content.querySelectorAll('*'))){
  if(!tags.has(n.tagName)){n.remove();continue}
  for(const a of Array.from(n.attributes)){
   if(a.name==='style'){
    const safe=[];for(const prop of Array.from(n.style)){const v=n.style.getPropertyValue(prop);if(!/url\s*\(|expression\s*\(|@|\\|[<>]/i.test(v)&&(/^(width|height|min-width|max-width|margin(?:-[a-z]+)?|padding(?:-[a-z]+)?|text-align|font-weight|font-size|color|background(?:-color)?|display|gap|flex(?:-[a-z]+)?|grid(?:-[a-z]+)?|border(?:-[a-z]+)?|overflow(?:-[a-z]+)?|white-space|--score)$/.test(prop)))safe.push(prop+':'+v)}
    n.removeAttribute('style');if(safe.length)n.setAttribute('style',safe.join(';'));continue
   }
   if(!attrs.has(a.name)&&!(a.name==='open'&&n.tagName==='DETAILS'&&n.id==='pfSiaFallback'))n.removeAttribute(a.name);
  }
 }
 target.replaceChildren(t.content);
}
function pfValidateBackup(raw){
 const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 if(!plain(raw)||!plain(raw.profile)||!Array.isArray(raw.incomeSources))throw Error('O arquivo não possui a estrutura do Personal Financeiro.');
 for(const k of Object.keys(defaultState)){
  if(!Object.prototype.hasOwnProperty.call(raw,k))continue;
  const v=raw[k],d=defaultState[k];
  if(Array.isArray(d)&&(!Array.isArray(v)||v.some(x=>!plain(x))))throw Error('Estrutura inválida: '+k);
  if(plain(d)&&!plain(v))throw Error('Estrutura inválida: '+k);
 }
 let count=0;
 function check(x,depth=0){
  if(++count>500000||depth>40)throw Error('Arquivo excessivamente complexo.');
  if(typeof x==='number'&&!Number.isFinite(x))throw Error('Número inválido.');
  if(typeof x==='string'&&x.length>1000000)throw Error('Campo de texto excessivamente longo.');
  if(x&&typeof x==='object')for(const k of Object.keys(x)){
   if(k==='__proto__'||k==='constructor'||k==='prototype')throw Error('Chave não permitida.');
   check(x[k],depth+1);
  }
 }
 check(raw);
 if(raw.bankStatements!==undefined)pfCheckAccountStatements(raw.bankStatements);
 if(raw.payrollRecords!==undefined&&(!Array.isArray(raw.payrollRecords)||raw.payrollRecords.some(b=>!b||typeof b.month!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(b.month)||!Array.isArray(b.rows)||![b.gross,b.deductions,b.net].every(Number.isSafeInteger)||b.rows.some(r=>!r||typeof r.label!=='string'||![r.pay,r.ded].every(Number.isSafeInteger)))))throw Error('Histórico de BP inválido.');
 if(raw.centralSummaries!==undefined){if(!Array.isArray(raw.centralSummaries)||raw.centralSummaries.length>1200)throw Error('Histórico de resumos inválido.');const months=new Set();for(const x of raw.centralSummaries){pfValidateCentral(x);if(months.has(x.month))throw Error('Resumo mensal duplicado.');months.add(x.month)}}
 const next=migrate(raw);
 // Keep endpoint configuration from the old backup, but never activate old API calls.
 next.settings.driveEnabled=false;next.settings.driveAutoSync=false;next.settings.barracaEnabled=false;next.settings.businessAutoSync=false;
 return next;
}
function pfDownloadJson(raw,name){
 const u=URL.createObjectURL(new Blob([raw],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);
}

function migrate(raw){
  const s={...clone(defaultState),...(raw||{})};
  s.profile={...clone(defaultState.profile),...(raw?.profile||{})};
  s.settings={...clone(defaultState.settings),...(raw?.settings||{})};
  s.habits={...clone(defaultState.habits),...(raw?.habits||{})};
  s.businessData={...clone(defaultState.businessData),...(raw?.businessData||{})};
  for(const k of ['expenses','debts','goals','investments','cards','subscriptions','provisions','assets','history','transactions','importHistory','categoryRules']) if(!Array.isArray(s[k])) s[k]=[];
  if(!Array.isArray(s.incomeSources)) s.incomeSources=[];
  if(!Array.isArray(s.incomeEntries)) s.incomeEntries=[];
  return s;
}
function load(){try{pfPersisted=localStorage.getItem(KEY);return pfPersisted===null?clone(defaultState):pfValidateBackup(JSON.parse(pfPersisted))}catch(e){pfLoadError=true;alert('Não foi possível ler os dados locais. Nenhuma gravação será permitida. Preserve seu backup original.');return clone(defaultState)}}
function pfWriteLocal(next){
 if(pfLoadError)throw Error('Dados locais não puderam ser lidos. Nenhum arquivo será substituído.');
 if(localStorage.getItem(KEY)!==pfPersisted)throw Error('Outra aba modificou os dados. Exporte se necessário e recarregue antes de continuar.');
 const raw=JSON.stringify(next);localStorage.setItem(KEY,raw);if(localStorage.getItem(KEY)!==raw)throw Error('Salvamento local não confirmado.');pfPersisted=raw;
}
function pfLocalCheck(){
 if(pfLoadError)return {status:'blocked',message:'Leitura local inválida. Preserve o arquivo original.'};
 const raw=localStorage.getItem(KEY);
 if(raw!==pfPersisted)return {status:'changed',message:'Outra aba alterou os registros. Recarregue antes de continuar.'};
 if(raw===null)return {status:'empty',message:'Não há cópia gravada neste navegador. Confira o histórico do Drive e o backup original antes de enviar.'};
 try{
  const validated=JSON.stringify(pfValidateBackup(JSON.parse(raw))),current=JSON.stringify(state);
  if(validated!==current)return {status:'different',message:'Há diferenças nos dados em memória. Exporte uma cópia antes de continuar.'};
  return raw===current?{status:'ready',message:'Formato local conferido. A referência remota ainda precisa ser conferida separadamente.'}:{status:'format',message:'Registros locais válidos; falta gravar somente a adaptação de formato desta versão.'};
 }catch(e){return {status:'blocked',message:'Não foi possível conferir os registros locais.'}}
}
function pfSaveLocalFormat(){
 const c=pfLocalCheck();
 if(c.status!=='format')throw Error(c.message);
 const raw=pfPersisted,next=pfValidateBackup(JSON.parse(raw)),key=KEY+'.beforeLocalFormat';
 if(JSON.stringify(next)!==JSON.stringify(state)||localStorage.getItem(KEY)!==raw)throw Error('Dados alterados durante a conferência.');
 const old=localStorage.getItem(key);
 if(old!==null&&old!==raw)throw Error('Existe uma cópia de formato anterior. Baixe-a e preserve-a antes de continuar.');
 localStorage.setItem(key,raw);
 if(localStorage.getItem(key)!==raw)throw Error('Cópia original não confirmada.');
 pfWriteLocal(next);state=next;
}
function pfLocalCheckHTML(){
 const c=pfLocalCheck();
 return '<h3>Conferência local</h3><p>'+pfBpEscape(c.message)+'</p><button class="ghost" data-action="pf-local-format" '+(c.status==='format'?'':'disabled')+'>Conferir e salvar formato local</button> <button class="ghost" data-action="pf-local-original">Baixar cópia original de formato</button><p class="muted">Somente neste navegador. Não envia, não restaura o Drive e não muda a referência de sincronização.</p>';
}
function pfBeforeReplace(raw){if(pfLoadError||localStorage.getItem(KEY)!==pfPersisted)throw Error('Dados locais alterados ou indisponíveis. Recarregue antes de continuar.');
 localStorage.setItem(KEY+'.beforeImport',raw);
 if(localStorage.getItem(KEY+'.beforeImport')!==raw)throw Error('Backup local não confirmado.');
}
let driveSyncTimer=null;
let driveSyncBusy=false;
function save(skipCloud=false){
 try{pfWriteLocal(state);render();pfCloud.changed()}catch(e){pfCloud.pauseOnError();alert('Dados não salvos: '+e.message+' Exporte uma cópia antes de recarregar.');}
}
function scheduleDrivePush(){if(PF_MIGRATION_PREVIEW)return;clearTimeout(driveSyncTimer);driveSyncTimer=setTimeout(()=>pushDriveState(true),1400)}
function driveBaseUrl(){return String(state.settings?.driveUrl||PF_HOSTED_APP_URL||'').trim()}
async function driveRequestGet(api){
  if(PF_MIGRATION_PREVIEW){throw new Error('API bloqueada nesta prévia.');}
  if(pfHasGasBridge()){
    if(api==='status') return await pfGasCall('pfClientStatus');
    if(api==='state') return await pfGasCall('pfClientLoadState');
  }
  const url=driveBaseUrl();if(!url)throw new Error('Informe a URL do Web App do Personal Financeiro.');
  const sep=url.includes('?')?'&':'?';
  const r=await fetch(`${url}${sep}api=${encodeURIComponent(api)}&_=${Date.now()}`,{cache:'no-store'});
  if(!r.ok)throw new Error(`HTTP ${r.status}`);return await r.json();
}
async function driveRequestPost(payload){
  if(PF_MIGRATION_PREVIEW){throw new Error('API bloqueada nesta prévia.');}
  if(pfHasGasBridge()) return await pfGasCall('pfClientSaveState',payload);
  const url=driveBaseUrl();if(!url)throw new Error('Informe a URL do Web App do Personal Financeiro.');
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(payload),cache:'no-store'});
  if(!r.ok)throw new Error(`HTTP ${r.status}`);return await r.json();
}
async function pushDriveState(silent=false){
  if(driveSyncBusy)return; driveSyncBusy=true;
  try{
    if(!silent)toast('Salvando no Drive...');
    const clean=clone(state);clean.settings.lastDriveSync=new Date().toISOString();
    const data=await driveRequestPost({action:'saveState',state:clean,appVersion:'6.6.2'});
    if(data.ok===false||data.sucesso===false)throw new Error(data.erro||'Falha ao salvar');
    state.settings.lastDriveSync=data.updatedAt||clean.settings.lastDriveSync;
    localStorage.setItem(KEY,JSON.stringify(state));
    if(!silent){render();toast('Dados salvos no Drive')}
  }catch(e){if(!silent)alert(`Não foi possível salvar no Drive.\n\n${e.message}`);else console.warn('Drive sync:',e)}finally{driveSyncBusy=false}
}
async function pullDriveState(){
  if(driveSyncBusy)return; driveSyncBusy=true;
  try{
    toast('Carregando dados do Drive...');
    const data=await driveRequestGet('state');
    if(data.ok===false||data.sucesso===false)throw new Error(data.erro||'Falha ao carregar');
    if(!data.state)throw new Error('Ainda não existe um estado salvo na planilha. Use “Enviar dados para o Drive” primeiro.');
    const keepDrive={driveUrl:state.settings.driveUrl,driveEnabled:true,driveAutoSync:state.settings.driveAutoSync};
    state=migrate(data.state);state.settings={...state.settings,...keepDrive,lastDriveSync:data.updatedAt||state.settings.lastDriveSync||''};
    localStorage.setItem(KEY,JSON.stringify(state));render();toast('Dados carregados do Drive');
  }catch(e){alert(`Não foi possível carregar do Drive.\n\n${e.message}`)}finally{driveSyncBusy=false}
}
async function testDriveSync(){
  try{toast('Testando conexão...');const data=await driveRequestGet('status');if(data.ok===false||data.sucesso===false)throw new Error(data.erro||'Resposta inválida');toast(`Drive conectado: ${data.planilha||'Personal Financeiro'}`)}catch(e){alert(`Falha na conexão com o Drive.\n\n${e.message}`)}
}

function businessNetProfit(){return Number(state.businessData?.adjustedProfit||0)}
function businessStockCost(){return Number(state.businessData?.stockConsumption||0)}
function businessStockPurchases(){return Number(state.businessData?.stockPurchases||0)}
async function syncBusinessIntegrated(silent=false){
  if(PF_MIGRATION_PREVIEW){if(!silent)toast('Integração bloqueada nesta prévia');return;}
  if(!state.settings?.driveUrl||!state.settings?.driveEnabled){if(!silent)toast('Ative a conexão com o Drive primeiro');return}
  try{
    if(!silent)toast('Atualizando Barraca + Estoque...');
    let data;
    if(pfHasGasBridge()) data=await pfGasCall('pfClientBusinessSummary',monthKey());
    else {
      const base=driveBaseUrl();
      const sep=base.includes('?')?'&':'?';
      const resp=await fetch(`${base}${sep}api=business&competencia=${encodeURIComponent(monthKey())}&_=${Date.now()}`,{cache:'no-store'});
      if(!resp.ok)throw new Error(`HTTP ${resp.status}`);
      data=await resp.json();
    }
    if(data.ok===false||data.sucesso===false)throw new Error(data.erro||'Resposta inválida');
    const b=data.barraca||{},e=data.estoque||{},r=data.resultado||{};
    const mode=state.settings?.businessDiscountMode||'compras';
    const discount=mode==='consumo'?Number(e.consumoBarraca||0):Number(e.compras||0);
    const adjusted=Number(b.lucroLiquido||0)-discount;
    state.businessData={
      month:String(data.competencia||monthKey()),
      barracaProfit:Number(b.lucroLiquido||0),
      barracaRevenue:Number(b.faturamento||0),
      barracaEmployees:Number(b.funcionarios||0),
      barracaExpenses:Number(b.despesas||0),
      stockPurchases:Number(e.compras||0),
      stockConsumption:Number(e.consumoBarraca||0),
      stockReimbursable:Number(e.reembolsavel||0),
      adjustedProfit:adjusted,
      lastSync:String(data.atualizadoEm||new Date().toISOString())
    };
    let src=state.incomeSources.find(s=>s.origin==='Barraca'||(s.name||'').toLowerCase()==='barraca');
    if(!src){src={id:uid(),name:'Barraca',type:'Negócio',expected:adjusted,conservative:adjusted*.7,active:true,origin:'Barraca'};state.incomeSources.push(src)}
    src.type='Negócio';src.origin='Barraca';src.active=true;src.expected=adjusted;src.conservative=Math.max(0,adjusted*.7);
    const competence=String(data.competencia||monthKey());
    const existing=state.incomeEntries.find(x=>x.barraca&&x.month===competence);
    const note=`Lucro Barraca ${money(state.businessData.barracaProfit)} · Compras estoque ${money(state.businessData.stockPurchases)} · Consumo estoque ${money(state.businessData.stockConsumption)} · Abatimento usado ${mode==='consumo'?'consumo':'compras'} · Resultado ajustado ${money(adjusted)}`;
    const entry={id:existing?.id||uid(),sourceId:src.id,sourceName:'Barraca',type:'Negócio',value:adjusted,month:competence,date:new Date().toISOString().slice(0,10),note,barraca:true,businessProfit:state.businessData.barracaProfit,stockConsumption:state.businessData.stockConsumption,stockPurchases:state.businessData.stockPurchases,adjustedProfit:adjusted};
    if(existing)Object.assign(existing,entry);else state.incomeEntries.push(entry);
    save(true);localStorage.setItem(KEY,JSON.stringify(state));render();
    if(state.settings?.driveAutoSync)scheduleDrivePush();
    if(!silent)toast('Barraca e Estoque atualizados');
  }catch(e){if(!silent)alert(`Não foi possível atualizar Barraca + Estoque.\n\n${e.message}`);else console.warn('Business sync:',e)}
}
function sum(arr,field='value'){return (arr||[]).reduce((a,x)=>a+Number(x[field]||0),0)}
function essential(){return sum((state.expenses||[]).filter(x=>x.cat==='Essencial'))}
function expenses(){return sum(state.expenses)}
function debtPayment(){return sum(state.debts,'payment')}
function reserve(){const g=(state.goals||[]).find(x=>(x.name||'').toLowerCase().includes('reserva'));return Number(g?.current||0)}
function assets(){return sum(state.assets,'value')+sum(state.investments,'value')}
function debts(){return sum(state.debts,'balance')}
function netWorth(){return assets()-debts()}
function activeSources(){return (state.incomeSources||[]).filter(x=>x.active!==false)}
function planningIncome(){
  const total=activeSources().reduce((a,s)=>{
    const e=Number(s.expected||0),c=Number(s.conservative||0);
    if(s.type==='Extra eventual') return a;
    if(s.type==='Variável recorrente'||s.type==='Negócio') return a+(c||e*.7);
    return a+(c||e);
  },0);
  return total||Number(state.profile.income||0);
}
function receivedIncome(month=monthKey()){return (state.incomeEntries||[]).filter(x=>x.month===month).reduce((a,x)=>a+Number(x.value||0),0)}
function actualSpending(month=monthKey()){return (state.transactions||[]).filter(x=>x.month===month&&x.countAsExpense!==false).reduce((a,x)=>a+Number(x.value||0),0)}
function importedCredits(month=monthKey()){return (state.transactions||[]).filter(x=>x.month===month&&x.kind==='credit').reduce((a,x)=>a+Math.abs(Number(x.value||0)),0)}
function cashflow(){return planningIncome()-expenses()-debtPayment()-sum(state.subscriptions,'value')-sum(state.provisions,'monthly')}
function monthsReserve(){const e=essential();return e?reserve()/e:0}
function incomeMix(){
  const src=activeSources(), total=src.reduce((a,s)=>a+Number(s.expected||0),0)||1;
  return src.map(s=>({...s,share:Number(s.expected||0)/total*100}));
}
function incomeBase(){return activeSources().filter(s=>s.type==='Fixa').reduce((a,s)=>a+Number(s.expected||0),0)}
function variableAverage(){return activeSources().filter(s=>['Variável recorrente','Negócio'].includes(s.type)).reduce((a,s)=>a+Number(s.conservative||s.expected||0),0)}
function score(){
 let org=Math.min(10,4+[state.expenses.length,state.goals.length,state.debts.length,state.assets.length,state.incomeSources.length].filter(n=>n>0).length);
 const inc=planningIncome(),cf=cashflow(),rate=inc?cf/inc:0;let flow=rate<0?1:Math.min(15,3+rate*30);
 let d=20;const comp=inc?debtPayment()/inc:0;d-=Math.min(16,comp*35);if(state.debts.some(x=>['Rotativo','Cheque especial'].includes(x.type)))d-=4;d=Math.max(0,d);
 let res=Math.min(15,15*monthsReserve()/Math.max(1,Number(state.settings.emergencyMonths||6)));
 let prot=state.profile.dependents>0?4:7;
 let inv=Math.min(15,(sum(state.investments,'monthly')/(inc||1))*50+(state.investments.length?3:0));
 let goals=Math.min(10,state.goals.length?4+Math.min(6,state.goals.filter(x=>x.target&&x.months).length*2):0);
 let hab=Object.values(state.habits).filter(Boolean).length;
 let total=Math.round(org+flow+d+res+prot+inv+goals+hab);
 if(cf<0)total=Math.min(total,50);if(state.debts.some(x=>x.type==='Rotativo'))total=Math.min(total,45);if(!reserve()&&state.profile.incomeType==='Variável')total=Math.min(total,65);
 return Math.max(0,Math.min(100,total));
}
function level(s){if(s<=10)return'Sobrevivência';if(s<=20)return'Emergência';if(s<=30)return'Recuperação';if(s<=40)return'Organização';if(s<=50)return'Estabilização';if(s<=60)return'Segurança';if(s<=70)return'Crescimento';if(s<=80)return'Construção de patrimônio';if(s<=90)return'Liberdade financeira';if(s<100)return'Independência';return'Excelência financeira'}

const pages=[['home','Início'],['income','Rendas'],['importer','Movimentações'],['budget','Orçamento'],['debts','Dívidas'],['settings','Configurações']];
const morePages=[['goals','Metas'],['investments','Investimentos'],['patrimony','Patrimônio'],['calendar','Calendário'],['simulator','Simulador'],['reports','Relatórios'],['personal','Plano financeiro']];
function nav(){
 const button=([id,label])=>`<button type="button" class="${page===id?'active':''}" ${page===id?'aria-current="page"':''} data-page="${id}">${label}</button>`;
 $('#nav').innerHTML=pages.map(button).join('')+'<details class="pf-more-nav" '+(morePages.some(([id])=>id===page)?'open':'')+'><summary>Mais ferramentas</summary><div>'+morePages.map(button).join('')+'</div></details>';
}
function render(){
 pfOpenDraft=false;
 nav();
 const titles={home:['Início','Seu painel financeiro inteligente'],income:['Rendas','Entradas registradas e contracheques'],budget:['Orçamento','Gastos registrados e planejamento separado'],debts:['Dívidas','Parcelas do cartão, consignados e empréstimos'],goals:['Metas','Objetivos e prioridades'],investments:['Investimentos','Aportes e crescimento'],patrimony:['Patrimônio','Ativos, dívidas e independência'],calendar:['Calendário','Entradas e compromissos'],simulator:['Simulador','Teste decisões antes de agir'],importer:['Movimentações','Gastos, faturas e histórico de importação'],reports:['Relatórios','Sua evolução financeira'],personal:['Personal','Sua próxima melhor decisão'],settings:['Configurações','Perfil, integração e dados']};
 $('#pageTitle').textContent=titles[page][0];$('#pageSubtitle').textContent=titles[page][1];pfRenderHtml($('#content'),views[page]());bind();pfCloud.refresh();pfSiaRelay.mount();
}
function card(t,b,span=4){return `<div class="card span-${span}"><div class="muted mini">${t}</div>${b}</div>`}
let pfSelectedPeriod='';
const pfMonthOk=v=>typeof v==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
const pfTxMonth=x=>pfMonthOk(x.statementMonth)?x.statementMonth:pfMonthOk(x.month)?x.month:String(x.date||'').slice(0,7);
function pfPeriodData(data,now,selection=''){
 const cents=v=>{const n=Math.round(Number(v)*100);return Number.isSafeInteger(n)&&n>0?n:0};
 const tx=(data.transactions||[]).filter(x=>pfMonthOk(pfTxMonth(x)));
 const income=(data.incomeEntries||[]).filter(x=>!x.barraca&&cents(x.value));
 const statementMonths=[...new Set((data.bankStatements||[]).flatMap(d=>d.rows.map(row=>row.date.slice(0,7))))];
 const months=[...new Set([now,...tx.map(pfTxMonth),...income.map(x=>x.month),...statementMonths])].filter(pfMonthOk).sort().reverse();
 const month=months.includes(selection)?selection:now;
 const rows=tx.filter(x=>pfTxMonth(x)===month).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
 const inflows=income.filter(x=>x.month===month).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
 const spend=rows.filter(x=>!x.quickCancelledAt&&cents(x.value)>0&&x.countAsExpense!==false&&!['payment','credit','summary','transfer'].includes(x.kind));
 const total=list=>list.reduce((n,x)=>n+cents(x.value),0);
 const cats=new Map();
 for(const x of spend){const name=typeof x.category==='string'&&x.category.trim()?x.category:'Outros';cats.set(name,(cats.get(name)||0)+cents(x.value));}
 const sections=[...cats].sort((a,b)=>b[1]-a[1]);
 const cardTx=tx.filter(x=>!x.quickCancelledAt&&x.source==='Banco do Brasil / Ourocard'&&x.file);
 const installments=spend.filter(x=>x.kind==='installment');
 const linkedCardRows=cardTx.filter(x=>x.statementMonth===month);
 const old=[...cardTx].filter(x=>!pfMonthOk(x.statementMonth))
  .sort((a,b)=>String(b.importedAt||'').localeCompare(String(a.importedAt||''))||String(b.date||'').localeCompare(String(a.date||'')))[0];
 const lastLegacy=old&&!linkedCardRows.length?cardTx.filter(x=>!pfMonthOk(x.statementMonth)&&(old.importBatchId?x.importBatchId===old.importBatchId:x.file===old.file)):[];
 const oldParcels=lastLegacy.filter(x=>x.kind==='installment'&&x.countAsExpense!==false);
 const bpArr=(data.payrollRecords||[]).filter(b=>pfMonthOk(b.month)).slice().sort((a,b)=>b.month.localeCompare(a.month));
 const pay= inflows.find(x=>pfMonthOk(x.payrollMonth));
 const declaredBp=pay?.payrollMonth||bpArr[0]?.month;
 const bp=bpArr.find(x=>x.month===declaredBp);
 const consignments=(bp?.rows||[]).filter(x=>x.category==='Consignado'&&Number.isSafeInteger(x.ded)&&x.ded>0);
 return {month,months,rows,inflows,spend,sections,received:total(inflows),spent:total(spend),
  credits:total(rows.filter(x=>!x.quickCancelledAt&&x.kind==='credit')),installments,installmentValue:total(installments),
  oldParcels,oldInstallmentValue:total(oldParcels),oldFile:oldParcels.length?old.file:null,cardCount:cardTx.length,pay,bp,bpCount:bpArr.length,
  consignments,consignmentValue:consignments.reduce((n,x)=>n+x.ded,0),importCount:(data.importHistory||[]).length};
}
function pfCheckAccountStatements(list){
 const hasDate=x=>typeof x==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(x)&&isoFromDMY(x)===x;
 const types=['card-payment','payroll','investment','fee','review'];
 if(!Array.isArray(list)||list.length>40||new Set(list.map(s=>s?.id)).size!==list.length||list.some(s=>!s||
 !/^[a-f0-9-]{36}$/.test(s.id||'')||!['Extrato OFX','Extrato PDF Banco do Brasil'].includes(s.format)||
 !hasDate(s.from)||!hasDate(s.to)||s.from>s.to||!Number.isFinite(Date.parse(s.at))||typeof s.checked!=='boolean'||
 (s.closing===null?s.balanceDate!==null:!Number.isSafeInteger(s.closing)||!hasDate(s.balanceDate))||
 !Array.isArray(s.rows)||!s.rows.length||s.rows.length>2000||s.rows.some(r=>!r||!hasDate(r.date)||r.date<s.from||r.date>s.to||
 typeof r.label!=='string'||r.label.length>110||!Number.isSafeInteger(r.cents)||!r.cents||Math.abs(r.cents)>1e12||!types.includes(r.kind))))
  throw Error('Histórico de extratos da conta inválido.');
}
function pfAccountHistory(){return [...(state.bankStatements||[])].sort((a,b)=>b.to.localeCompare(a.to)||b.at.localeCompare(a.at))}
const pfAccountDates=x=>pfDisplayDate(x.from)+' a '+pfDisplayDate(x.to);
function pfAccountSummary(data){
 const x=pfAccountStatement.inspect(data,state);
 return '<div class="pf-account-kpis">'+[
  ['Entradas na conta',x.inflow],['Saídas da conta',x.outflow],
  ['Saldo informado no extrato',data.closing],['Pagamentos de cartão',x.cardPayments],
  ['Créditos de salário identificados',x.payroll],['Aplicações/resgates (líquido)',x.investmentNet]
 ].map(([label,n])=>'<div><small>'+label+'</small><strong>'+(n==null?'Não informado':money(n/100))+'</strong></div>').join('')+
 '</div><p class="muted">'+(data.balanceDate?'Saldo do banco em '+pfDisplayDate(data.balanceDate)+'. Não é saldo disponível agora. ':'')+
 (data.checked?'Entradas e saídas conferidas com os saldos do PDF. ':'')+
 x.matches+' possível(is) correspondência(s) por data e valor; '+x.reviews+' movimento(s) sem classificação segura. Esses valores não são somados ao orçamento.</p>';
}
function pfAccountRows(data){
 const label={'card-payment':'Pagamento de cartão',payroll:'Crédito de salário',investment:'Aplicação ou resgate',fee:'Tarifa ou encargo',review:'Conferir'};
 const {rows}=pfAccountStatement.inspect(data,state);
 return '<div class="pf-table-wrap import-preview"><table><thead><tr><th>Data</th><th>Histórico</th><th>Tipo</th><th>Valor na conta</th></tr></thead><tbody>'+
 rows.map(r=>'<tr><td>'+pfDisplayDate(r.date)+'</td><td>'+pfBpEscape(r.label)+'</td><td>'+label[r.kind]+(r.match?' · Possível correspondência':'')+'</td><td>'+(r.cents>0?'+':'')+money(r.cents/100)+'</td></tr>').join('')+'</tbody></table></div>';
}
function pfAccountCompare(m,view){
 if(typeof pfAccountStatement==='undefined')return '';
 const x=pfAccountStatement.monthView(state.bankStatements||[],m.month,state);
 if(!x)return '';
 const item=(label,v)=>'<div><small>'+label+'</small><strong>'+v+'</strong></div>';
 const amount=c=>money(c/100);
 const amountWithCount=(value,count)=>count?amount(value):'Não identificado';
 const count=(total,found)=>total?found+' de '+total:'Sem registros';
 const entries={
  income:['Recebimentos no extrato',item('Créditos identificados como salário',amountWithCount(x.payroll,x.payrollCount))+item('Possíveis correspondências com entradas registradas',count(x.payrollCount,x.payrollMatches)),'Compara a data e o valor com as entradas registradas. Outros créditos, como Pix e resgates, não viram renda automaticamente.'],
  budget:['Saídas da conta no período',item('Total que saiu da conta',amount(x.outflow))+item('Compras identificadas na conta',amount(x.debitPurchases))+item('Tarifas e encargos identificados',amount(x.fees))+item('Outras saídas a conferir',amount(x.otherDebits)),'A saída de caixa inclui pagamentos de cartão e aplicações. Não some o total acima aos gastos registrados. Compras na conta podem já ter sido lançadas por nota ou chat.'],
  debts:['Pagamentos de cartão no extrato',item('Pagamentos identificados',amountWithCount(x.cardPayments,x.cardCount))+item('Possíveis correspondências na fatura',count(x.cardCount,x.cardMatches)),'Compara data e valor com os pagamentos registrados na fatura Ourocard. Não confirma saldo devedor, quitação nem próximas parcelas.']
 }[view];
 return '<section class="card span-12 pf-bank-compare" id="pfBankCompare-'+view+'"><div class="row between"><div><h3>'+entries[0]+'</h3><p class="muted">Movimentos de '+pfAccountDates(x)+' · um extrato, não necessariamente o mês completo.'+(x.other?' Outros extratos do mês não foram somados.':'')+'</p></div><button class="ghost" data-action="pf-extrato:'+x.id+'">Abrir extrato</button></div><div class="pf-account-kpis">'+entries[1]+'</div><p class="muted">'+entries[2]+'</p></section>';
}
function pfAccountCard(){
 const docs=pfAccountHistory(),latest=docs[0];
 if(!latest)return '<section class="card span-12"><h3>Extratos da conta</h3><p class="muted">Importe o OFX da conta-corrente ou um PDF compatível do BB. O extrato não cria novas despesas ou parcelas.</p><button class="ghost" data-action="pf-choose-source-file">Adicionar extrato</button></section>';
 const list=('<details><summary>Histórico de extratos</summary>'+docs.map(x=>'<div class="pf-doc-row"><div><strong>'+pfAccountDates(x)+'</strong><small>'+x.format+'</small></div><button class="ghost" data-action="pf-extrato:'+x.id+'">Abrir extrato</button></div>').join('')+'</details>');
 return '<section class="card span-12"><div class="row between"><div><h3>Extrato da conta</h3><p class="muted">Último período disponível: '+pfAccountDates(latest)+'. Outros extratos não foram somados a este.</p></div><button class="ghost" data-action="pf-extrato:'+latest.id+'">Abrir extrato</button></div>'+pfAccountSummary(latest)+list+'</section>';
}
function pfReviewAccountStatement(data){
 const before=JSON.stringify(state);
 const saved=pfAccountHistory();
 const existing=saved.find(x=>pfAccountStatement.key(x)===pfAccountStatement.key(data));
 if(existing){
  openModal('<h3>Extrato já registrado</h3><p>O mesmo período e os mesmos movimentos já estão salvos. Nada foi gravado de novo.</p><button class="ghost" id="pfStatementClose">Fechar</button>');
  $('#pfStatementClose').onclick=closeModal;return;
 }
 const draft={...data,id:crypto.randomUUID(),at:new Date().toISOString()};
 pfCheckAccountStatements([...saved,draft]);
 const overlapping=saved.some(x=>data.from<=x.to&&x.from<=data.to);
 openModal('<div class="row between"><h3>Revisar extrato da conta</h3><button class="ghost" id="pfStatementClose">Fechar</button></div><p>'+pfAccountDates(data)+' · '+data.format+'</p>'+
 '<p class="muted">Você vai guardar um retrato da conta, sem registrar outra renda, gasto ou dívida. O arquivo original e os números da agência e conta não serão guardados.</p>'+
 (overlapping?'<p class="muted">As datas coincidem com outro extrato. Eles ficarão separados e os valores não serão somados.</p>':'')+
 pfAccountSummary(data)+pfAccountRows(data)+'<button class="primary" id="pfStatementSave">Guardar extrato</button>');
 $('#pfStatementClose').onclick=closeModal;
 $('#pfStatementSave').onclick=()=>{try{
  if(JSON.stringify(state)!==before)throw Error('Os dados mudaram durante a revisão. Abra novamente o arquivo.');
  const next={...state,bankStatements:[...(state.bankStatements||[]),draft]};
  pfWriteLocal(next);state=next;closeModal();pfSelectedPeriod=draft.rows.reduce((last,r)=>r.date>last?r.date:last,'').slice(0,7);page='home';render();$('#pfBankCompare-home h3')?.focus();pfCloud.changed();
  toast('Extrato guardado, sem alterar seus lançamentos.');
 }catch(e){alert('Extrato não guardado: '+e.message)}};
}
function pfPeriod(){return pfPeriodData(state,monthKey(),pfSelectedPeriod)}
function pfPeriodSelect(m){
 return '<label class="pf-period-label">Mês consultado<select id="pfPeriod" aria-label="Mês consultado">'+m.months.map(v=>'<option value="'+v+'" '+(m.month===v?'selected':'')+'>'+pfDisplayMonth(v)+'</option>').join('')+'</select></label>';
}
function pfVal(cents,known=true){return known?money(cents/100):'Sem registro'}
function pfCategoryPanel(m){
 if(!m.sections.length)return '<p class="muted">Nenhum gasto identificado neste mês. Isso não significa que não houve gastos.</p>';
 return '<ul class="pf-cat-list">'+m.sections.slice(0,5).map(([name,n])=>'<li><div class="row between"><span>'+pfBpEscape(name)+'</span><strong>'+pfVal(n)+'</strong></div><div class="progress"><span style="width:'+Math.min(100,n/m.spent*100)+'%"></span></div></li>').join('')+'</ul>';
}
function pfHomeBank(m){
 const latest=pfAccountHistory()[0];
 const month=typeof pfAccountStatement==='undefined'?null:pfAccountStatement.monthView(state.bankStatements||[],m.month,state);
 const id=month?.id||latest?.id;
 const action=id?'pf-extrato:'+id:'pf-choose-source-file';
 const label=month?'Abrir extrato':latest?'Abrir último extrato':'Adicionar extrato';
 const status=month?'Movimentos de '+pfAccountDates(month)+'.':latest?'Nenhum extrato com movimentos neste mês. Último guardado: '+pfAccountDates(latest)+'.':'Nenhum extrato guardado neste aparelho.';
 return {month,action,label,status};
}
function pfCombinedExpenses(m,bank){
 const month=bank.month;
 if(!month)return {...m,bankSpending:null};
 const result=pfAccountStatement.reconcileExpenses(month,state.transactions||[]);
 const added=result.added.map(r=>({...r,category:categoryFor(r.description)}));
 const addedTotal=added.reduce((n,r)=>n-r.cents,0),categories=new Map(m.sections);
 for(const r of added)categories.set(r.category,(categories.get(r.category)||0)-r.cents);
 const card=m.spend.filter(x=>x.source==='Banco do Brasil / Ourocard').reduce((n,x)=>n+Math.round(Number(x.value)*100),0);
 return {...m,spent:m.spent+addedTotal,sections:[...categories].sort((a,b)=>b[1]-a[1]),
  bankSpending:{...result,added,addedTotal,card,registered:m.spent,month}};
}
function pfCombinedAmount(m){return pfVal(m.spent,m.spend.length>0||!!m.bankSpending?.added.length)}
function pfCombinedDetails(m){
 const a=m.bankSpending;if(!a)return '';
 const fmt=pfVal;
 const note='Fatura Ourocard: '+fmt(a.card)+' · Outros lançamentos: '+fmt(a.registered-a.card)+' · Compras só no extrato: '+fmt(a.addedTotal)+'.';
 const paymentNote=a.month.cardCount?' Pagamentos de cartão: '+fmt(a.month.cardPayments)+' (só saída da conta; '+a.month.cardMatches+' de '+a.month.cardCount+' coincidem em data e valor com o Ourocard).':'';
 const checkNote=a.possible.length||a.unclassified.length?' Fora do total: '+a.possible.length+' possível(is) duplicidade(s) e '+a.unclassified.length+' outra(s) saída(s) sem classificação segura.':'';
 const row=(r,status)=>'<li><span>'+pfDisplayDate(r.date)+' · '+pfBpEscape(r.label)+' <small>('+status+')</small></span><strong>'+fmt(-r.cents)+'</strong></li>';
 const list=[...a.added.map(r=>row(r,pfBpEscape(r.category))),...a.possible.map(r=>row(r,'possível duplicidade')), ...a.unclassified.map(r=>row(r,'fora do total'))];
 return '<div class="pf-combined-detail"><p class="muted">'+note+paymentNote+checkNote+'</p>'+
  (list.length?'<details><summary>Ver conferência do extrato</summary><ul class="pf-parcel-list">'+list.join('')+'</ul></details>':'')+'</div>';
}
function pfHomeBankPanel(bank){
 const {month,action,label,status}=bank;
 const kpi=(label,v)=>'<div><small>'+label+'</small><strong>'+v+'</strong></div>';
 return '<section class="pf-home-bank" id="pfBankCompare-home" aria-labelledby="pfHomeBankTitle"><div class="row between"><div><h3 id="pfHomeBankTitle" tabindex="-1">Extrato da conta-corrente</h3><p>'+status+'</p></div><button class="ghost" data-action="'+action+'">'+label+'</button></div>'+
 (month?'<div class="pf-home-bank-kpis">'+kpi('Entrou na conta',pfVal(month.inflow))+kpi('Saiu da conta',pfVal(month.outflow))+kpi(month.balanceDate?'Saldo do extrato em '+pfDisplayDate(month.balanceDate):'Saldo do extrato',month.closing==null?'Não informado':pfVal(month.closing))+
 '</div><p class="pf-home-bank-note">Não é saldo em tempo real. O total de saídas não é somado aos gastos; só entram compras identificadas sem possível duplicidade.'+(month.other?' Outros extratos do mês não foram somados.':'')+'</p>':'')+'</section>';
}
function pfDocumentLinks(m,bank){
 const bp=m.bp?'<strong>BP da Marinha · '+pfDisplayMonth(m.bp.month)+'</strong><small>'+(m.pay?'Líquido registrado em '+pfDisplayDate(m.pay.date)+'.':'Documento arquivado; o recebimento é conferido em Rendas.')+'</small>':'<strong>Contracheque</strong><small>Nenhum documento no histórico.</small>';
 return '<div class="pf-doc-row"><div>'+bp+'</div><button class="ghost" data-page="income">Ver rendas</button></div><div class="pf-doc-row"><div><strong>Fatura do cartão</strong><small>'+(m.cardCount?'Lançamentos Ourocard no histórico. Veja compras, parcelas e pagamentos.':m.importCount?'Há arquivos importados. Veja o histórico de movimentações.':'Nenhuma fatura Ourocard no histórico deste aparelho.')+'</small></div><button class="ghost" data-page="importer">Ver movimentações</button></div><div class="pf-doc-row"><div><strong>Extrato da conta-corrente</strong><small>'+bank.status+'</small></div><button class="ghost" data-action="'+bank.action+'">'+bank.label+'</button></div>';
}
function pfParcelPanel(m){
 const part=[...m.installments].sort((a,b)=>Number(b.value)-Number(a.value));
 const legacy=[...m.oldParcels].sort((a,b)=>Number(b.value)-Number(a.value));
 const lines=(rows)=>rows.slice(0,5).map(x=>'<li><span>'+pfBpEscape(x.description||'Parcela')+'</span><strong>'+money(Number(x.value))+'</strong></li>').join('');
 return '<section class="card span-12"><h3>Parcelas do cartão</h3><p class="muted">Parcelas registradas no período, não saldo devedor nem parcelas futuras. Não são somadas às dívidas cadastradas.</p>'+
 (part.length?'<div class="kpi">'+pfVal(m.installmentValue)+'</div><p class="muted">'+part.length+' parcela(s) no período</p><ul class="pf-parcel-list">'+lines(part)+'</ul>':'<p class="muted">Sem parcelas identificadas no período.</p>')+
 (legacy.length?'<div class="pf-legacy-parcels"><strong>Última fatura antiga: '+pfVal(m.oldInstallmentValue)+' em '+legacy.length+' parcela(s)</strong><p class="muted">Competência não identificada. É a visão do arquivo, não um valor para somar novamente ao mês.</p><button class="ghost" data-view-file="'+encodeURIComponent(m.oldFile)+'">Ver fatura</button></div>':'')+
 '<button class="ghost" data-page="importer">Ver movimentações</button></section>';
}
function home(){
 const period=pfPeriod(),bank=pfHomeBank(period),m=pfCombinedExpenses(period,bank);
 return '<div class="grid pf-actual" id="pfMonthOverview"><section class="card span-12 pf-month-head"><div class="row between"><div><small>VISÃO DO MÊS</small><h2>Resumo do mês</h2><p>Veja quanto gastou e quanto entrou ou saiu da conta.</p></div>'+pfPeriodSelect(m)+'</div><div class="pf-actual-kpis">'+
 '<div><span>Entradas pessoais registradas</span><strong id="pfHomeIncome">'+pfVal(m.received,m.inflows.length>0)+'</strong><small>Por mês do recebimento.</small></div>'+
 '<div><span>Gastos identificados</span><strong id="pfHomeSpent">'+pfCombinedAmount(m)+'</strong><small>Fatura, outros lançamentos e compras da conta sem possível duplicidade.</small></div>'+
 '<div><span>Parcelas do cartão no período</span><strong id="pfHomeParcels">'+pfVal(m.installmentValue,m.installments.length>0)+'</strong><small>Já incluídas nos gastos acima.</small></div>'+
 '</div><p class="pf-actual-note">Pagamento de fatura não é nova compra. A fatura usa a competência identificada; as compras da conta usam a data do extrato.</p>'+pfHomeBankPanel(bank)+'</section>'+
 '<section class="card span-6"><div class="row between"><h3>Maiores categorias</h3><button class="ghost" data-page="importer">Ver gastos</button></div>'+pfCategoryPanel(m)+pfCombinedDetails(m)+'</section>'+
 '<section class="card span-6"><h3>Documentos e lançamentos</h3>'+pfDocumentLinks(m,bank)+'<button class="ghost" data-action="pf-choose-source-file">Adicionar documento</button></section>'+
 pfCentralCard()+
 '<section class="card span-12"><details><summary>Planejamento, score e reserva</summary><div class="pf-doc-row"><div><strong>Score de planejamento: '+score()+'/100</strong><small>Usa seu cadastro e pode não refletir todos os dados reais.</small></div><button class="ghost" data-page="personal">Ver plano</button></div><div class="pf-doc-row"><div><strong>Renda mensal planejada: '+money(planningIncome())+'</strong><small>Não é dinheiro disponível.</small></div><button class="ghost" data-page="budget">Ver orçamento</button></div></details></section></div>';
}

function income(){
 const m=pfPeriod(),mix=incomeMix(),plan=planningIncome();
 return `<div class="grid pf-actual">
 <section class="card span-12 pf-month-head"><div class="row between"><div><small>RENDAS</small><h2>Entrou de verdade</h2><p>Os repasses do negócio não entram aqui só porque a Central mostrou um resultado.</p></div>${pfPeriodSelect(m)}</div><div class="pf-actual-kpis">
 <div><span>Recebido no período</span><strong id="pfIncomeRecorded">${pfVal(m.received,m.inflows.length>0)}</strong><small>${m.inflows.length} lançamento(s) de entrada</small></div>
 <div><span>Renda mensal planejada</span><strong>${money(plan)}</strong><small>Estimativa do cadastro; não é valor recebido.</small></div>
 <div><span>Contracheque ${m.bp?pfDisplayMonth(m.bp.month):''}</span><strong>${m.bp?pfVal(m.bp.net):'Sem documento'}</strong><small>${m.pay?'Recebimento registrado em '+pfDisplayDate(m.pay.date):'Documento não é comprovante de crédito na conta.'}</small></div></div></section>
 <section class="card span-12"><div class="row between"><div><h3 class="section-title">Entradas do mês</h3><p class="muted">O contracheque fica na competência original. O recebimento entra na data registrada.</p></div><button class="primary" data-action="add-income-entry">Registrar entrada</button></div><div class="pf-table-wrap">${incomeEntryRows(m)}</div></section>
 ${pfAccountCompare(m,'income')}
 ${pfBpHistory()}
 ${state.incomeEntries.some(x=>x.barraca&&x.month===m.month)?`<section class="card span-12"><details><summary>Histórico automático da Barraca (separado da renda pessoal)</summary><div class="pf-table-wrap">${incomeEntryRows({inflows:state.incomeEntries.filter(x=>x.barraca&&x.month===m.month)})}</div></details></section>`:''}
 <div class="card span-12"><details><summary>Fontes e valores planejados</summary><div class="row between"><p class="muted">Altere aqui a previsão, não o valor já recebido.</p><button class="ghost" data-action="add-income-source">Nova fonte</button></div><div class="pf-table-wrap">${incomeSourceRows(mix)}</div></details></div>
 ${pfCentralCard()}</div>`;
}
function incomeSourceRows(mix){if(!mix.length)return'<p class="muted">Nenhuma fonte cadastrada.</p>';return `<table><tr><th>Fonte</th><th>Tipo</th><th>Esperado</th><th>Planejamento</th><th>Participação</th><th></th></tr>${mix.map(s=>`<tr><td><strong>${s.name}</strong><div class="mini muted">${s.origin||''}</div></td><td>${s.type}</td><td>${money(s.expected)}</td><td>${money(s.type==='Extra eventual'?0:(s.conservative||s.expected))}</td><td>${pct(s.share)}</td><td><button class="ghost" data-edit-income="${s.id}">Editar</button> <button class="ghost" data-delete="income:${s.id}">Excluir</button></td></tr>`).join('')}</table>`}
function incomeEntryRows(m=pfPeriod()){const rows=m.inflows;if(!rows.length)return'<p class="muted">Nenhuma entrada registrada neste mês.</p>';return `<table><tr><th>Data</th><th>Origem</th><th>Valor</th><th>Classificação</th><th></th></tr>${rows.map(x=>`<tr><td>${pfDisplayDate(x.date)}</td><td><strong>${pfBpEscape(x.sourceName||'Renda extra')}</strong><div class="mini muted">${pfBpEscape(x.note||'')}</div></td><td>${money(x.value)}</td><td>${pfBpEscape(x.type||'')}</td><td><button class="ghost" data-delete="incomeEntry:${x.id}">Excluir</button></td></tr>`).join('')}</table>`}
function barracaStatus(){
 const src=(state.incomeSources||[]).find(s=>s.origin==='Barraca'||(s.name||'').toLowerCase().includes('barraca'));
 const last=[...(state.incomeEntries||[])].filter(x=>x.barraca).sort((a,b)=>(b.date||'').localeCompare(a.date||''))[0];
 if(!src&&!state.settings.barracaEnabled)return `<span class="badge">NÃO CONECTADA</span><p>Você pode cadastrar a Barraca como <strong>Negócio</strong> manualmente ou ativar a integração em Configurações.</p>`;
 const bd=state.businessData||{}; return `<span class="badge">${bd.lastSync?'BARRACA + ESTOQUE ATIVOS':(state.settings.barracaEnabled?'INTEGRAÇÃO ATIVA':'CADASTRADA')}</span><p><strong>Fonte:</strong> ${src?.name||'Barraca'}</p>${bd.lastSync?`<table><tr><td><strong>Faturamento da Barraca</strong></td><td><strong>${money(bd.barracaRevenue)}</strong></td></tr><tr><td>Funcionários</td><td>− ${money(bd.barracaEmployees)}</td></tr><tr><td>Despesas da Barraca</td><td>− ${money(bd.barracaExpenses)}</td></tr><tr><td>Lucro Controle da Barraca</td><td><strong>${money(bd.barracaProfit)}</strong></td></tr><tr><td>Consumo do Estoque</td><td>− ${money(bd.stockConsumption)}</td></tr><tr><td>Abatimento usado</td><td>${state.settings.businessDiscountMode==='consumo'?'Consumo da Barraca':'Compras do mês'}</td></tr><tr><td><strong>Resultado após estoque</strong></td><td><strong>${money(bd.adjustedProfit)}</strong></td></tr><tr><td>Compras de estoque no mês</td><td>${money(bd.stockPurchases)}</td></tr><tr><td>Saídas reembolsáveis</td><td>${money(bd.stockReimbursable)}</td></tr></table><p class="mini muted">Atualizado em ${new Date(bd.lastSync).toLocaleString('pt-BR')}.</p>`:(last?`<p><strong>Última sincronização:</strong> ${pfDisplayDate(last.date||'-')} · lucro líquido ${money(last.businessProfit||last.value||0)} · valor lançado ${money(last.value)}</p>`:'<p class="muted">Ainda não há sincronizações registradas.</p>')}`;
}

function budget(){
 const period=pfPeriod(),m=pfCombinedExpenses(period,pfHomeBank(period));
 return `<div class="grid pf-actual"><section class="card span-12"><div class="row between"><div><h3>Gastos do período</h3><p class="muted">Fatura, outros lançamentos e compras identificadas no extrato, sem recontar pagamentos de fatura.</p></div>${pfPeriodSelect(m)}</div>
 <div class="kpi">${pfCombinedAmount(m)}</div>${pfCategoryPanel(m)}${pfCombinedDetails(m)}<button class="ghost" data-page="importer">Ver movimentações</button></section>
 ${pfAccountCompare(m,'budget')}
 <section class="card span-12"><div class="row between"><div><h3>Planejamento mensal</h3><p class="muted">Renda planejada de ${money(planningIncome())}. Estimativa não é saldo bancário.</p></div><button class="primary" data-action="add-expense">Planejar despesa</button></div>
 ${state.expenses.length?listRows(state.expenses,'expense'):'<p class="muted">Nenhuma despesa planejada. Isso não significa que todo o valor da renda está disponível.</p>'}</section></div>`;
}
function debtsView(){
 const m=pfPeriod(),n=state.debts.length;
 const c=m.consignments.length?'<section class="card span-12"><h3>Consignados no contracheque · '+pfDisplayMonth(m.bp.month)+'</h3><div class="kpi">'+pfVal(m.consignmentValue)+'</div><p class="muted">Descontos já abatidos do líquido. O contracheque não informa o saldo devedor; esses valores não foram somados outra vez.</p><button class="ghost" data-action="bp-show:'+m.bp.month+'">Ver rubricas</button></section>':'';
 return `<div class="grid pf-actual"><section class="card span-12"><div class="row between"><div><small>COMPROMISSOS</small><h2>Dívidas e parcelas</h2><p class="muted">Empréstimos cadastrados, cartão e descontos em folha ficam separados.</p></div>${pfPeriodSelect(m)}</div></section>
 ${pfAccountCompare(m,'debts')}
 ${pfParcelPanel(m)}${c}
 <section class="card span-12"><div class="row between"><div><h3>Dívidas cadastradas</h3>${n?'<p class="muted">Saldo cadastrado: '+money(debts())+' · Parcelas mensais cadastradas: '+money(debtPayment())+'</p>':'<p class="muted">Nenhuma dívida cadastrada. Isso não significa saldo devedor zero.</p>'}</div><button class="primary" data-action="add-debt">Adicionar dívida</button></div>${n?listRows(state.debts,'debt'):''}</section></div>`;
}
function goals(){return `<div class="grid"><div class="card span-12"><div class="row between"><h3>Metas</h3><button class="primary" data-action="add-goal">Nova meta</button></div><div class="list">${state.goals.map(g=>{const p=Math.min(100,(g.current/(g.target||1))*100);return `<div class="list-item"><div class="row between"><strong>${g.name}</strong><span>${pct(p)}</span></div><div class="progress"><span style="width:${p}%"></span></div><div class="row between mini muted"><span>${money(g.current)} de ${money(g.target)}</span><span>${g.months||'-'} meses</span></div></div>`}).join('')||'<p class="muted">Nenhuma meta cadastrada.</p>'}</div></div></div>`}
function investments(){return `<div class="grid">${card('Investimentos',`<div class="kpi">${money(sum(state.investments,'value'))}</div>`,4)}${card('Aportes mensais',`<div class="kpi">${money(sum(state.investments,'monthly'))}</div>`,4)}${card('Taxa de aporte',`<div class="kpi">${pct(sum(state.investments,'monthly')/(planningIncome()||1)*100)}</div>`,4)}<div class="card span-12"><div class="row between"><h3>Carteira</h3><button class="primary" data-action="add-investment">Adicionar</button></div>${listRows(state.investments,'investment')}</div></div>`}
function patrimony(){const n=netWorth(),passive=sum(state.investments,'income'),cover=passive/(expenses()||1)*100;return `<div class="grid">${card('Ativos + investimentos',`<div class="kpi">${money(assets())}</div>`,4)}${card('Dívidas',`<div class="kpi">${money(debts())}</div>`,4)}${card('Patrimônio líquido',`<div class="kpi">${money(n)}</div>`,4)}${card('Renda dos ativos',`<div class="kpi">${money(passive)}/mês</div>`,6)}${card('Independência financeira',`<div class="kpi">${pct(cover)}</div><p class="muted">Percentual das despesas cobertas por renda dos ativos.</p>`,6)}<div class="card span-12"><div class="row between"><h3>Ativos</h3><button class="primary" data-action="add-asset">Adicionar</button></div>${listRows(state.assets,'asset')}</div></div>`}
function calendar(){const subs=sum(state.subscriptions,'value'),prov=sum(state.provisions,'monthly');return `<div class="grid">${card('Assinaturas/mês',`<div class="kpi">${money(subs)}</div>`,4)}${card('Provisões/mês',`<div class="kpi">${money(prov)}</div>`,4)}${card('Saldo projetado',`<div class="kpi">${money(cashflow())}</div>`,4)}<div class="card span-6"><div class="row between"><h3>Assinaturas</h3><button class="primary" data-action="add-subscription">Adicionar</button></div>${listRows(state.subscriptions,'subscription')}</div><div class="card span-6"><div class="row between"><h3>Provisões</h3><button class="primary" data-action="add-provision">Adicionar</button></div>${listRows(state.provisions,'provision')}</div></div>`}
function simulator(){return `<div class="grid"><div class="card span-6"><h3>Simular uma compra</h3><p class="muted">Usa valores planejados, não saldo bancário nem limite do cartão.</p><div class="form-grid"><label>Valor<input id="simBuy" type="number" value="1000"></label><label>Parcelas<input id="simInstallments" type="number" value="1"></label><label>Entrada<input id="simDown" type="number" value="0"></label></div><button class="primary" data-action="simulate-buy">Simular compra</button><p id="simBuyResult" class="muted"></p></div><div class="card span-6"><h3>Recebi dinheiro extra</h3><label>Valor<input id="simExtra" type="number" value="1000"></label><p class="muted">O Personal distribuirá por prioridades.</p><button class="primary" data-action="simulate-extra">Simular</button><p id="simExtraResult" class="muted"></p></div></div>`}
function importer(){
 const hist=[...(state.importHistory||[])].sort((a,b)=>(b.at||'').localeCompare(a.at||''));
 const period=pfPeriod(),m=pfCombinedExpenses(period,pfHomeBank(period)),tx=m.rows,cats=m.sections.map(([k,n])=>[k,n/100]);
 const last=hist[0];
 return `<div class="grid">
 <div class="card span-8"><h3>Importar documento bancário</h3><p class="muted">Aceita fatura Ourocard, contracheque PAPEM, extrato de conta em OFX ou PDF compatível do BB, CSV e imagens de comprovantes. Leitura no navegador; internet necessária para carregar as bibliotecas. Confira os lançamentos antes de gravar.</p><label class="file-drop"><strong>Escolher arquivo</strong><span>PDF, JPEG, PNG, CSV ou OFX</span><input id="bankImportFile" type="file" accept="application/pdf,.pdf,text/csv,.csv,application/x-ofx,.ofx,image/jpeg,image/png,.jpg,.jpeg,.png" hidden></label><div id="importStatus" class="muted" style="margin-top:12px"></div></div>
 ${card('Gastos identificados',`<div class="kpi">${pfCombinedAmount(m)}</div>${pfPeriodSelect(m)}<p class="muted">Créditos e estornos registrados: ${pfVal(m.credits,m.credits>0)}.</p>`,4)}
 ${pfAccountCard()}
 <div class="card span-12"><div class="row between"><div><h3>Resumo por categoria — ${pfDisplayMonth(m.month)}</h3><p class="muted">Pagamentos da fatura não entram como nova despesa.</p></div>${last?`<button class="ghost danger" data-action="undo-last-import">Desfazer última importação</button>`:''}</div>${cats.length?`<div class="cat-summary">${cats.map(([c,v])=>`<div class="cat-chip"><span>${pfBpEscape(c)}</span><strong>${money(v)}</strong></div>`).join('')}</div>`:'<p class="muted">Sem gastos identificados neste mês.</p>'}${pfCombinedDetails(m)}</div>
 <div class="card span-12"><div class="row between"><div><h3>Últimas importações</h3><p class="muted">Use “Ver fatura” para analisar exatamente o que veio de um arquivo.</p></div></div>${hist.length?`<table><tr><th>Data</th><th>Arquivo</th><th>Tipo</th><th>Lançamentos</th><th>Ignorados</th><th></th></tr>${hist.slice(0,12).map(x=>`<tr><td>${pfDisplayDate((x.at||'').slice(0,10))}</td><td>${pfBpEscape(x.file||'')}</td><td>${pfBpEscape(x.format||'')}</td><td>${x.imported||0}</td><td>${x.duplicates||0}</td><td><button class="ghost" data-view-file="${encodeURIComponent(x.file||'')}">Ver fatura</button></td></tr>`).join('')}</table>`:'<p class="muted">Nenhum documento importado ainda.</p>'}</div>
 <div class="card span-12"><div class="row between"><div><h3>Movimentações registradas</h3><p class="muted">Clique em Editar para corrigir categoria. O Personal aprende a correção para próximas importações.</p></div><div class="row"><select id="txCatFilter"><option value="">Todas as categorias</option>${TX_CATEGORIES.map(c=>`<option>${c}</option>`).join('')}</select><select id="txKindFilter"><option value="">Todos os tipos</option>${['purchase','installment','fee','payment','credit'].map(k=>`<option value="${k}">${txKindLabel(k)}</option>`).join('')}</select></div></div><div class="pf-table-wrap" id="txTableWrap">${renderTxTable(tx)}</div></div>
 <div class="card span-12"><h3>Regras aprendidas</h3><p class="muted">${(state.categoryRules||[]).length} estabelecimento(s) aprendido(s). As regras são salvas apenas neste navegador e vão no backup JSON.</p>${(state.categoryRules||[]).length?`<table><tr><th>Estabelecimento</th><th>Categoria</th><th>Exemplo</th><th></th></tr>${state.categoryRules.slice(-20).reverse().map(r=>`<tr><td>${r.key}</td><td>${r.category}</td><td class="muted">${r.example||''}</td><td><button class="ghost" data-delete-rule="${r.id}">Excluir regra</button></td></tr>`).join('')}</table>`:''}</div>
 </div>`
}
function renderTxTable(arr){return arr.length?`<table><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Tipo</th><th>Valor</th><th></th></tr>${arr.slice(0,260).map(x=>`<tr><td>${pfDisplayDate(x.date)}</td><td><strong>${pfBpEscape(x.description||'')}</strong><div class="mini muted">${pfBpEscape(x.source||'')}</div></td><td>${pfBpEscape(x.category||'Outros')}</td><td>${x.quickCancelledAt?'Cancelado':txKindLabel(x.kind)}</td><td>${money(x.value)}</td><td><button class="ghost" data-edit-tx="${x.id}">Editar</button></td></tr>`).join('')}</table>`:'<p class="muted">Nenhuma movimentação encontrada.</p>'}
function editTransaction(id){const tx=state.transactions.find(x=>String(x.id)===String(id));if(!tx)return;form('Editar movimentação',[{id:'description',label:'Descrição',value:tx.description||'',full:true},{id:'category',label:'Categoria',type:'select',value:tx.category||'Outros',options:TX_CATEGORIES},{id:'count',label:'Contar como despesa?',type:'select',value:String(tx.countAsExpense!==false),options:[{value:'true',label:'Sim'},{value:'false',label:'Não'}]}],d=>{tx.description=d.description;tx.category=d.category;tx.countAsExpense=d.count==='true';learnCategory(tx.description,tx.category)})}
function showImportedFile(file){const arr=importByFile(file).sort((a,b)=>(b.date||'').localeCompare(a.date||''));const spend=arr.filter(x=>x.countAsExpense!==false&&!x.quickCancelledAt&&!['payment','credit','summary','transfer'].includes(x.kind)).reduce((a,x)=>a+Number(x.value||0),0);const cats={};arr.filter(x=>x.countAsExpense!==false&&!x.quickCancelledAt&&!['payment','credit','summary','transfer'].includes(x.kind)).forEach(x=>cats[x.category||'Outros']=(cats[x.category||'Outros']||0)+Number(x.value||0));openModal(`<div class="row between"><div><h3>${pfBpEscape(file)}</h3><p class="muted">Visão da fatura/arquivo importado, independente do mês civil.</p></div><button class="ghost" data-action="close">Fechar</button></div><div class="grid"><div class="card span-4"><div class="muted mini">Lançamentos</div><div class="kpi">${arr.length}</div></div><div class="card span-4"><div class="muted mini">Gastos da fatura</div><div class="kpi">${money(spend)}</div></div><div class="card span-4"><div class="muted mini">Categorias</div><div class="kpi">${Object.keys(cats).length}</div></div></div><div class="cat-summary">${Object.entries(cats).sort((a,b)=>b[1]-a[1]).map(([c,v])=>`<div class="cat-chip"><span>${pfBpEscape(c)}</span><strong>${money(v)}</strong></div>`).join('')}</div><div class="import-preview">${renderTxTable(arr)}</div>`);bindModalTxEdits()}
function bindModalTxEdits(){document.querySelectorAll('#modal [data-edit-tx]').forEach(b=>b.onclick=()=>{closeModal();editTransaction(b.dataset.editTx)})}

function pfDisplayDate(value){return String(value??'').replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1')}
function pfDisplayMonth(value){return String(value??'').replace(/^(\d{4})-(\d{2})$/,'$2/$1')}
function isoFromDMY(value,fallbackYear=new Date().getFullYear()){
 const raw=String(value??'').trim();
 let y,m,d;
 let match=raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
 if(match){[,y,m,d]=match;}
 else{
  match=raw.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?$/);
  if(!match)return '';
  [,d,m,y]=match;y=y||String(fallbackYear);
  if(y.length===2)y='20'+y;
 }
 y=Number(y);m=Number(m);d=Number(d);
 if(!Number.isInteger(y)||y<1900||y>2199||m<1||m>12||d<1||d>31)return '';
 const check=new Date(Date.UTC(y,m-1,d));
 if(check.getUTCFullYear()!==y||check.getUTCMonth()!==m-1||check.getUTCDate()!==d)return '';
 return String(y).padStart(4,'0')+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
}
function parseMoneyBR(value){
 let raw=String(value??'').trim().replace(/R\$/gi,'').replace(/\s/g,'').replace(/\u2212/g,'-');
 if(/^\(.*\)$/.test(raw))raw='-'+raw.slice(1,-1);
 if(/^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/.test(raw))raw=raw.replace(/\./g,'').replace(',','.');
 else if(/^[+-]?\d{1,3}(?:\.\d{3})+$/.test(raw))raw=raw.replace(/\./g,'');
 else if(!/^[+-]?\d+(?:\.\d{1,2})?$/.test(raw))return NaN;
 const number=Number(raw);return Number.isFinite(number)?number:NaN;
}
function normalizeDesc(s){return String(s||'').replace(/\s+/g,' ').trim()}
function categoryFor(desc,current=''){const d=pfBpText(desc);const learned=learnedCategory(desc);if(learned)return learned;const aliases={'Restaurantes':'Alimentação','Serviços':'Assinaturas/Serviços','Supermercados':'Supermercado','Vestuário':'Compras'};const hint=Object.prototype.hasOwnProperty.call(aliases,current)?aliases[current]:current;if(TX_CATEGORIES.includes(hint)&&hint!=='Outros')return hint; if(/RESTAUR|FOOD|PASTEL|BAR |LANCH|TRAILER/.test(d))return'Alimentação';if(/SUPERMER|SUPERMAR|ATACAD|MERCEARIA|ASSAI/.test(d))return'Supermercado';if(/DROG|FARM|TOTALPASS|ACADEM/.test(d))return'Saúde';if(/POSTO |ESTACION|PARKING|99\*/.test(d))return'Transporte';if(/ALUGUEL|CONDOMINIO|IPTU|ENERGIA ELETRICA/.test(d))return'Moradia';if(/ESCOLA|COLEGIO|FACULDADE|UNIVERSIDADE|CURSO/.test(d))return'Educação';if(/SHOPEE|SHEIN|OUTLET|VEST|MODA/.test(d))return'Compras';if(/ADOBE|GOOGLE ONE|CHATGPT|VIVO|CLUBE LIVELO/.test(d))return'Assinaturas/Serviços';if(/CINEMA|CLASH ROYALE|ZE DELIVERY/.test(d))return'Lazer';return'Outros'}
const TX_CATEGORIES=['Alimentação','Supermercado','Saúde','Transporte','Moradia','Educação','Compras','Assinaturas/Serviços','Lazer','Barraca/Negócio','Outros'];
function merchantKey(desc=''){return normalizeDesc(desc).toUpperCase().replace(/\b(PARC\s*\d{1,2}\/\d{1,2}|BR|RIO DE JANEIR[OA]?|SAO PAULO|OSASCO|FRANCA|CURITIBA|MARICA)\b/g,' ').replace(/\d+/g,' ').replace(/[^A-ZÀ-Ü* ]/g,' ').replace(/\s+/g,' ').trim().slice(0,42)}
function learnedCategory(desc){
 const key=merchantKey(desc);if(!key)return '';
 const rules=(state.categoryRules||[]).filter(r=>r&&r.key===key&&TX_CATEGORIES.includes(r.category));
 const matches=[...new Set(rules.map(r=>r.category))];return matches.length===1?matches[0]:'';
}
function learnCategory(desc,category){const key=merchantKey(desc);if(!key||!category)return;const ex=(state.categoryRules||[]).find(r=>r.key===key);if(ex){ex.category=category;ex.updatedAt=new Date().toISOString()}else state.categoryRules.push({id:uid(),key,category,example:desc,updatedAt:new Date().toISOString()})}
function txKindLabel(k){return ({purchase:'Compra',installment:'Parcela',fee:'Encargo/tarifa',payment:'Pagamento',credit:'Crédito/estorno',summary:'Resumo'})[k]||k||''}
function categoryTotals(month=monthKey()){const m={};(state.transactions||[]).filter(x=>x.month===month&&x.countAsExpense!==false).forEach(x=>m[x.category||'Outros']=(m[x.category||'Outros']||0)+Number(x.value||0));return Object.entries(m).sort((a,b)=>b[1]-a[1])}
function importByFile(file){return (state.transactions||[]).filter(x=>x.file===file)}
function classifyTx(desc,val){const d=(desc||'').toUpperCase();if(/PGTO|PAGAMENTO|PAG\. |CASH AG|QR CODE PIX/.test(d))return{kind:'payment',countAsExpense:false};if(/AJUSTE A CREDITO|CR[ÉE]DITO|ESTORNO|DEVOLU/.test(d))return{kind:'credit',countAsExpense:false};if(/SALDO FATURA ANTERIOR|SUBTOTAL|TOTAL DA FATURA/.test(d))return{kind:'summary',countAsExpense:false};if(/IOF|ENCARGOS|ANUIDADE|JUROS|TARIFA/.test(d))return{kind:'fee',countAsExpense:true};if(/PARC\s*\d{1,2}\/\d{1,2}/.test(d))return{kind:'installment',countAsExpense:true};return{kind:'purchase',countAsExpense:val!==0}}
function txSig(x){return [x.source||'',x.date||'',normalizeDesc(x.description).toUpperCase(),Number(x.value||0).toFixed(2),x.kind||''].join('|')}
function parseDelimited(text,sep){const rows=text.split(/\r?\n/).filter(Boolean).map(l=>l.split(sep).map(x=>x.replace(/^"|"$/g,'').trim()));if(!rows.length)return[];const head=rows[0].map(x=>x.toLowerCase());const di=head.findIndex(x=>/data|date/.test(x)),de=head.findIndex(x=>/descr|hist|memo|lan[cç]amento/.test(x)),vi=head.findIndex(x=>/valor|amount/.test(x));if(di<0||vi<0)return[];return rows.slice(1).map(r=>{const date=isoFromDMY(r[di]);const desc=r[de>=0?de:1]||'Lançamento';const value=parseMoneyBR(r[vi]);const c=classifyTx(desc,value);return{date,month:(date||'').slice(0,7),description:desc,value:Math.abs(value),category:categoryFor(desc),source:'CSV',...c}}).filter(x=>x.date&&x.value)}
function parseOFX(text){const out=[];const blocks=text.match(/<STMTTRN>[\s\S]*?(?=<STMTTRN>|<\/BANKTRANLIST>|$)/gi)||[];for(const b of blocks){const g=t=>((b.match(new RegExp(`<${t}>([^<\\r\\n]+)`,'i'))||[])[1]||'').trim();const raw=g('DTPOSTED'),date=raw?`${raw.slice(0,4)}-${raw.slice(4,6)}-${raw.slice(6,8)}`:'';const value=Number(g('TRNAMT').replace(',','.'))||0,desc=normalizeDesc(`${g('NAME')} ${g('MEMO')}`)||'Lançamento';const c=classifyTx(desc,value);out.push({date,month:date.slice(0,7),description:desc,value:Math.abs(value),category:categoryFor(desc),source:'OFX',...c})}return out.filter(x=>x.date&&x.value)}
async function extractPdfLines(file){
 if(file.size>20*1024*1024)throw Error('PDF maior que 20 MB.');
 const buffer=await file.arrayBuffer();
 if(!/^%PDF-\d\.\d/.test(new TextDecoder().decode(buffer.slice(0,16))))throw Error('Arquivo não possui assinatura PDF.');
 const parsed=await new Promise((resolve,reject)=>{
  const frame=document.createElement('iframe'),id=crypto.randomUUID();
  frame.setAttribute('sandbox','allow-scripts');frame.referrerPolicy='no-referrer';frame.hidden=true;
  let sent=false,finished=false,timer;
  function finish(err,lines){if(finished)return;finished=true;clearTimeout(timer);window.removeEventListener('message',onMessage);frame.remove();if(err)reject(err);else resolve(lines)}
  function onMessage(e){
   if(e.source!==frame.contentWindow||e.origin!=='null')return;
   if(e.data?.type==='pf-pdf-ready'&&!sent){sent=true;try{frame.contentWindow.postMessage({type:'pf-pdf-extract',id,buffer},'*',[buffer])}catch(err){finish(err)}return}
   if(e.data?.type!=='pf-pdf-result'||e.data.id!==id||!sent)return;
   if(e.data.error){finish(Error(String(e.data.error).slice(0,500)));return}
   const lines=e.data.lines;
   if(!Array.isArray(lines)||lines.length>50000||lines.some(x=>typeof x!=='string')||lines.reduce((n,x)=>n+x.length,0)>2000000){finish(Error('Resposta inválida do leitor.'));return}
   const scans=e.data.scans??[];
   if(!Array.isArray(scans)||scans.length>3||scans.some((x,i)=>!x||!Number.isInteger(x.at)||x.at<0||x.at>lines.length||!Number.isInteger(x.page)||x.page<1||(i>0&&(x.page<=scans[i-1].page||x.at<scans[i-1].at))||!(x.buffer instanceof ArrayBuffer)||x.buffer.byteLength>10*1024*1024||imageType(new Uint8Array(x.buffer.slice(0,16)))!=='image/png')||scans.reduce((n,x)=>n+x.buffer.byteLength,0)>20*1024*1024){finish(Error('Páginas digitalizadas inválidas.'));return}
   if(!scans.length&&!lines.some(x=>x.trim())){finish(Error('PDF sem texto ou imagem legível.'));return}
   finish(null,{lines,scans});
  }
  window.addEventListener('message',onMessage);
  timer=setTimeout(()=>finish(Error('Leitor PDF indisponível. Tente CSV/OFX ou outra imagem.')),90000);
  frame.src='/real/pdf-reader.html';document.body.append(frame);
 });
 const result=[];let cursor=0;
 for(const scan of parsed.scans){
  result.push(...parsed.lines.slice(cursor,scan.at));cursor=scan.at;
  const recognized=await extractImage(new File([scan.buffer],'pagina-'+scan.page+'.png',{type:'image/png'}));
  result.push(...recognized);
 }
 result.push(...parsed.lines.slice(cursor));
 if(!result.some(x=>x.trim())||result.length>50000||result.reduce((n,x)=>n+x.length,0)>2000000)throw Error('Texto final inválido ou muito extenso.');
 return result;
}
function imageType(bytes){
 if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
 if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return 'image/png';
 return '';
}
async function extractImage(file){
 if(file.size>10*1024*1024)throw Error('Imagem maior que 10 MB.');
 const buffer=await file.arrayBuffer(),mime=imageType(new Uint8Array(buffer.slice(0,16)));
 if(!mime)throw Error('Use foto JPEG ou PNG.');
 return new Promise((resolve,reject)=>{
  const frame=document.createElement('iframe'),id=crypto.randomUUID();
  frame.setAttribute('sandbox','allow-scripts');frame.referrerPolicy='no-referrer';frame.hidden=true;
  let sent=false,finished=false,timer;
  function finish(err,lines){if(finished)return;finished=true;clearTimeout(timer);window.removeEventListener('message',onMessage);frame.remove();if(err)reject(err);else resolve(lines)}
  function onMessage(e){
   if(e.source!==frame.contentWindow||e.origin!=='null')return;
   if(e.data?.type==='pf-ocr-ready'&&!sent){sent=true;try{frame.contentWindow.postMessage({type:'pf-ocr-extract',id,buffer,mime},'*',[buffer])}catch(err){finish(err)}return}
   if(e.data?.type!=='pf-ocr-result'||e.data.id!==id||!sent)return;
   if(e.data.error){finish(Error(String(e.data.error).slice(0,500)));return}
   const lines=e.data.lines;
   if(!Array.isArray(lines)||lines.length>5000||lines.some(x=>typeof x!=='string')||lines.reduce((n,x)=>n+x.length,0)>200000||!lines.some(x=>x.trim())){finish(Error('OCR sem texto válido.'));return}
   finish(null,lines);
  }
  window.addEventListener('message',onMessage);
  timer=setTimeout(()=>finish(Error('OCR indisponível ou documento muito difícil de ler. Tente uma foto mais nítida.')),120000);
  frame.src='/real/ocr-reader.html';document.body.append(frame);
 });
}
// Read only the detailed table in the current Ourocard layout, not the cover or
// the "how to pay" / financing examples. Balance reconciliation is in cents.
function pfOurocardDetailed(lines){
 const clean=lines.map(normalizeDesc),plain=clean.map(pfBpText);
 const start=plain.findIndex(x=>x==='LANCAMENTOS NESTA FATURA');
 if(start<0){
  if(plain.slice(0,140).some(x=>/\bFATURA FECHADA EM\b/.test(x)))throw Error('Não encontrei a tabela de lançamentos da fatura Ourocard. Nada foi gravado.');
  return null;
 }
 const end=plain.findIndex((x,i)=>i>start&&/^TOTAL DA FATURA\b/.test(x));
 const close=plain.slice(0,start).map(x=>x.match(/\bFATURA FECHADA EM\s+(\d{2}\/\d{2}\/\d{4})\b/)).find(Boolean);
 const closing=close&&isoFromDMY(close[1]);
 const cents=v=>Math.round(parseMoneyBR(v)*100);
 const tail=/\bR\s*\$\s*([+-]?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})$/i;
 const first=(s)=>{const m=s.match(tail);return m?cents(m[1]):NaN};
 const total=end<0?NaN:first(clean[end]);
 const fail=()=>{throw Error('Os lançamentos não conferem com o total da fatura Ourocard. Nada foi gravado. Tente o CSV/OFX do cartão ou confira o PDF original.')};
 if(!closing||!Number.isSafeInteger(total))return fail();
 const headers=new Map([
  ['RESTAURANTES','Alimentação'],['SUPERMERCADOS','Supermercado'],['SAUDE','Saúde'],
  ['SERVICOS','Assinaturas/Serviços'],['VESTUARIO','Compras'],['TRANSPORTE','Transporte'],['LAZER','Lazer'],
  ['VIAGENS',''],['BANCOS',''],['OUTROS LANCAMENTOS',''],['PAGAMENTOS/CREDITOS',''],['COMPRAS PARCELADAS','']
 ]);
 let prior=null,cat='',positive=0,payments=0,credits=0,installments=0,fees=0,table=false;
 const transactions=[];
 for(let i=start+1;i<end;i++){
  const line=clean[i],name=plain[i];
  if(/^DATA DESCRI(?:CAO)? PAIS VALOR$/.test(name)){table=true;cat='';continue}
  if(!table)continue;
  if(headers.has(name)){cat=headers.get(name);continue}
  if(/^SUBTOTAL\b/.test(name)){cat='';continue}
  if(/^SALDO FATURA ANTERIOR\b/.test(name)){
   if(prior!==null)return fail();
   prior=first(line);if(!Number.isSafeInteger(prior))return fail();continue;
  }
  const row=line.match(/^(\d{2}\/\d{2}(?:\/\d{4})?)\s+(.+)$/);
  if(!row)continue;
  const amount=row[2].match(tail);
  if(!amount)return fail();
  let date=isoFromDMY(row[1],Number(closing.slice(0,4)));
  if(date>closing&&row[1].length===5)date=isoFromDMY(row[1],Number(closing.slice(0,4))-1);
  if(!date||date>closing)return fail();
  const description=normalizeDesc(row[2].slice(0,amount.index).replace(/\s+[A-Z]{2}\s*$/,''));
  const value=cents(amount[1]),d=pfBpText(description);
  if(!description||!Number.isSafeInteger(value))return fail();
  if(value===0)continue;
  const pay=value<0&&/^(?:PGTO\b|PAGAMENTO\b|PAGTO\b)/.test(d);
  const part=d.match(/\bPARC[.\s]*(\d{1,2})\/(\d{1,2})(?!\d)/);
  const parcel=part&&Number(part[1])>=1&&Number(part[1])<=Number(part[2])&&Number(part[2])>1;
  const fee=/\b(?:IOF|I\.O\.F\.?|ENCARGOS?|ANUIDADE|JUROS|TARIFA|ROTATIVO|MULTA)\b/.test(d);
  const kind=value<0?(pay?'payment':'credit'):parcel?'installment':fee?'fee':'purchase';
  if(value<0){if(pay)payments-=value;else credits-=value;}
  else {positive+=value;if(kind==='installment')installments+=value;if(kind==='fee')fees+=value;}
  transactions.push({date,month:date.slice(0,7),statementMonth:closing.slice(0,7),description,value:Math.abs(value)/100,
   category:categoryFor(description,cat),source:'Banco do Brasil / Ourocard',kind,countAsExpense:value>0,
   ...(parcel?{installmentNumber:Number(part[1]),installmentTotal:Number(part[2])}:{})});
 }
 if(prior===null){
  const prev=clean.slice(0,start).map(l=>l.match(/\bSaldo fatura anterior\s+R\s*\$\s*([+-]?[\d.]+,\d{2})(?=\s|$)/i)).find(Boolean);
  if(prev)prior=cents(prev[1]);
 }
 if(!transactions.length||!Number.isSafeInteger(prior)||prior+positive-payments-credits!==total)return fail();
 return {transactions,meta:{bank:'Banco do Brasil',statementTotal:total/100,statementCheck:{
  closing,prior,positive,payments,credits,installments,fees,total
 }}};
}
function parseBBPdf(lines){const detailed=pfOurocardDetailed(lines);if(detailed)return detailed;const text=lines.join('\n'),year=((text.match(/\b20\d{2}\b/)||[])[0]||new Date().getFullYear());const out=[];let cat='';const cats=['Lazer','Restaurantes','Saúde','Serviços','Supermercados','Vestuário','Outros lançamentos','Compras parceladas'];for(const raw of lines){const line=normalizeDesc(raw);if(cats.some(c=>line.toLowerCase()===c.toLowerCase())){cat=line;continue}let m=line.match(/^(\d{2}\/\d{2}(?:\/(?:\d{4}|\d{2}))?)\s+(.+?)\s+(?:BR\s+)?R?\$?\s*(-?[\d.]+,\d{2})$/i);if(!m)m=line.match(/^(\d{2}\/\d{2})\s+(.+?)\s+(-?[\d.]+,\d{2})$/);if(!m)continue;const date=isoFromDMY(m[1],year),desc=normalizeDesc(m[2]),rawVal=parseMoneyBR(m[3]);if(!date||!Number.isFinite(rawVal))continue;let c=classifyTx(desc,rawVal);if(rawVal<0&&c.kind==='purchase')c={kind:'credit',countAsExpense:false};if(c.kind==='summary')continue;out.push({date,month:date.slice(0,7),description:desc,value:Math.abs(rawVal),category:categoryFor(desc,cat==='Compras parceladas'?'':cat),source:'Banco do Brasil / Ourocard',...c})}const totalM=text.match(/(?:Total da Fatura|Total)\s*(?:-?\s*R\$)?\s*([\d.]+,\d{2})/i);return{transactions:out,meta:{bank:'Banco do Brasil',statementTotal:totalM?(parseMoneyBR(totalM[1])||0):0}}}

function pfBpText(v){return String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ').trim()}
function pfBpEscape(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function pfBpCategory(label){
 const x=pfBpText(label);
 if(/^(SOLDO|AD MILITAR|AD COMP DISP|AD HABILIT)$/.test(x))return 'Remuneração habitual';
 if(/NATAL|13 SAL|ADIAN 13|RENDA 13/.test(x))return 'Décimo terceiro';
 if(/EMP|CONSIGN/.test(x))return 'Consignado';
 if(/FUSMA/.test(x))return 'Saúde';
 if(/PENSAO MILIT|IMP RENDA/.test(x))return 'Desconto obrigatório';
 if(/PENSAO ALIME/.test(x))return 'Pensão alimentícia';
 if(/AUX TRAN|ASS PRE-ESC/.test(x))return 'Auxílio / ajuste';
 return 'Outras rubricas — conferir';
}
function pfIsBP(lines){const t=pfBpText(lines.join(' '));return t.includes('BILHETE DE PAGAMENTO')&&(t.includes('MARINHA DO BRASIL')||t.includes('PAPEM'))}
function pfParseBP(lines){
 const flat=pfBpText(lines.join(' ')),months=['JANEIRO','FEVEREIRO','MARCO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
 const m=flat.match(/MES DE PAGAMENTO\s*[-:]\s*([A-Z]+)\s*\/\s*(20\d{2})/);
 if(!m||!months.includes(m[1]))throw Error('Competência do Bilhete de Pagamento não reconhecida.');
 const month=m[2]+'-'+String(months.indexOf(m[1])+1).padStart(2,'0');
 let table=false,ended=false;const rows=[];
 for(const raw of lines){
  const line=pfBpText(raw).replace(/[–—−]/g,'-');
  if(/DESCRICAO.*PAGAMENTOS.*DESCONTOS/.test(line)){table=true;continue}
  if(!table)continue;
  if(/TOTAIS EM R\$|TOTAL PAGAMENTO/.test(line)){ended=true;break}
  const r=line.match(/^(.+?)\s+(-|[\d.]+,\d{2})\s+(-|[\d.]+,\d{2})(?:\s+(.*))?$/);
  if(!r)continue;
  const label=r[1].trim(),pay=r[2]==='-'?0:Math.round(parseMoneyBR(r[2])*100),ded=r[3]==='-'?0:Math.round(parseMoneyBR(r[3])*100);
  if(!Number.isSafeInteger(pay)||!Number.isSafeInteger(ded)||pay<0||ded<0||(!pay&&!ded)||label.length>70)throw Error('Rubrica não reconhecida. Confira o PDF.');
  const params=(r[4]||'').trim().split(/\s+/).filter(Boolean);
  const end=params.find(x=>/^(0[1-9]|1[0-2])\/20\d{2}$/.test(x))||'';
  rows.push({label,pay,ded,category:pfBpCategory(label),end,params:params.filter(x=>/^(?:[A-Z]{1,4}|\d{1,3}|-)$/.test(x)).slice(0,4)});
 }
 if(!ended||!rows.length||rows.length>200)throw Error('Tabela do BP não reconhecida integralmente.');
 const total=flat.match(/TOTAL PAGAMENTO\s+TOTAL DESCONTO\s+TOTAL LIQUIDO\s+R\$\s*([\d.]+,\d{2})\s+R\$\s*([\d.]+,\d{2})\s+R\$\s*([\d.]+,\d{2})/);
 if(!total)throw Error('Totais oficiais do BP não encontrados. Nenhum lançamento foi salvo.');
 const [gross,deductions,net]=total.slice(1).map(x=>Math.round(parseMoneyBR(x)*100));
 if(![gross,deductions,net].every(Number.isSafeInteger)||rows.reduce((n,r)=>n+r.pay,0)!==gross||rows.reduce((n,r)=>n+r.ded,0)!==deductions||gross-deductions!==net)throw Error('Rubricas não conferem com os totais oficiais. Importação bloqueada.');
 return {month,gross,deductions,net,rows,status:flat.includes('ESTADO: EM PAGAMENTO')?'EM PAGAMENTO':'Conferir situação'};
}
function pfBpHistory(){const arr=Array.isArray(state.payrollRecords)?state.payrollRecords:[];return '<div class="card span-12"><h3>Bilhetes de Pagamento — Marinha</h3><p class="muted">Histórico de rubricas e consignados. Descontos já abatidos do líquido não são lançados automaticamente como despesas ou dívidas.</p><button class="ghost" data-action="bp-import">Importar contracheque</button>'+ (arr.length?'<table><tr><th>Competência</th><th>Bruto</th><th>Descontos</th><th>Líquido</th><th></th></tr>'+arr.slice().sort((a,b)=>b.month.localeCompare(a.month)).map((b,i)=>'<tr><td>'+pfBpEscape(pfDisplayMonth(b.month))+'</td><td>'+money(b.gross/100)+'</td><td>'+money(b.deductions/100)+'</td><td>'+money(b.net/100)+'</td><td><button class="ghost" data-action="bp-show:'+pfBpEscape(b.month)+'">Ver rubricas</button></td></tr>').join('')+'</table>':'<p class="muted">Nenhum BP importado.</p>')+'</div>'}
function pfBpDetails(b){return '<h3>Bilhete de Pagamento — '+pfBpEscape(pfDisplayMonth(b.month))+'</h3><p>Bruto: <strong>'+money(b.gross/100)+'</strong> | Descontos: <strong>'+money(b.deductions/100)+'</strong> | Líquido: <strong>'+money(b.net/100)+'</strong></p><p class="muted">Situação no documento: '+pfBpEscape(b.status)+' — não comprova crédito em conta. Totais reconciliados.</p><div class="import-preview"><table><tr><th>Rubrica</th><th>Categoria</th><th>Pagamento</th><th>Desconto</th><th>P1 / P2 / N / D</th><th>Término</th></tr>'+b.rows.map(r=>'<tr><td>'+pfBpEscape(r.label)+'</td><td>'+pfBpEscape(r.category)+'</td><td>'+money(r.pay/100)+'</td><td>'+money(r.ded/100)+'</td><td>'+pfBpEscape((r.params||[]).join(' / '))+'</td><td>'+pfBpEscape(r.end||'—')+'</td></tr>').join('')+'</table></div>'}
function pfBpSuggestedDate(month){
 if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))throw Error('Competência inválida.');
 const [y,m]=month.split('-').map(Number);
 return String(y+(m===12?1:0))+'-'+String(m===12?1:m+1).padStart(2,'0')+'-02';
}
function pfBpDefaultSource(data,b,date){
 const active=data.incomeSources.filter(x=>x.active!==false);
 const exact=active.filter(x=>pfBpText(x.name)==='MARINHA');
 const candidates=exact.length?exact:active.filter(x=>/\bMARINHA\b/.test(pfBpText(x.name))||pfBpText(x.origin)==='MARINHA');
 if(candidates.length!==1)return 'history';
 const id=String(candidates[0].id);
 if(data.incomeEntries.some(x=>x.month===date.slice(0,7)&&(String(x.sourceId)===id||Math.round(Number(x.value)*100)===b.net)))return 'history';
 return id;
}
function pfBpLocalToday(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function pfBpApply(previous,b,choice,date){
 const next=clone(previous),history=next.payrollRecords||(next.payrollRecords=[]);
 if(history.some(x=>x.month===b.month))throw Error('Já existe BP dessa competência. Nenhum registro foi duplicado.');
 if(choice!=='history'){
  if(!isoFromDMY(date)||date>pfBpLocalToday())throw Error('Informe uma data efetiva de crédito válida, não futura. Se ainda não recebeu, selecione Apenas histórico.');
  const src=next.incomeSources.find(x=>String(x.id)===choice&&x.active!==false);
  if(!src)throw Error('Selecione uma fonte de renda existente.');
  const month=date.slice(0,7);
  if(next.incomeEntries.some(x=>x.month===month&&(String(x.sourceId)===choice||Math.round(Number(x.value)*100)===b.net)))throw Error('Já existe uma entrada para essa fonte ou valor no mês do recebimento. Importe somente o histórico para evitar duplicidade.');
  next.incomeEntries.push({id:crypto.randomUUID(),sourceId:src.id,sourceName:src.name,type:src.type,value:b.net/100,date,month,note:'BP Marinha — competência '+b.month,payrollMonth:b.month});
 }
 history.push(clone(b));
 return next;
}
function pfReviewBP(b){
 if((state.payrollRecords||[]).some(x=>x.month===b.month)){alert('Já existe BP dessa competência. Veja o histórico em Rendas.');return}
 const before=JSON.stringify(state),suggested=pfBpSuggestedDate(b.month),defaultSource=pfBpDefaultSource(state,b,suggested);
 openModal('<div class="row between"><h3>Revisar contracheque</h3><button class="ghost" id="bpClose">Fechar</button></div>'+pfBpDetails(b)+'<p class="muted">Décimo terceiro e demais ajustes não alteram a renda mensal planejada. Os consignados ficam identificados por rubrica e término; não criamos dívidas automaticamente para evitar dupla contagem.</p><div class="form-grid"><label class="full">Destino do líquido<select id="bpSource"><option value="history">Apenas histórico — não registrar recebimento</option>'+state.incomeSources.filter(x=>x.active!==false).map(x=>'<option value="'+pfBpEscape(x.id)+'">Registrar recebimento em '+pfBpEscape(x.name)+'</option>').join('')+'</select></label><label>Data efetiva do crédito (sugerida: dia 2 do mês seguinte)<input type="date" id="bpDate"></label><p class="muted">Confira a data sugerida. Se o dinheiro ainda não entrou na conta ou já foi registrado, escolha Apenas histórico.</p></div><button class="primary" id="bpConfirm">Confirmar importação do BP</button>');
 $('#bpClose').onclick=closeModal;
 $('#bpDate').value=suggested;
 $('#bpSource').value=suggested>pfBpLocalToday()?'history':defaultSource;
 $('#bpConfirm').onclick=()=>{try{if(JSON.stringify(state)!==before)throw Error('Dados alterados durante a revisão. Abra novamente o BP.');const choice=$('#bpSource').value,date=$('#bpDate').value;if(choice!=='history'&&!confirm('Confirma que o valor líquido já foi creditado na conta na data informada e ainda não está registrado?'))return;const next=pfBpApply(state,b,choice,date);pfBeforeReplace(before);pfWriteLocal(next);state=next;closeModal();page='income';render();pfCloud.changed();toast('BP importado e conferido.');}catch(e){alert('Importação bloqueada: '+e.message)}};
}

function pfBankPdfKind(lines){
 const head=pfBpText(lines.slice(0,140).join(' '));
 if(/\bDATA MOVIM(?:ENTO)?[. ]+DEP[. ]+ORIGEM HISTORICO DOCUMENTO VALOR SALDO\b/.test(head)||/\b(?:EXTRATO (?:DE |DA )?CONTA(?: CORRENTE)?|EXTRATO BANCARIO|SALDO EM CONTA|SALDO DO DIA)\b/.test(head))return 'statement';
 const brand=/\b(?:BANCO DO BRASIL|OUROCARD)\b/.test(head);
 const card=/\b(?:OUROCARD|TOTAL DA FATURA|RESUMO DA FATURA|FATURA (?:DE |DO )?CARTAO|EXTRATO (?:DE |DO )?CARTAO)\b/.test(head);
 if(brand&&(card||/\bFATURA\b/.test(head)))return 'ourocard';
 if(card||/\b(?:FATURA|EXTRATO)\b/.test(pfBpText(lines.slice(0,12).join(' '))))return 'statement';
 return '';
}
async function parseBankFile(file,kind,preparedLines){kind=kind||await pfSmartKind(file);if(kind==='ofx'){
 if(file.size>10*1024*1024)throw Error('OFX maior que 10 MB.');
 const b=await file.arrayBuffer();
 let raw;try{raw=new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{raw=new TextDecoder('windows-1252').decode(b)}
 if(typeof pfAccountStatement!=='undefined'&&pfAccountStatement.accountOfx(raw))return{statement:pfAccountStatement.parseOfx(raw)};
 return{format:'OFX',transactions:parseOFX(raw),meta:{}};
 }if(kind==='csv-semicolon'||kind==='csv-comma'){const txt=await file.text(),sep=kind==='csv-semicolon'?';':',';return{format:'CSV',transactions:parseDelimited(txt,sep),meta:{}}}if(kind==='pdf'||kind==='image'){const lines=preparedLines??(kind==='image'?await extractImage(file):await extractPdfLines(file));if(pfIsBP(lines))return {format:'BP Marinha',payroll:pfParseBP(lines)};if(kind==='pdf'&&typeof pfAccountStatement!=='undefined'&&pfAccountStatement.isBBPdf(lines))return {statement:pfAccountStatement.parseBBPdf(lines)};const quality=lines.join(' ').replace(/[^A-Za-zÀ-ÿ0-9]/g,'').length/(Math.max(1,lines.join(' ').length));if(quality<.25)throw new Error('O PDF possui uma camada de texto pouco legível para importação automática. Tente exportar a mesma movimentação em CSV/OFX, ou use outro modelo de PDF do banco.');const r=kind==='pdf'&&pfBankPdfKind(lines)==='ourocard'?parseBBPdf(lines):{transactions:[]};if(!r.transactions.length)return{format:'Documento para conferência',transactions:[],documentLines:lines};return{format:'PDF Banco do Brasil/Ourocard',...r}}throw new Error('Formato não suportado.')}
// Compare matching occurrences, not just the presence of a signature.
function pfImportPlan(incoming,existing){
 const exact=new Map(),other=new Map(),quick=new Map(),legacyCard=new Set();
 const legacyKey=(x,date)=>JSON.stringify([date,normalizeDesc(x.description).replace(/\s+BR$/i,'').toUpperCase(),Number(x.value||0).toFixed(2)]);
 const key=x=>JSON.stringify([x.date||'',normalizeDesc(x.description).toUpperCase(),Number(x.value||0).toFixed(2),x.kind||'']);
 for(const x of existing){
  if(x.source==='Chat do Personal'){
   if(x.countAsExpense!==false){
    const cents=Math.round(Number(x.value)*100),same=quick.get(cents)||[];
    same.push(x);quick.set(cents,same);
   }
   continue;
  }
  if(x.source==='Banco do Brasil / Ourocard'&&!x.statementMonth&&/^\d{4}-\d{2}-\d{2}$/.test(x.date||''))legacyCard.add(legacyKey(x,x.date));
  const sig=txSig(x);exact.set(sig,(exact.get(sig)||0)+1);const k=key(x);if(!other.has(k))other.set(k,new Set());other.get(k).add(x.source||'')}
 return incoming.map((tx,index)=>{
  const sig=txSig(tx),count=exact.get(sig)||0;
  if(count){exact.set(sig,count-1);return{tx,index,status:'same',selected:false}}
  if(tx.source==='Banco do Brasil / Ourocard'&&tx.statementMonth){
   const anchored=tx.statementMonth.slice(0,4)+tx.date.slice(4);
   if(legacyCard.has(legacyKey(tx,tx.date))||legacyCard.has(legacyKey(tx,anchored)))
    return{tx,index,status:'same',selected:false};
  }
  if([...(other.get(key(tx))||[])].some(source=>source!==(tx.source||'')))return{tx,index,status:'other',selected:false};
  if(typeof pfQuickExpense!=='undefined'&&(quick.get(Math.round(Number(tx.value)*100))||[]).some(x=>pfQuickExpense.conflict(tx,x)))
   return{tx,index,status:'quick',selected:false};
  return{tx,index,status:'new',selected:true};
 });
}
function pfApplyImport(previous,plan,choices,fileName,format,batchId,at,makeId){
 const next=clone(previous),picked=new Set();
 for(const choice of choices){
  const i=choice.index,item=plan[i];
  if(!Number.isInteger(i)||!item||picked.has(i)||!TX_CATEGORIES.includes(choice.category))throw Error('Seleção inválida.');
  picked.add(i);
  const x={...item.tx,category:choice.category,id:makeId(),importedAt:at,file:fileName,importBatchId:batchId};
  next.transactions.push(x);
  if(choice.category!==item.tx.category){const key=merchantKey(x.description);if(key){const rule=next.categoryRules.find(r=>r.key===key);if(rule){rule.category=x.category;rule.updatedAt=at}else next.categoryRules.push({id:makeId(),key,category:x.category,example:x.description,updatedAt:at})}}
 }
 if(!picked.size)throw Error('Selecione pelo menos um lançamento.');
 next.importHistory.push({id:batchId,at,file:fileName,format,imported:picked.size,duplicates:plan.filter(r=>r.status!=='new'&&!picked.has(r.index)).length});
 return next;
}
function reviewImport(parsed,file){
 const before=JSON.stringify(state),plan=pfImportPlan(parsed.transactions||[],state.transactions||[]),suspects=plan.filter(r=>!r.selected).length;
 const check=parsed.meta?.statementCheck;
 const statementNote=check?'<p><strong>Fatura conferida: '+money(check.total/100)+'</strong> · Fechamento: '+pfBpEscape(pfDisplayDate(check.closing))+'</p><p class="muted">Saldo anterior '+money(check.prior/100)+' + lançamentos '+money(check.positive/100)+' − pagamentos '+money(check.payments/100)+' − créditos '+money(check.credits/100)+'. As parcelas do ciclo somam '+money(check.installments/100)+'.</p>':'';
 const status={same:'Coincide com registro existente',other:'Possível duplicidade em outra origem',quick:'Possível gasto já lançado no chat',new:'Novo'};
 openModal('<div class="row between"><h3>Revisar importação</h3><button class="ghost" id="bankReviewClose">Fechar</button></div><p><strong>'+pfBpEscape(file.name)+'</strong></p>'+statementNote+'<p class="muted">'+plan.length+' encontrados; '+suspects+' coincidências desmarcadas. Confira se são compras distintas. Nenhum registro antigo será excluído. Pagamentos de fatura não são contados como novas despesas.</p><div id="bankReviewTotals" role="status"></div><div class="import-preview"><table><tr><th>Incluir</th><th>Data</th><th>Descrição</th><th>Conferência</th><th>Categoria</th><th>Tipo</th><th>Valor</th></tr>'+plan.map(({tx:x,index:i,status:k,selected})=>'<tr><td><input class="imp-pick" data-i="'+i+'" type="checkbox" '+(selected?'checked':'')+' aria-label="Incluir lançamento '+(i+1)+'"></td><td>'+pfBpEscape(pfDisplayDate(x.date))+'</td><td>'+pfBpEscape(x.description)+'</td><td>'+status[k]+'</td><td><select class="imp-cat" data-i="'+i+'">'+TX_CATEGORIES.map(c=>'<option '+(c===x.category?'selected':'')+'>'+pfBpEscape(c)+'</option>').join('')+'</select></td><td>'+pfBpEscape(txKindLabel(x.kind))+'</td><td>'+money(x.value)+'</td></tr>').join('')+'</table></div><button class="primary" id="confirmBankImport">Confirmar selecionados</button>');
 const picks=()=>Array.from(document.querySelectorAll('.imp-pick')).filter(x=>x.checked).map(x=>Number(x.dataset.i));
 function totals(){const ids=picks(),spend=ids.reduce((n,i)=>n+(plan[i].tx.countAsExpense!==false?plan[i].tx.value:0),0);$('#bankReviewTotals').textContent=ids.length+' selecionados · Despesas: '+money(spend);$('#confirmBankImport').disabled=!ids.length}
 document.querySelectorAll('.imp-pick').forEach(x=>x.onchange=totals);totals();$('#bankReviewClose').onclick=closeModal;
 $('#confirmBankImport').onclick=()=>{
  try{
   if(JSON.stringify(state)!==before)throw Error('Dados alterados durante a revisão. Abra novamente o arquivo.');
   const ids=picks(),categories=Array.from(document.querySelectorAll('.imp-cat')),choices=ids.map(i=>({index:i,category:categories.find(x=>Number(x.dataset.i)===i)?.value}));
   if(ids.some(i=>plan[i].status!=='new')&&!confirm('Há lançamentos semelhantes já registrados. Confirma que os selecionados são movimentos distintos?'))return;
   const next=pfApplyImport(state,plan,choices,file.name,parsed.format,uid(),new Date().toISOString(),uid);
   pfBeforeReplace(before);pfWriteLocal(next);state=next;closeModal();page='importer';render();pfCloud.changed();toast(ids.length+' lançamentos importados.');
  }catch(e){alert('Importação bloqueada: '+e.message)}
 };
}
function pfReviewDocument(lines,file){
 const text=lines.join('\n');
 openModal('<div class="row between"><h3>Conferir documento</h3><button class="ghost" data-action="close">Fechar</button></div><p>'+pfBpEscape(file.name)+'</p><p class="muted">Texto reconhecido. Confira no original. Nenhum lançamento foi criado; não é possível determinar automaticamente se este documento representa despesa, receita ou transferência.</p><div class="import-preview" style="white-space:pre-wrap;overflow:auto">'+pfBpEscape(text)+'</div><p class="muted">Use os registros manuais do aplicativo após conferir o documento.</p>');
}
async function handleBankImport(file,kind){const st=$('#importStatus');try{if(st)st.textContent='Lendo e analisando o arquivo...';const parsed=await parseBankFile(file,kind);if(parsed.statement)return pfReviewAccountStatement(parsed.statement);if(parsed.payroll){if(st)st.textContent='BP reconhecido. Revise as rubricas.';return pfReviewBP(parsed.payroll)}if(parsed.documentLines){if(st)st.textContent='Documento reconhecido. Confira o texto.';return pfReviewDocument(parsed.documentLines,file)}if(parsed.transactions.length>2000)throw Error('Mais de 2.000 lançamentos. Divida o arquivo para revisar todos os registros.');if(!parsed.transactions.length)throw new Error('Nenhum lançamento foi reconhecido. Para este documento, tente CSV/OFX ou outro PDF do banco.');if(st)st.textContent='Arquivo lido. Revise antes de confirmar.';reviewImport(parsed,file)}catch(e){if(st)st.textContent='';alert(`Não foi possível importar.\n\n${e.message}`)}}

function reports(){return `<div class="grid">${card('Score',`<div class="kpi">${score()}/100</div>`,3)}${card('Taxa de sobra projetada',`<div class="kpi">${pct(cashflow()/(planningIncome()||1)*100)}</div>`,3)}${card('Reserva',`<div class="kpi">${monthsReserve().toFixed(1)} meses</div>`,3)}${card('Patrimônio',`<div class="kpi">${money(netWorth())}</div>`,3)}${card('Recebido no mês',`<div class="kpi">${money(receivedIncome())}</div><p class="muted">Entradas efetivamente registradas.</p>`,4)}${card('Renda de planejamento',`<div class="kpi">${money(planningIncome())}</div><p class="muted">Valor conservador usado nas decisões.</p>`,4)}${card('Fontes ativas',`<div class="kpi">${activeSources().length}</div><p class="muted">Fixas, variáveis, negócio e outras.</p>`,4)}${card('Gastos importados',`<div class="kpi">${money(actualSpending())}</div><p class="muted">Movimentações confirmadas neste mês.</p>`,4)}${state.businessData?.lastSync?card('Faturamento da Barraca',`<div class="kpi">${money(state.businessData.barracaRevenue)}</div><p class="muted">Receita bruta do negócio no mês.</p>`,4):''}${state.businessData?.lastSync?card('Barraca após estoque',`<div class="kpi">${money(state.businessData.adjustedProfit)}</div><p class="muted">${money(state.businessData.barracaProfit)} − ${money(state.settings.businessDiscountMode==='consumo'?state.businessData.stockConsumption:state.businessData.stockPurchases)} de estoque (${state.settings.businessDiscountMode==='consumo'?'consumo':'compras'}).</p>`,4):''}${state.businessData?.lastSync?card('Compras do estoque',`<div class="kpi">${money(state.businessData.stockPurchases)}</div><p class="muted">Saída de caixa do negócio no mês.</p>`,4):''}<div class="card span-12"><h3>Resumo executivo</h3><p>${recommendation().text}</p><p class="muted">Use Exportar dados para manter um backup JSON do seu histórico local.</p></div></div>`}
function recommendation(){if(cashflow()<0)return{title:'Sair do déficit',text:`Seu orçamento está negativo em ${money(Math.abs(cashflow()))}. Priorize reduzir despesas ajustáveis e evitar novas parcelas.`};if(state.debts.some(x=>['Rotativo','Cheque especial'].includes(x.type)))return{title:'Eliminar dívida crítica',text:'Há dívida de custo alto. Preserve uma reserva mínima e direcione a maior parte da sobra para essa dívida.'};if(monthsReserve()<(state.settings.emergencyMonths||6))return{title:'Fortalecer a reserva',text:`Sua reserva cobre ${monthsReserve().toFixed(1)} meses. A meta atual é ${state.settings.emergencyMonths||6} meses.`};if(sum(state.investments,'monthly')===0)return{title:'Começar aportes',text:'Sua base financeira permite considerar um aporte recorrente alinhado aos seus objetivos.'};return{title:'Acelerar patrimônio',text:'Sua estrutura principal está saudável. Direcione a sobra entre investimentos e metas prioritárias.'}}
function personal(){const r=recommendation(),free=Math.max(0,cashflow()),resNeed=Math.max(0,essential()*(state.settings.emergencyMonths||6)-reserve());let plan=[];if(state.debts.some(x=>['Rotativo','Cheque especial'].includes(x.type))){plan=[['Dívida crítica',free*.7],['Reserva',free*.2],['Livre',free*.1]]}else if(resNeed>0){plan=[['Reserva',free*.6],['Meta principal',free*.25],['Livre',free*.15]]}else{plan=[['Investimentos',free*.6],['Metas',free*.25],['Livre',free*.15]]}return `<div class="grid"><div class="card span-8"><span class="badge">PRIORIDADE ATUAL</span><h2>${r.title}</h2><p>${r.text}</p><h3>Distribuição sugerida da sobra projetada</h3><p class="muted">Simulação do orçamento; não equivale ao saldo disponível.</p><table>${plan.map(([n,v])=>`<tr><td>${n}</td><td><strong>${money(v)}</strong></td></tr>`).join('')}</table><h3>Como a renda é tratada</h3><p class="muted">O plano usa ${money(planningIncome())} como renda mensal conservadora. Entradas eventuais são consideradas bônus e não aumentam automaticamente seu padrão de gastos.</p></div>${card('Score atual',`<div class="kpi">${score()}</div><p>${level(score())}</p>`,4)}${card('Missão 1',`<strong>${r.title}</strong><p class="muted">Conclua esta ação antes de aumentar a complexidade do plano.</p>`,4)}${card('Missão 2',`<strong>Revisar renda variável</strong><p class="muted">Atualize Barraca e outras fontes para manter a média conservadora realista.</p>`,4)}${card('Missão 3',`<strong>Atualizar metas</strong><p class="muted">Defina valor e prazo para o objetivo principal.</p>`,4)}</div>`}
function settings(){return `<div class="grid"><div class="card span-8"><h3>Perfil</h3><div class="form-grid"><label>Nome<input id="setName" value="${state.profile.name||''}"></label><label>Dependentes<input id="setDeps" type="number" value="${state.profile.dependents||0}"></label><label>Tipo geral de renda<select id="setIncomeType"><option ${state.profile.incomeType==='Fixa'?'selected':''}>Fixa</option><option ${state.profile.incomeType==='Variável'?'selected':''}>Variável</option><option ${state.profile.incomeType==='Mista'?'selected':''}>Mista</option></select></label><label>Meta reserva (meses)<input id="setMonths" type="number" value="${state.settings.emergencyMonths||6}"></label></div><button class="primary" data-action="save-settings">Salvar</button></div><div class="card span-4"><h3>Dados</h3><p class="muted">Os dados reais ficam neste navegador e podem ser enviados manualmente ao Drive. Guarde também backups JSON fora dele; limpar o navegador pode apagar a cópia local.</p><button class="ghost" data-action="export">Exportar JSON</button> <button class="ghost" data-action="pf-import-backup">Baixar backup anterior à importação</button> <button class="ghost danger" data-action="reset">Apagar dados locais</button></div><div class="card span-12">${pfLocalCheckHTML()}<h3>Google Drive — dados reais</h3><p id="pfCloudStatus" role="status" aria-live="polite" style="padding:12px;border:1px solid #cbd5e1;border-radius:9px;background:#f8fafc;overflow-wrap:anywhere;font-weight:600"></p><p class="muted">Envio manual autorizado por você. Cada envio cria uma nova versão privada no Drive da conta vinculada. O histórico de teste não será utilizado. A sincronização é automática nos aparelhos autorizados e conectados. Se houver versões concorrentes ou alterações locais e remotas ao mesmo tempo, as cópias são preservadas e nada é substituído.</p><div class="row"><button class="ghost pf-google-status pf-google-off" id="pfGoogleSettings" data-action="pf-google-status" type="button">Conectar ao Google</button><button class="ghost" id="pfCloudSend" data-action="pf-cloud-send" disabled>Enviar dados reais ao Drive</button><button class="ghost" id="pfCloudReceive" data-action="pf-cloud-receive" disabled>Carregar versão atual</button><button class="ghost" id="pfCloudHistory" data-action="pf-cloud-history" disabled>Atualizar histórico</button><button class="ghost" id="pfCloudDisconnect" data-action="pf-cloud-disconnect" disabled>Desconectar</button></div><div class="form-grid"><label class="full">Histórico de versões reais<select id="pfCloudVersions" disabled></select></label></div><div class="row"><button class="ghost" id="pfCloudRestore" data-action="pf-cloud-restore" disabled>Restaurar versão selecionada</button><button class="ghost" id="pfCloudExportVersion" data-action="pf-cloud-export-version" disabled>Baixar versão selecionada (JSON)</button><button class="ghost" data-action="pf-cloud-backup">Baixar backup anterior à restauração</button> <button class="ghost" data-action="pf-cloud-auto-backup">Baixar cópia antes da atualização automática</button><button class="ghost pf-google-status pf-google-off" id="pfCloudAuto" data-action="pf-cloud-auto" type="button" disabled>Ativar sincronização automática</button></div><p class="muted mini">Em caso de conflito, preserve os dados locais com Exportar dados. As integrações Barraca e Estoque continuam bloqueadas.</p></div></div>`}
function listRows(arr,type){if(!arr.length)return'<p class="muted">Nenhum item cadastrado.</p>';return `<table>${arr.map(x=>`<tr><td><strong>${x.name||x.type||'Item'}</strong><div class="mini muted">${x.cat||x.type||x.priority||''}</div></td><td>${money(x.value??x.balance??x.target??0)}</td><td><button class="ghost" data-delete="${type}:${x.id}">Excluir</button></td></tr>`).join('')}</table>`}
const views={home,income,budget,debts:debtsView,goals,investments,patrimony,calendar,simulator,importer,reports,personal,settings};

function openModal(html){pfRenderHtml($('#modal'),html);$('#modalBackdrop').classList.remove('hidden')}
function closeModal(){$('#modalBackdrop').classList.add('hidden')}
function toast(t){$('#toast').textContent=t;$('#toast').classList.remove('hidden');setTimeout(()=>$('#toast').classList.add('hidden'),2200)}
function form(title,fields,cb){openModal(`<div class="row between"><h3>${title}</h3><button class="ghost" data-action="close">Fechar</button></div><div class="form-grid">${fields.map(f=>`<label class="${f.full?'full':''}">${f.label}${f.type==='select'?`<select id="${f.id}">${f.options.map(o=>{const val=typeof o==='string'?o:o.value,label=typeof o==='string'?o:o.label;return `<option value="${val}" ${String(f.value??'')===String(val)?'selected':''}>${label}</option>`}).join('')}</select>`:`<input id="${f.id}" type="${f.type||'text'}" value="${f.value??''}" ${f.placeholder?`placeholder="${f.placeholder}"`:''}>`}</label>`).join('')}</div><button class="primary" id="modalSave">Salvar</button>`);$('#modalSave').onclick=()=>{const data={};fields.forEach(f=>data[f.id]=$('#'+f.id).value);cb(data);closeModal();save()}}
function bind(){
 const pfPick=$('#pfPeriod');if(pfPick)pfPick.onchange=()=>{if(!pfMonthOk(pfPick.value))return;pfSelectedPeriod=pfPick.value;render();$('#pfPeriod')?.focus();};
 document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{page=b.dataset.page;render()});
 document.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{const [t,id]=b.dataset.delete.split(':');const map={expense:'expenses',debt:'debts',goal:'goals',investment:'investments',asset:'assets',subscription:'subscriptions',provision:'provisions',income:'incomeSources',incomeEntry:'incomeEntries',transaction:'transactions'};state[map[t]]=state[map[t]].filter(x=>String(x.id)!==id);save()});
 document.querySelectorAll('[data-edit-income]').forEach(b=>b.onclick=()=>editIncomeSource(b.dataset.editIncome));
 document.querySelectorAll('[data-edit-tx]').forEach(b=>b.onclick=()=>editTransaction(b.dataset.editTx));
 document.querySelectorAll('[data-view-file]').forEach(b=>b.onclick=()=>showImportedFile(decodeURIComponent(b.dataset.viewFile)));
 document.querySelectorAll('[data-delete-rule]').forEach(b=>b.onclick=()=>{state.categoryRules=state.categoryRules.filter(r=>String(r.id)!==String(b.dataset.deleteRule));save()});
 const cf=$('#txCatFilter'),kf=$('#txKindFilter');const applyTxFilters=()=>{const a=pfPeriod().rows.filter(x=>(!cf?.value||x.category===cf.value)&&(!kf?.value||x.kind===kf.value));const w=$('#txTableWrap');if(w)pfRenderHtml(w,renderTxTable(a));document.querySelectorAll('#txTableWrap [data-edit-tx]').forEach(b=>b.onclick=()=>editTransaction(b.dataset.editTx))};if(cf)cf.onchange=applyTxFilters;if(kf)kf.onchange=applyTxFilters;
 document.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>action(b.dataset.action));
 const bif=$('#bankImportFile');if(bif)bif.onchange=e=>{const f=e.target.files?.[0];if(f)handleBankImport(f)};
}
function sourceFields(src={}){return [
 {id:'name',label:'Nome da fonte',value:src.name||''},
 {id:'type',label:'Tipo',type:'select',value:src.type||'Fixa',options:['Fixa','Variável recorrente','Extra eventual','Negócio','Rendimento financeiro']},
 {id:'origin',label:'Origem',value:src.origin||'Pessoal'},
 {id:'expected',label:'Valor mensal esperado',type:'number',value:src.expected||0},
 {id:'conservative',label:'Valor conservador para planejamento',type:'number',value:src.conservative||0},
 {id:'active',label:'Ativa?',type:'select',value:String(src.active!==false),options:[{value:'true',label:'Sim'},{value:'false',label:'Não'}]}
]}
function editIncomeSource(id){const src=state.incomeSources.find(x=>String(x.id)===String(id));if(!src)return;form('Editar fonte de renda',sourceFields(src),d=>Object.assign(src,{name:d.name,type:d.type,origin:d.origin,expected:+d.expected,conservative:+d.conservative,active:d.active==='true'}))}
async function syncBarraca(){
  if(PF_MIGRATION_PREVIEW){toast('Integração bloqueada nesta prévia');return;}
 const url=(state.settings.barracaUrl||'').trim();
 if(!url){toast('Configure a URL da Barraca em Configurações');page='settings';render();return}
 try{
   toast('Sincronizando Barraca...');
   const sep=url.includes('?')?'&':'?';
   const resp=await fetch(`${url}${sep}api=lucro&competencia=${encodeURIComponent(monthKey())}&_=${Date.now()}`,{cache:'no-store'});
   if(!resp.ok)throw new Error(`HTTP ${resp.status}`);
   const data=await resp.json();
   if(data.ok===false||data.sucesso===false)throw new Error(data.erro||'Resposta inválida');
   const profit=Number(data.lucroLiquido??data.lucro_liquido??0);
   const withdrawal=Number(data.retiradaPessoal??data.retirada_pessoal??profit);
   const reinvest=Number(data.reinvestimento??0),cash=Number(data.caixaMantido??data.caixa_mantido??0);
   const competence=String(data.competencia||data.competência||monthKey());
   let src=state.incomeSources.find(s=>s.origin==='Barraca'||(s.name||'').toLowerCase()==='barraca');
   if(!src){src={id:uid(),name:'Barraca',type:'Negócio',expected:profit,conservative:profit*.7,active:true,origin:'Barraca'};state.incomeSources.push(src)}
   src.type='Negócio';src.origin='Barraca';src.active=true;
   if(profit>0){src.expected=profit;if(!src.conservative)src.conservative=profit*.7}
   const value=profit;
   const existing=state.incomeEntries.find(x=>x.barraca&&x.month===competence);
   const entry={id:existing?.id||uid(),sourceId:src.id,sourceName:'Barraca',type:'Negócio',value,month:competence,date:new Date().toISOString().slice(0,10),note:`Lucro ${money(profit)} · Retirada ${money(withdrawal)} · Reinvest. ${money(reinvest)} · Caixa ${money(cash)}`,barraca:true,businessProfit:profit,withdrawal,reinvestment:reinvest,businessCash:cash};
   if(existing)Object.assign(existing,entry);else state.incomeEntries.push(entry);
   save();toast('Barraca sincronizada');
 }catch(e){alert(`Não foi possível sincronizar a Barraca.\n\n${e.message}\n\nVerifique se a URL do Web App está publicada para acesso e se retorna JSON.`)}
}
function action(a){
 if(a.startsWith('pf-extrato:')){
  const doc=pfAccountHistory().find(x=>x.id===a.slice(11));if(!doc)return;
  openModal('<div class="row between"><h3>Extrato da conta</h3><button class="ghost" id="pfStatementClose">Fechar</button></div><p>'+pfAccountDates(doc)+' · '+doc.format+'</p>'+pfAccountSummary(doc)+pfAccountRows(doc));
  $('#pfStatementClose').onclick=closeModal;return;
 }
 if(a==='pf-choose-source-file'){$('#pfSmartFile').click();return;}
 if(a==='pf-follow-start')return pfStartFollow();
 if(a==='pf-follow-stop')return pfStopFollow();
 if(a==='pf-follow-review')return pfReviewFollow();
 if(a==='pf-open-central')return pfOpenCentral();
 if(a==='pf-local-format'){if(!confirm('Salvar somente a adaptação de formato local, preservando a cópia original? Nenhum dado será enviado ao Drive.'))return;try{pfSaveLocalFormat();render();toast('Formato local conferido. Confira a versão remota separadamente.')}catch(e){alert(e.message)}return;}
 if(a==='pf-local-original'){const raw=localStorage.getItem(KEY+'.beforeLocalFormat')??localStorage.getItem(KEY);if(raw===null)return alert('Nenhuma cópia local disponível.');pfDownloadJson(raw,'personal-financeiro-formato-original.json');return;}
 if(a==='pf-google-status'){if(pfCloud.isConnected()){if(page!=='settings'){page='settings';render()}else toast('Conectado ao Google.');return}return pfCloud.connect();}
 if(a==='bp-import'){page='importer';return render()}
 if(a.startsWith('bp-show:')){const b=(state.payrollRecords||[]).find(x=>x.month===a.slice(8));if(b){openModal(pfBpDetails(b)+'<button class="ghost" id="bpClose">Fechar</button>');$('#bpClose').onclick=closeModal;}return;}
 if(a==='pf-import-backup'){const raw=localStorage.getItem(KEY+'.beforeImport');if(!raw)return alert('Nenhum backup de importação disponível.');pfDownloadJson(raw,'personal-financeiro-antes-importacao.json');return;}
 if(a==='pf-cloud-connect')return pfCloud.connect();
 if(a==='pf-cloud-send')return pfCloud.send();
 if(a==='pf-cloud-receive')return pfCloud.receive();
 if(a==='pf-cloud-disconnect')return pfCloud.disconnect();
 if(a==='pf-cloud-history')return pfCloud.history();
 if(a==='pf-cloud-restore')return pfCloud.receive(true);
 if(a==='pf-cloud-backup')return pfCloud.downloadBackup();
 if(a==='pf-cloud-auto-backup')return pfCloud.downloadBackup(true);
 if(a==='pf-cloud-export-version')return pfCloud.exportVersion();
 if(a==='pf-cloud-auto')return pfCloud.toggleAuto();
 if(a==='close')return closeModal();
 if(a==='open-personal'){page='personal';return render()}
 if(a==='quick-money'){page='simulator';return render()}
 if(a==='quick-buy'){page='simulator';return render()}
 if(a==='add-income-source')return form('Nova fonte de renda',sourceFields(),d=>state.incomeSources.push({id:uid(),name:d.name,type:d.type,origin:d.origin,expected:+d.expected,conservative:+d.conservative,active:d.active==='true'}));
 if(a==='add-income-entry'){
   const opts=activeSources().map(s=>({value:String(s.id),label:`${s.name} — ${s.type}`}));opts.push({value:'extra',label:'Outra renda extra'});
   return form('Registrar entrada',[{id:'sourceId',label:'Origem',type:'select',options:opts},{id:'value',label:'Valor recebido',type:'number'},{id:'date',label:'Data',type:'date',value:new Date().toISOString().slice(0,10)},{id:'note',label:'Observação',full:true}],d=>{const src=state.incomeSources.find(s=>String(s.id)===d.sourceId);state.incomeEntries.push({id:uid(),sourceId:src?.id||null,sourceName:src?.name||'Renda extra',type:src?.type||'Extra eventual',value:+d.value,date:d.date,month:(d.date||new Date().toISOString().slice(0,10)).slice(0,7),note:d.note||''})});
 }
 if(a==='sync-barraca')return syncBarraca();
 if(a==='sync-business')return syncBusinessIntegrated(false);
 if(a==='undo-last-import'){const hist=[...(state.importHistory||[])].sort((x,y)=>(y.at||'').localeCompare(x.at||''));const last=hist[0];if(!last)return;if(confirm(`Desfazer a importação ${last.file}?`)){state.transactions=state.transactions.filter(x=>String(x.importBatchId||'')!==String(last.id)&&!( !x.importBatchId && x.file===last.file && x.importedAt && x.importedAt.slice(0,19)===(last.at||'').slice(0,19)));state.importHistory=state.importHistory.filter(x=>String(x.id)!==String(last.id));save();toast('Última importação desfeita')}return}
 if(a==='add-expense')return form('Nova despesa',[{id:'name',label:'Nome'},{id:'value',label:'Valor',type:'number'},{id:'cat',label:'Categoria',type:'select',options:['Essencial','Livre']}],d=>state.expenses.push({id:uid(),name:d.name,value:+d.value,cat:d.cat}));
 if(a==='add-debt')return form('Nova dívida',[{id:'name',label:'Nome'},{id:'balance',label:'Saldo',type:'number'},{id:'payment',label:'Parcela mensal',type:'number'},{id:'type',label:'Tipo',type:'select',options:['Empréstimo','Financiamento','Cartão parcelado','Rotativo','Cheque especial']}],d=>state.debts.push({id:uid(),name:d.name,balance:+d.balance,payment:+d.payment,type:d.type}));
 if(a==='add-goal')return form('Nova meta',[{id:'name',label:'Nome'},{id:'target',label:'Valor alvo',type:'number'},{id:'current',label:'Já acumulado',type:'number'},{id:'months',label:'Prazo (meses)',type:'number'}],d=>state.goals.push({id:uid(),name:d.name,target:+d.target,current:+d.current,months:+d.months,priority:'Normal'}));
 if(a==='add-investment')return form('Novo investimento',[{id:'name',label:'Nome'},{id:'value',label:'Valor atual',type:'number'},{id:'monthly',label:'Aporte mensal',type:'number'},{id:'income',label:'Renda mensal gerada',type:'number'}],d=>state.investments.push({id:uid(),name:d.name,value:+d.value,monthly:+d.monthly,income:+d.income}));
 if(a==='add-asset')return form('Novo ativo',[{id:'name',label:'Nome'},{id:'value',label:'Valor',type:'number'}],d=>state.assets.push({id:uid(),name:d.name,value:+d.value}));
 if(a==='add-subscription')return form('Nova assinatura',[{id:'name',label:'Nome'},{id:'value',label:'Valor mensal',type:'number'}],d=>state.subscriptions.push({id:uid(),name:d.name,value:+d.value}));
 if(a==='add-provision')return form('Nova provisão',[{id:'name',label:'Nome'},{id:'monthly',label:'Valor mensal',type:'number'}],d=>state.provisions.push({id:uid(),name:d.name,monthly:+d.monthly}));
 if(a==='save-settings'){state.profile.name=$('#setName').value;state.profile.dependents=+$('#setDeps').value;state.profile.incomeType=$('#setIncomeType').value;state.settings.emergencyMonths=+$('#setMonths').value;state.profile.income=planningIncome();save();toast('Configurações salvas');return}
 if(a==='save-drive-settings'){state.settings.driveUrl=$('#setDriveUrl').value.trim();state.settings.driveEnabled=$('#setDriveEnabled').value==='true';state.settings.driveAutoSync=$('#setDriveAuto').value==='true';save(true);toast('Conexão com Drive salva');return}
 if(a==='test-drive')return testDriveSync();
 if(a==='push-drive')return pushDriveState(false);
 if(a==='pull-drive')return pullDriveState();
 if(a==='save-barraca-settings'){state.settings.barracaUrl=$('#setBarracaUrl').value.trim();state.settings.barracaEnabled=$('#setBarracaEnabled').value==='true';state.settings.barracaUseWithdrawal=false;state.settings.businessDiscountMode=$('#setBusinessMode')?.value||'compras';save();toast('Integração salva');return}
 if(a==='simulate-buy'){const v=+$('#simBuy').value,p=Math.max(1,+$('#simInstallments').value),down=+$('#simDown').value,monthly=Math.max(0,v-down)/p,comp=(debtPayment()+monthly)/(planningIncome()||1)*100;pfRenderHtml($('#simBuyResult'),`Parcela estimada: <strong>${money(monthly)}</strong>. Comprometimento mensal passaria para <strong>${pct(comp)}</strong>. ${comp>35?'A compra deixa o orçamento mais apertado.':'A compra parece caber no orçamento informado, mas avalie a reserva e as metas.'}`);return}
 if(a==='simulate-extra'){const v=+$('#simExtra').value,r=recommendation();pfRenderHtml($('#simExtraResult'),`Prioridade: <strong>${r.title}</strong>. Sugestão inicial: ${money(v*.7)} para prioridade, ${money(v*.2)} para reserva/meta e ${money(v*.1)} livre.`);return}
 if(a==='export'){const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'}),u=URL.createObjectURL(blob),x=document.createElement('a');x.href=u;x.download='personal-financeiro-real-backup.json';x.click();URL.revokeObjectURL(u);return}
 if(a==='reset'){if(confirm('Apagar TODOS os dados cadastrados neste navegador e começar do zero?')){try{pfCloud.pauseForImport();pfBeforeReplace(JSON.stringify(state));const next=clone(defaultState);pfWriteLocal(next);state=next;render();toast('Dados locais zerados. Backup anterior preservado.')}catch(e){alert('Não foi possível zerar com segurança: '+e.message)}}return}
}

$('#modalBackdrop').onclick=e=>{if(e.target===$('#modalBackdrop'))closeModal()};
async function importLocalBackup(f){if(!f)return;try{
 if(location.origin!=='https://personal-financeiro.pages.dev')throw Error('Importe apenas no endereço oficial.');
 if(f.size>5*1024*1024)throw Error('Arquivo maior que 5 MB. O conteúdo original foi preservado.');
 const parsed=JSON.parse(await f.text()),next=pfValidateBackup(parsed),raw=JSON.stringify(state);
 if((next.incomeSources||[]).some(x=>/^sal[aá]rio\s+teste$/i.test(String(x.name||'').trim())))throw Error('Este arquivo contém a fonte fictícia Salário Teste. Selecione o backup original.');
 const counts=Object.keys(defaultState).filter(k=>Array.isArray(defaultState[k])).map(k=>k+': '+next[k].length).join('\n');
 if(!confirm('Conferência do backup original:\n'+counts+'\n\nContinuar?'))return;
 if(!confirm('Importar seu backup financeiro real somente neste navegador? A cópia local atual será preservada. Nada será enviado ao Drive.'))return;
 pfCloud.pauseForImport();pfBeforeReplace(raw);pfWriteLocal(next);state=next;render();toast('Dados reais importados localmente. Backup anterior preservado.');
 }catch(err){alert('Importação bloqueada: '+err.message)}}
$('#importFile').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)void importLocalBackup(f)};
function pfValidateCentral(x){
 const fields=['format','month','exportedAt','sales','labor','expenses','cmv','purchases','operatingResult'];
 if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==fields.length||fields.some(k=>!Object.prototype.hasOwnProperty.call(x,k))||x.format!=='central-personal-summary-v1'||typeof x.month!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(x.month)||typeof x.exportedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x.exportedAt)||!Number.isFinite(Date.parse(x.exportedAt)))throw Error('Resumo da Central inválido.');
 const valid=v=>Number.isSafeInteger(v)&&Math.abs(v)<=1000000000000;
 if(!valid(x.purchases)||x.purchases<0||['sales','labor','expenses','cmv'].some(k=>x[k]!==null&&(!valid(x[k])||x[k]<0))||x.operatingResult!==null&&!valid(x.operatingResult))throw Error('Valores do resumo inválidos.');
 if(x.sales===null?(x.labor!==null||x.expenses!==null):(x.labor===null||x.expenses===null))throw Error('Cobertura de vendas inconsistente.');
 if(x.sales===null||x.cmv===null){if(x.operatingResult!==null)throw Error('Resultado sem cobertura suficiente.');}
 else if(x.operatingResult!==x.sales-x.labor-x.expenses-x.cmv)throw Error('Resultado não confere.');
 return Object.fromEntries(fields.map(k=>[k,x[k]]));
}
const pfCentralMetrics=[['sales','Faturamento'],['labor','Funcionários'],['expenses','Despesas'],['cmv','CMV'],['operatingResult','Resultado operacional'],['purchases','Compras de estoque']];
function pfCentralComparison(previous,raw){
 const summary=pfValidateCentral(raw),record=(previous.centralSummaries||[]).find(x=>x.month===summary.month),old=record?pfValidateCentral(record):null;
 if(!old)return {summary,old,changes:[],status:'new'};
 if(old.exportedAt>summary.exportedAt)throw Error('Existe um resumo mais recente desta competência.');
 const changes=pfCentralMetrics.filter(([k])=>old[k]!==summary[k]).map(([key,label])=>({key,label,before:old[key],after:summary[key]}));
 if(old.exportedAt===summary.exportedAt&&changes.length)throw Error('Resumos conflitantes.');
 return {summary,old,changes,status:changes.length?'changed':'same'};
}
function pfCentralChangesHTML(comparison){
 if(comparison.status!=='changed')return '';
 const amount=v=>v===null?'Não comprovado':money(v/100);
 return '<h3>Alterações em relação ao resumo salvo</h3><table><tr><th>Indicador</th><th>Antes</th><th>Novo</th></tr>'+comparison.changes.map(x=>'<tr><td>'+x.label+'</td><td>'+amount(x.before)+'</td><td>'+amount(x.after)+'</td></tr>').join('')+'</table><p class="muted">Uma nova exportação não comprova que as fontes estão atualizadas. Confira as alterações antes de substituir o resumo.</p>';
}
function pfApplyCentral(previous,raw){
 const comparison=pfCentralComparison(previous,raw),summary=comparison.summary,old=comparison.old;
 if(comparison.status==='same')throw Error('Resumo já importado; valores sem alteração.');
 const next=clone(previous),list=next.centralSummaries||(next.centralSummaries=[]);
 if(!old&&list.length>=1200)throw Error('Limite de resumos atingido.');
 next.centralSummaries=list.filter(x=>x.month!==summary.month).concat(summary);
 return next;
}
function pfCentralDetails(x){
 const amount=v=>v===null?'Não comprovado':money(v/100);
 return '<p><strong>Competência: '+pfDisplayMonth(x.month)+'</strong></p><table><tr><td>Faturamento</td><td>'+amount(x.sales)+'</td></tr><tr><td>Funcionários</td><td>'+amount(x.labor)+'</td></tr><tr><td>Despesas</td><td>'+amount(x.expenses)+'</td></tr><tr><td>CMV</td><td>'+amount(x.cmv)+'</td></tr><tr><td>Resultado operacional</td><td><strong>'+amount(x.operatingResult)+'</strong></td></tr><tr><td>Compras (separadas do CMV)</td><td>'+amount(x.purchases)+'</td></tr></table><p class="muted">Resumo gerado em '+pfBpEscape(new Date(x.exportedAt).toLocaleString('pt-BR'))+'. Resumo informativo, não comprova retirada ou recebimento pessoal nem atualidade das fontes.</p>';
}
const pfCentralOrigin='https://central-financeira-5oc.pages.dev';
let pfCentralRequest=null;
function pfCentralMatches(event,request,now){
 return !!request&&now<=request.until&&event.origin===pfCentralOrigin&&event.source===request.window&&event.data?.type==='central-personal-summary-transfer-v1'&&event.data.nonce===request.nonce;
}
function pfOpenCentral(){
 const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 const target=window.open(pfCentralOrigin+'/pilot/#pf-summary='+nonce,'_blank');
 if(!target){toast('Janela bloqueada. Use o resumo JSON da Central.');return;}
 pfCentralRequest={nonce,window:target,until:Date.now()+15*60*1000};
 toast('Consulte a Central e escolha Enviar resumo ao Personal.');
}
function pfReceiveCentral(event){
 if(!pfCentralMatches(event,pfCentralRequest,Date.now()))return;
 if(!$('#modalBackdrop').classList.contains('hidden')){pfCentralRequest=null;alert('Há outra operação em revisão. Abra a Central novamente ou use o resumo JSON.');return;}
 pfCentralRequest=null;
 try{pfReviewCentral(event.data.summary);}catch(e){alert('Resumo não recebido: '+e.message);}
}
window.addEventListener('message',pfReceiveCentral);
let pfCentralFollow=null,pfCentralPending=null;
function pfFollowMatches(event,request,now){
 return !!request&&now<=request.until&&event.origin===pfCentralOrigin&&event.source===request.window&&event.data?.type==='central-personal-summary-follow-v1'&&event.data.nonce===request.nonce;
}
function pfSameFollowValues(a,b){
 return !!a&&!!b&&a.month===b.month&&pfCentralMetrics.every(([k])=>a[k]===b[k]);
}
function pfFollowCandidate(previous,pending,raw){
 const next=pfCentralComparison(previous,raw);
 if(pending&&pending.month!==next.summary.month)throw Error('Competência diferente da atualização pendente.');
 if(pending&&pending.exportedAt>next.summary.exportedAt)throw Error('Atualização anterior à pendente.');
 if(pending&&pending.exportedAt===next.summary.exportedAt&&JSON.stringify(pfValidateCentral(pending))!==JSON.stringify(next.summary))throw Error('Atualizações conflitantes.');
 return next.status==='same'?null:next.summary;
}
function pfCommitCentralAutomatically(summary){
 const next=pfApplyCentral(state,summary);
 if(pfLoadError||localStorage.getItem(KEY)!==pfPersisted)throw Error('Outra aba alterou os dados. A cópia anterior foi mantida.');
 // Preserve the original version in the independent automatic-summary history.
 const previous=(state.centralSummaries||[]).find(row=>row.month===summary.month);
 if(previous){
  const historyKey=KEY+'.centralPrevious.'+previous.month+'.'+previous.exportedAt;
  const raw=JSON.stringify(previous),saved=localStorage.getItem(historyKey);
  if(saved!==null&&saved!==raw)throw Error('Histórico do resumo divergente. Nenhum resumo foi substituído.');
  if(saved===null)localStorage.setItem(historyKey,raw);
  if(localStorage.getItem(historyKey)!==raw)throw Error('Não foi possível proteger o resumo anterior.');
 }
 pfWriteLocal(next);state=next;
}
function pfFollowMessage(active,receipt,error,pending){
 const base=!active?'Acompanhamento inativo.':error?'Acompanhamento: '+error:receipt?'Resumo de '+pfDisplayMonth(receipt.month)+' recebido às '+new Date(receipt.at).toLocaleTimeString('pt-BR')+(receipt.saved?' e atualizado automaticamente.':'.'):'Aguardando o primeiro resumo da Central. As fontes precisam estar conectadas.';
 return base+(pending?' Atualização de '+pfDisplayMonth(pending.month)+' disponível para conferência.':active&&receipt&&!error?' Nenhuma alteração pendente; nada precisa ser salvo.':'');
}
function pfFollowStatus(){
 const active=!!pfCentralFollow&&Date.now()<=pfCentralFollow.until&&!pfCentralFollow.window.closed;
 const pending=pfCentralPending;
 if(pending){const fallback=document.getElementById?.('pfSiaFallback');if(fallback)fallback.open=true;}
 const message=pfFollowMessage(active,pfCentralFollow?.receipt,pfCentralFollow?.error,pending);
 for(const node of document.querySelectorAll('.pf-follow-status'))node.textContent=message;
 for(const node of document.querySelectorAll('[data-action="pf-follow-review"]')){node.disabled=!pending;node.hidden=!pending;}
 for(const node of document.querySelectorAll('[data-action="pf-follow-stop"]'))node.disabled=!active;
}
function pfStopFollow(){
 const previous=pfCentralFollow;pfCentralFollow=null;
 if(previous&&!previous.window.closed)previous.window.postMessage({type:'central-personal-summary-follow-stop-v1',nonce:previous.nonce},pfCentralOrigin);
 pfFollowStatus();
}
function pfStartFollow(){
 if(pfCentralPending){alert('Confira a atualização pendente antes de iniciar outra sessão.');return;}
 if(pfCentralFollow&&Date.now()<=pfCentralFollow.until&&!pfCentralFollow.window.closed){toast('Já existe um acompanhamento solicitado. Pause antes de abrir outro.');return;}
 const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 const target=window.open(pfCentralOrigin+'/pilot/#pf-auto='+nonce,'_blank');
 if(!target){toast('Janela bloqueada. Use a consulta direta ou o resumo JSON.');return;}
 pfCentralFollow={nonce,window:target,until:Date.now()+2*60*60*1000,automatic:true};
 pfFollowStatus();
}
function pfSendFollowAck(event,status){
 const raw=event.data?.summary;
 if(typeof raw?.month!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(raw.month)||typeof raw.exportedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(raw.exportedAt))return;
 try{event.source.postMessage({type:'central-personal-summary-follow-ack-v1',nonce:event.data.nonce,month:raw.month,exportedAt:raw.exportedAt,status},pfCentralOrigin);}catch(e){/* The receipt remains visible locally if the window has closed. */}
}
function pfReceiveFollow(event){
 if(!pfFollowMatches(event,pfCentralFollow,Date.now()))return;
 try{
  const previous=pfCentralPending,summary=pfValidateCentral(event.data.summary),last=pfCentralFollow.last;
  if(last&&(summary.month!==last.month||summary.exportedAt<last.exportedAt||summary.exportedAt===last.exportedAt&&!pfSameFollowValues(summary,last)))throw Error('Resumo fora de ordem ou competência diferente.');
  const candidate=pfFollowCandidate(state,previous,summary);
  const saved=!!candidate&&pfCentralFollow.automatic===true;
  if(saved)pfCommitCentralAutomatically(candidate);
  pfCentralPending=saved?null:candidate;
  pfCentralFollow.last=summary;
  pfCentralFollow.receipt={month:event.data.summary.month,at:Date.now(),saved};
  pfCentralFollow.error=null;
  pfFollowStatus();
  pfSendFollowAck(event,saved?'saved':pfCentralPending?'pending':'unchanged');
  if(saved&&(page==='home'||page==='income')&&$('#modalBackdrop').classList.contains('hidden'))render();
  if(pfCentralPending&&!pfSameFollowValues(previous,pfCentralPending))toast('Central: atualização empresarial disponível para revisão.');
 }catch(e){
  pfCentralFollow.error='Resumo não aceito: '+e.message;
  pfFollowStatus();
  pfSendFollowAck(event,'rejected');
  toast('Atualização da Central não recebida: '+e.message);
 }
}
function pfReviewFollow(){
 if(!pfCentralPending){toast('Nenhuma atualização pendente para conferir.');return;}
 if(!$('#modalBackdrop').classList.contains('hidden')){toast('Conclua a revisão aberta primeiro.');return;}
 try{pfReviewCentral(pfCentralPending,true);}catch(e){toast(e.message);}
}
window.addEventListener('message',event=>{
 const request=pfCentralFollow;
 if(!request?.automatic||Date.now()>request.until||event.origin!==pfCentralOrigin||event.source!==request.window||event.data?.type!=='central-personal-auto-ready-v1'||event.data.nonce!==request.nonce)return;
 request.window.postMessage({type:'central-personal-auto-start-v1',nonce:request.nonce},pfCentralOrigin);
});
window.addEventListener('message',pfReceiveFollow);
setInterval(()=>{if(pfCentralFollow&&(Date.now()>pfCentralFollow.until||pfCentralFollow.window.closed))pfStopFollow();},15000);

const pfSiaRelay=(()=>{
 const endpoint='https://sia-relay-producao.cb-souza03.workers.dev/v1/business-summary';
 const enabled=true; // Canal privado de produção verificado.
 const client='813189699634-kavqlsrb1sa3m0aeb5anhahd2oqhh6ba.apps.googleusercontent.com';
 let generation=0,credential=null,payload=null,observedAt=null,initialized=false,busy=false;
 let message='Conecte a conta Google administrativa para ver o resumo.';
 let checkedMonth=null,lastNode=null,lastMarkup=null;
 const empty='<p class="muted">Nenhum resumo privado disponível para este mês.</p>';
 const summaryMarkup=()=>payload?.month===monthKey()?pfCentralDetails(payload):empty;
 const reception=()=> 'Último recebimento: '+new Date(observedAt).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})+' (Brasília).';
 function resetMonth(month){
  if(checkedMonth===month)return;
  checkedMonth=month;payload=null;observedAt=null;
  if(credential)message='Consultando o resumo deste mês…';
 }
 function mount(){
  if(!enabled)return;
  const node=document.getElementById('pfSiaLogin');
  const id=window.google?.accounts?.id;
  if(node&&id&&!initialized){id.initialize({client_id:client,callback:response=>{
    const value=response?.credential;if(typeof value!=='string'||!value)return;
    generation++;credential=value;checkedMonth=null;busy=false;void refresh();
   }});initialized=true;}
  if(node&&initialized&&!credential&&!node.firstChild)id.renderButton(node,{theme:'outline',size:'medium'});
  if(node)node.hidden=!!credential;
 }
 function paint(){
  if(typeof page!=='string'||!['home','income'].includes(page))return;
  const status=document.getElementById('pfSiaStatus');if(status&&status.textContent!==message)status.textContent=message;
  const data=document.getElementById('pfSiaSummary'),html=summaryMarkup();
  if(data&&(data!==lastNode||html!==lastMarkup)){pfRenderHtml(data,html);lastNode=data;lastMarkup=html;}
  mount();
 }
 async function refresh(){
  if(!enabled||!credential||busy)return;
  const token=credential,session=generation,month=monthKey();
  resetMonth(month);
  if(navigator.onLine===false){message=observedAt===null?'Sem internet. A consulta será retomada automaticamente.':'Sem internet. '+reception();paint();return;}
  busy=true;paint();
  try{
   const url=new URL(endpoint);url.searchParams.set('month',month);
   const response=await fetch(url,{method:'GET',headers:{Authorization:'Bearer '+token},credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
   if(session!==generation||month!==monthKey())return;
   if(response.status===401||response.status===403){
    credential=null;payload=null;observedAt=null;generation++;
    message='Sessão encerrada. Conecte a conta Google administrativa.';busy=false;paint();return;
   }
   if(response.status===404){
    const result=await response.json();
    if(session!==generation||month!==monthKey())return;
    if(result.code!=='summary_missing')throw Error('Canal não configurado.');
    payload=null;observedAt=null;message='A Central ainda não publicou o resumo deste mês.';
   }else{
    if(!response.ok)throw Error('Canal indisponível.');
    const result=await response.json();
    if(session!==generation||month!==monthKey())return;
    const candidate=pfValidateCentral(result.summary),timestamp=Date.parse(result.observedAt);
    if(candidate.month!==month||!Number.isFinite(timestamp)||timestamp<Date.parse(candidate.exportedAt))throw Error('Resposta inválida.');
    if(payload?.month===month&&timestamp<observedAt)throw Error('Resumo antigo ignorado.');
    payload=candidate;observedAt=timestamp;
    message=reception();
   }
  }catch(e){if(session===generation&&month===monthKey())message=observedAt===null?'Não foi possível atualizar. A consulta será retomada automaticamente.':'Não foi possível atualizar. '+reception();}
  finally{if(session===generation){busy=false;if(month!==monthKey())void refresh();else paint();}}
 }
 function start(){
  if(!enabled)return;
  mount();setInterval(()=>{mount();void refresh();},60000);
  window.addEventListener('online',()=>void refresh());
  window.addEventListener('offline',()=>void refresh());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){mount();void refresh();}});
  if(document.readyState!=='complete')window.addEventListener('load',mount,{once:true});
 }
 function markup(){
  if(!enabled)return '';
  return '<section><h3>Resumo privado do mês</h3><p class="muted">Atualiza sozinho. Não altera seus lançamentos pessoais.</p><div id="pfSiaLogin"></div><p id="pfSiaStatus" role="status" aria-live="polite">'+pfBpEscape(message)+'</p><div id="pfSiaSummary">'+summaryMarkup()+'</div></section>';
 }
 return {start,mount,markup};
})();
function pfCentralCard(){
 const active=!!pfCentralFollow&&Date.now()<=pfCentralFollow.until&&!pfCentralFollow.window.closed;
 const x=(state.centralSummaries||[]).find(x=>x.month===monthKey());
 return card('Central Financeira — resumo empresarial',pfSiaRelay.markup()+'<details id="pfSiaFallback"'+(active||pfCentralPending?' open':'')+'><summary>Opções manuais e cópia local</summary>'+(x?'<h3>Cópia local do mês</h3>'+pfCentralDetails(pfValidateCentral(x)):'')+'<button class="primary" data-action="pf-open-central">Consultar Central Financeira</button><p class="muted">Transfira diretamente após consultar as fontes. Se a janela não comunicar, exporte o JSON e adicione pelo botão +.</p><button class="ghost" data-action="pf-follow-start">Acompanhar Central nesta sessão</button> <button class="ghost" data-action="pf-follow-stop" '+(active?'':'disabled')+'>Pausar acompanhamento</button><p class="muted pf-follow-status" role="status" aria-live="polite">'+pfBpEscape(pfFollowMessage(active,pfCentralFollow?.receipt,pfCentralFollow?.error,pfCentralPending))+'</p><button class="primary" data-action="pf-follow-review" '+(pfCentralPending?'':'disabled hidden')+'>Conferir atualização</button></details>',12);
}
function pfReviewCentral(raw,follow=false){
 const comparison=pfCentralComparison(state,raw),x=comparison.summary,before=JSON.stringify(state);
 if(comparison.status==='same'){if(pfCentralPending&&pfCentralPending.month===x.month&&pfCentralPending.exportedAt<=x.exportedAt){pfCentralPending=null;pfFollowStatus();}toast('Resumo já conferido: nenhum valor mudou. Nenhuma gravação necessária.');return;}
 pfApplyCentral(state,x);
 openModal('<div class="row between"><h3>Conferir resumo da Central</h3><button class="ghost" id="centralClose">Fechar</button></div>'+pfCentralDetails(x)+pfCentralChangesHTML(comparison)+'<p class="muted">Salvar somente o resumo informativo da competência. Receitas, despesas, renda planejada e recebimentos pessoais permanecerão intactos.</p><button class="primary" id="centralConfirm">Salvar resumo</button>');
 $('#centralClose').onclick=closeModal;
 $('#centralConfirm').onclick=()=>{try{
  if(JSON.stringify(state)!==before)throw Error('Dados alterados durante a revisão. Abra novamente o resumo.');
  if(follow&&!pfSameFollowValues(pfCentralPending,x))throw Error('A atualização mudou durante a revisão. Feche e confira novamente.');
  const latest=follow?pfCentralPending:x;
  const next=pfApplyCentral(state,latest);
  pfBeforeReplace(before);pfWriteLocal(next);state=next;if(pfCentralPending&&pfCentralPending.month===latest.month&&pfCentralPending.exportedAt<=latest.exportedAt)pfCentralPending=null;closeModal();page='home';render();pfCloud.changed();toast('Resumo empresarial salvo.');
 }catch(e){alert('Importação bloqueada: '+e.message)}};
}
async function pfSmartKind(file){
 const signature=new Uint8Array(await file.slice(0,16).arrayBuffer());
 if((signature.length>=3&&signature[0]===255&&signature[1]===216&&signature[2]===255)||(signature.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>signature[i]===v)))return 'image';
 const prefix=await file.slice(0,65536).text();
 if(/^%PDF-\d\.\d/.test(prefix.slice(0,16)))return 'pdf';
 const head=prefix.trimStart();
 if(head.startsWith('{')){if(file.size<=65536){try{if(JSON.parse(head)?.format==='central-personal-summary-v1')return 'central'}catch{}}return 'backup';}
 if(/^(?:OFXHEADER\s*:|<OFX(?:\s|>)|<\?xml\b)/i.test(head)&&/<OFX(?:\s|>)/i.test(head))return 'ofx';
 const first=head.split(/\r?\n/,1)[0];
 for(const [sep,kind] of [[';','csv-semicolon'],[',','csv-comma']]){
  const columns=first.split(sep).map(x=>x.trim().replace(/^"|"$/g,'').toLowerCase());
  if(columns.some(x=>/^(?:data|date)(?:\s|$)/.test(x))&&columns.some(x=>/^(?:valor|amount)(?:\s|$)/.test(x)))return kind;
 }
 return 'unknown';
}
let pfSmartBusy=false;
async function pfSmartImport(file){
 if(!file||pfSmartBusy)return;
 pfSmartBusy=true;
 try{
  const kind=await pfSmartKind(file);
  if(kind==='unknown'){toast('Conteúdo não reconhecido. Use PDF, JPEG, PNG, CSV, OFX ou backup JSON.');return;}
  if(kind==='central')pfReviewCentral(JSON.parse(await file.text()));
  else if(kind==='backup')await importLocalBackup(file);
  else{page='importer';render();await handleBankImport(file,kind);}
 }catch(err){toast('Não foi possível identificar o arquivo: '+err.message);}
 finally{pfSmartBusy=false;}
}
$('#pfAddFile').onclick=()=>{$('#pfActions').open=false;$('#pfSmartFile').click()};
$('#pfSmartFile').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)void pfSmartImport(file)};
for(const button of $('#pfActions').querySelectorAll('[data-action],[data-page]'))button.addEventListener('click',()=>{$('#pfActions').open=false});

// Validate the immutable version chain before using its latest version.
function pfVersionHead(files){
 if(!Array.isArray(files)||files.length>10000)throw Error('Histórico muito grande ou inválido.');
 if(!files.length)return null;
 const by=new Map(),children=new Map();
 for(const f of files){
  const p=f?.appProperties,parent=p?.parent;
  if(typeof f?.id!=='string'||!f.id||f.id==='root'||by.has(f.id)||typeof f.name!=='string'||!f.name.startsWith('PF-SNAPSHOT-REAL-')||typeof parent!=='string'||!parent||p.aplicativo!=='pf-real-snapshot-v1'||typeof p.nonce!=='string'||!p.nonce)throw Error('Histórico incompleto ou incompatível. Nenhuma alteração efetuada.');
  by.set(f.id,f);children.set(parent,(children.get(parent)||0)+1);
 }
 for(const f of files)if(f.appProperties.parent!=='root'&&!by.has(f.appProperties.parent))throw Error('Histórico incompleto. Nenhuma alteração efetuada.');
 if(children.get('root')!==1||[...children.values()].some(n=>n>1))return null;
 const heads=files.filter(f=>!children.has(f.id));if(heads.length!==1)return null;
 let cursor=heads[0];const seen=new Set();
 while(cursor){if(seen.has(cursor.id))return null;seen.add(cursor.id);cursor=cursor.appProperties.parent==='root'?null:by.get(cursor.appProperties.parent)}
 return seen.size===files.length?heads[0]:null;
}
const pfCloud=(()=>{
 const scope='https://www.googleapis.com/auth/drive.file', marker='pf-real-snapshot-v1', api='https://www.googleapis.com/drive/v3', origin='https://personal-financeiro.pages.dev';
 const clientId='813189699634-kavqlsrb1sa3m0aeb5anhahd2oqhh6ba.apps.googleusercontent.com';
 const baseKey=KEY+'.cloudBase', backupKey=KEY+'.beforeCloudRestore', accountKey=KEY+'.cloudAccount',autoPrefKey=KEY+'.cloudAutoPreference',reconnectKey=KEY+'.cloudReconnectPreference',autoBackupKey=KEY+'.beforeAutoReceive';
 const autoWanted=()=>localStorage.getItem(autoPrefKey)!=='off';
 let attempt=0,quietTried=false;
 let token=null,expires=0,account='',verified=false,connecting=false,busy=false,auto=false,timer=0,expiryTimer=0,stale=false,autoHeld=false,watching=false,msg='Aguardando conexão Google.',versions=[],head=null;
 const el=id=>document.getElementById(id);
 const current=()=>JSON.stringify(state);
 const authorized=()=>location.origin===origin&&!!token&&Date.now()<expires&&!pfLoadError;
 const isConnected=()=>authorized()&&verified&&!!account&&!stale&&navigator.onLine!==false&&localStorage.getItem(accountKey)===account;
 function refresh(){
  if(token&&Date.now()>=expires&&!busy){token=null;account='';verified=false;auto=false;clearTimeout(timer);msg='Autorização expirada. A conexão pode ser retomada ao voltar ao app; se o Google pedir, clique em Conectar ao Google.';}
  const allowed=authorized()&&!!account&&!busy&&!stale&&localStorage.getItem(accountKey)===account;
  const summary=el('pfSyncSummary');if(summary)summary.textContent=(auto?'Automático ativo nesta sessão':'Automático desativado')+' — '+msg;
  if(el('pfCloudStatus')){const status=el('pfCloudStatus');status.textContent=msg;const warning=/bloquead|conflito|falha|atenção|expirad/i.test(msg);status.style.color=warning?'#991b1b':'#0f172a';status.style.background=warning?'#fef2f2':'#f8fafc';status.style.borderColor=warning?'#fca5a5':'#cbd5e1';}
  for(const id of ['pfCloudSend','pfCloudReceive','pfCloudHistory','pfCloudRestore','pfCloudAuto','pfCloudExportVersion'])if(el(id))el(id).disabled=!allowed;
  if(versions.length&&!head)for(const id of ['pfCloudSend','pfCloudReceive','pfCloudRestore','pfCloudAuto'])if(el(id))el(id).disabled=true;
  if(el('pfCloudExportVersion'))el('pfCloudExportVersion').disabled=!allowed||!versions.length;
  for(const id of ['pfCloudAuto']){
   const b=el(id);if(!b)continue;
   const active=auto&&isConnected();
   b.className='ghost pf-google-status '+(active?'pf-google-on':'pf-google-off');
   b.textContent=active?'Sincronização automática ativa':'Ativar sincronização automática';
   b.title=active?'Clique para desativar a sincronização automática':!isConnected()?'Conecte ao Google primeiro':versions.length&&!head?'Conflito de versões: consulte Configurações':'Clique para ativar a sincronização automática e lembrar sua preferência';
   b.disabled=!allowed||!isConnected()||!!(versions.length&&!head);
   b.setAttribute('aria-pressed',String(active));
  }
  if(el('pfCloudDisconnect'))el('pfCloudDisconnect').disabled=busy||!token;
  for(const id of ['pfGoogleHome','pfGoogleSettings']){const b=el(id);if(!b)continue;const connected=isConnected();b.className='ghost pf-google-status '+(connected?'pf-google-on':'pf-google-off');b.textContent=connected?'Conectado ao Google':connecting?'Conectando ao Google…':'Conectar ao Google';b.title=connected?'Conta Google autorizada nesta sessão; clique para ver configurações':stale?'Recarregue a página antes de conectar':navigator.onLine===false?'Sem internet':msg;b.disabled=busy||location.origin!==origin||stale||pfLoadError||navigator.onLine===false;}
  if(el('pfCloudVersions')){
   const select=el('pfCloudVersions'),previous=select.value;select.replaceChildren();
   for(const f of versions){const o=document.createElement('option');o.value=f.id;o.textContent=new Date(f.createdTime).toLocaleString('pt-BR')+(f.id===head?.id?' — atual':'')+' — '+f.id.slice(-8);select.append(o)}
   if(versions.some(f=>f.id===previous))select.value=previous;
   select.disabled=!allowed||!versions.length;
  }
 }
 function say(t){msg=t;refresh()}
 function stopAuto(){auto=false;clearTimeout(timer);refresh()}
 function finish(){busy=false;refresh();if(auto&&authorized()&&account&&!stale){const b=base();if(b?.account===account&&b.id&&b.hash)checkDirty().catch(e=>{stopAuto();say('Não foi possível conferir a versão local: '+e.message)})}}
 function base(){try{return JSON.parse(localStorage.getItem(baseKey)||'null')}catch{return null}}
 async function hash(raw){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('')}
 function setBase(id,digest){localStorage.setItem(baseKey,JSON.stringify({account,id,hash:digest}));}
 async function checkDirty(){const b=base(),raw=current();if(auto&&b?.account===account&&b.hash!==await hash(raw))schedule()}
 // No persistent access token. Only a SHA-256 digest identifies the last synchronized local state.
 function localUnchanged(raw){return current()===raw&&localStorage.getItem(KEY)===pfPersisted&&!stale&&!pfLoadError}
 async function request(url,options={}){
  if(!authorized()||stale||(account&&localStorage.getItem(accountKey)&&localStorage.getItem(accountKey)!==account))throw Error('Conecte novamente no endereço oficial.');
  const response=await fetch(url,{...options,headers:{...options.headers,Authorization:'Bearer '+token},cache:'no-store',redirect:'error',...(!options.method?{signal:AbortSignal.timeout(15000)}:{})});
  if(!response.ok){if(response.status===401){token=null;expires=0;stopAuto()}throw Error('Google Drive: HTTP '+response.status)}
  return response.json();
 }
 async function list(allowConflict=false){
  let all=[],next='';
  do{
   const q=new URLSearchParams({q:"trashed = false and appProperties has { key='aplicativo' and value='"+marker+"' }",fields:'nextPageToken,files(id,name,createdTime,appProperties)',pageSize:'1000'});
   if(next)q.set('pageToken',next);
   const result=await request(api+'/files?'+q);all.push(...(result.files||[]));next=result.nextPageToken||'';
   if(all.length>10000)throw Error('Histórico muito grande. Nenhuma alteração efetuada.');
  }while(next);
  // Preserve the list for separate recovery even when the chain branches.
  head=pfVersionHead(all);
  versions=all.sort((a,b)=>String(b.createdTime).localeCompare(String(a.createdTime))||b.id.localeCompare(a.id));
  refresh();
  if(all.length&&!head&&!allowConflict)throw Error('Conflito entre versões no Drive. Cópias preservadas; envie ou restaure apenas após revisão. Você pode baixar as versões separadamente.');
  return head;
 }
 function validate(raw){
  pfValidateBackup(raw);
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Estado inválido.');
  for(const k of Object.keys(defaultState)){
   const d=defaultState[k],v=raw[k];
   if(Array.isArray(d)&&!Array.isArray(v))throw Error('Campo inválido: '+k);
   if(d&&!Array.isArray(d)&&typeof d==='object'&&(!v||typeof v!=='object'||Array.isArray(v)))throw Error('Campo inválido: '+k);
  }
  return raw;
 }
 function safeState(raw){
  const copy=clone(validate(raw));
  // Keep old integration settings locally; do not upload endpoint URLs or activate legacy connections.
  copy.settings.driveUrl='';copy.settings.barracaUrl='';copy.settings.driveEnabled=false;copy.settings.driveAutoSync=false;copy.settings.barracaEnabled=false;copy.settings.businessAutoSync=false;
  return copy;
 }
 async function read(f){
  const data=await request(api+'/files/'+encodeURIComponent(f.id)+'?alt=media');
  if(data?.formato!==marker||data.ficticio!==false||data.parent!==f.appProperties.parent||data.nonce!==f.appProperties.nonce)throw Error('Cópia incompatível.');
  return safeState(pfValidateBackup(data.state));
 }
 function connect(quiet=false){
  if(busy||stale||pfLoadError||navigator.onLine===false)return;
  if(quiet&&(!localStorage.getItem(accountKey)||localStorage.getItem(reconnectKey)==='off'))return;
  if(!quiet)localStorage.setItem(reconnectKey,'on');
  if(location.origin!==origin)return say('Use exclusivamente '+origin);
  if(!window.google?.accounts?.oauth2){say('Autorização Google ainda não carregada. Clique em Conectar ao Google novamente.');if(!quiet)alert(msg);return;}
  quietTried=true;stopAuto();token=null;account='';verified=false;connecting=true;busy=true;const generation=++attempt;let timeout=0;
  const failed=t=>{if(generation!==attempt)return;clearTimeout(timeout);++attempt;token=null;expires=0;account='';verified=false;connecting=false;stopAuto();say(quiet?'Conexão automática não disponível. Clique em Conectar ao Google.':t);finish();if(!quiet)alert(msg)};
  say(quiet?'Tentando reconectar ao Google...':'Autorize sua conta Google.');
  if(quiet)timeout=setTimeout(()=>failed('Tempo de autorização excedido.'),15000);
  try{
   google.accounts.oauth2.initTokenClient({client_id:clientId,scope,include_granted_scopes:false,
    callback:async r=>{
     if(generation!==attempt)return;clearTimeout(timeout);
     try{
      if(r.error||!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,scope))throw Error('Autorização não concluída.');
      token=r.access_token;expires=Date.now()+Number(r.expires_in||3600)*1000-30000;clearTimeout(expiryTimer);expiryTimer=setTimeout(()=>{stopAuto();refresh()},Math.max(0,expires-Date.now()+50));
      const about=await request(api+'/about?fields=user(permissionId,emailAddress)');
      account=about.user?.permissionId||'';const email=about.user?.emailAddress||'';
      if(!account||!email)throw Error('Conta Google não identificada.');
      const pinned=localStorage.getItem(accountKey);
      if(pinned&&pinned!==account)throw Error('Conta diferente da vinculada neste navegador. Desconecte e use a conta original.');
      if(!pinned){if(quiet||!confirm('Vincular este ambiente financeiro à conta '+email+'? Confirme que é sua conta pessoal correta.'))throw Error('Vinculação cancelada.');localStorage.setItem(accountKey,account);}
      const h=await list(true);
      verified=true;quietTried=false;
      say(h?'Conectado. Conferindo sincronização.':versions.length?'Conflito detectado. Baixe as versões para revisão; envio e restauração bloqueados.':'Conectado. Ainda não há versões financeiras.');
      if(autoWanted())await resumeAuto(h);
     }catch(e){failed('Falha na conexão: '+e.message)}finally{if(generation===attempt){connecting=false;finish()}}
    },error_callback:e=>failed('Falha na autorização: '+(e.type||'pop-up')+'. Tente novamente.')
   }).requestAccessToken({prompt:quiet?'none':'select_account'});
  }catch(e){failed('Falha ao iniciar autorização: '+e.message)}
 }
 async function send(automatic=false){
  if(busy||!authorized()||!account||stale||(automatic&&!auto))return;
  if(!automatic&&!confirm('Criar uma cópia de TODOS os dados financeiros reais deste aparelho no Google Drive da conta vinculada? O arquivo será privado por padrão e versões anteriores não serão substituídas.')){say('Envio cancelado. Nenhum arquivo foi alterado.');return;}
  busy=true;say('Conferindo versões e alterações...');
  try{
   const raw=current(),digest=await hash(raw),data=safeState(JSON.parse(raw)),b=base(),h=await list();
   if(h&&(!b||b.account!==account||b.id!==h.id))throw Error('O Drive tem uma versão diferente. Exporte seus dados locais e carregue a versão atual antes de enviar.');
   if(!h&&b?.account===account&&b.id)throw Error('Histórico remoto desapareceu. Envio interrompido.');
   if(!h&&(pfPersisted===null||!Object.keys(defaultState).some(k=>Array.isArray(defaultState[k])&&data[k].length)&&!data.profile.name&&!data.profile.income))throw Error('Não há registros locais para iniciar o histórico. Importe seu backup original no computador primeiro.');
   if(automatic&&(!b||b.account!==account||!h||b.id!==h.id))throw Error('Envio automático exige uma versão previamente sincronizada.');
   if(h&&b.hash===digest){say('Sem alterações desde a última sincronização.');if(!automatic&&autoWanted()){autoHeld=false;await resumeAuto(h);}if(!automatic)alert(msg);return}
   if(!localUnchanged(raw)||(automatic&&pfPersisted!==raw))throw Error('Os dados locais mudaram ou não foram salvos. Exporte uma cópia e confira antes de enviar.');
   if(automatic&&!auto)return;
   const parent=h?.id||'root',nonce=crypto.randomUUID();
   const payload={formato:marker,ficticio:false,nonce,parent,state:data};
   const name='PF-SNAPSHOT-REAL-'+nonce+'.json',boundary='pf_'+nonce;
   const meta={name,mimeType:'application/json',appProperties:{aplicativo:marker,parent,nonce}};
   const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(meta),'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n',JSON.stringify(payload),'\r\n--'+boundary+'--\r\n'],{type:'multipart/related; boundary='+boundary});
   if(body.size>5*1024*1024)throw Error('Cópia maior que 5 MB. Exporte o JSON local; esta versão não envia arquivos grandes.');
   const f=await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,appProperties',{method:'POST',headers:{'Content-Type':body.type},body});
   if(!f.id||f.name!==name)throw Error('Criação não confirmada.');
   const checked=await read(f);
   if(JSON.stringify(checked)!==JSON.stringify(data))throw Error('Conteúdo da versão não confirmado.');
   const latest=await list();if(latest?.id!==f.id)throw Error('Outra versão apareceu. Cópias preservadas; envio interrompido.');
   setBase(f.id,digest);
   say('Nova versão financeira salva e conferida no Drive.'+(current()!==raw?' Há alterações locais posteriores.':''));if(!automatic&&autoWanted()){autoHeld=false;await resumeAuto(latest);}if(!automatic)alert(msg);
  }catch(e){stopAuto();say('Envio bloqueado: '+e.message);if(!automatic)alert(msg)}finally{finish()}
 }
 function schedule(){
  if(!auto||!isConnected()||busy)return;
  clearTimeout(timer);timer=setTimeout(()=>send(true),12000);
 }
 function changed(){if(auto){say('Alterações salvas no aparelho. Backup pendente.');schedule()}}
 function pauseOnError(){autoHeld=true;stopAuto();say('Falha no salvamento local. Sincronização pausada. Exporte uma cópia.');}
 async function history(){
  if(busy||!authorized()||!account||stale)return;
  busy=true;say('Consultando versões...');
  try{await list(true);if(versions.length&&!head){stopAuto();say('Conflito detectado. Baixe as versões separadamente para revisão.')}else say(versions.length+' versão(ões) financeira(s) disponíveis. Nenhuma informação local foi modificada.')}
  catch(e){stopAuto();say(e.message)}finally{finish()}
 }
 async function receive(older=false){
  if(busy){alert('Há uma operação em andamento.');return}if(!authorized()||!account||stale){alert('Não foi possível iniciar a recuperação. Reconecte ao Google ou recarregue a página.');return}
  const selected=el('pfCloudVersions')?.value;stopAuto();busy=true;say('Conferindo versão e backup local...');
  try{
   const raw=current(),h=await list();
   if(!h)throw Error('Nenhuma versão financeira encontrada nesta conta Google. Confira se é a mesma conta usada no computador.');
   const f=older?versions.find(x=>x.id===selected):h;
   if(!f)throw Error('Selecione uma versão.');
   const data=await read(f),latest=await list();
   if(latest?.id!==h.id||!localUnchanged(raw))throw Error('Dados alterados durante a leitura. Tente novamente.');
   if(!confirm('Restaurar esta versão financeira neste aparelho? Os dados locais atuais serão guardados em uma cópia de recuperação. O Drive não será alterado.')){say('Restauração cancelada.');return}
   // Persist backup before replacing state. If quota fails, stop without replacing.
   localStorage.setItem(backupKey,raw);if(localStorage.getItem(backupKey)!==raw)throw Error('Backup anterior não confirmado.');
   const next=pfValidateBackup(data),nextRaw=JSON.stringify(next),digest=await hash(nextRaw);
   if(!localUnchanged(raw))throw Error('Dados locais alterados durante o preparo. Tente novamente.');
   const previousBase=localStorage.getItem(baseKey);
   // Persist the compact base first, roll back metadata if the local replacement fails.
   setBase(h.id,f.id===h.id?digest:'');
   try{pfWriteLocal(next)}catch(e){if(previousBase===null)localStorage.removeItem(baseKey);else localStorage.setItem(baseKey,previousBase);throw e}
   state=next;
   render();say('Versão financeira restaurada. Backup local anterior preservado.'+(f.id===h.id?'':' Versão histórica carregada; envie manualmente se quiser criar uma nova versão.'));if(f.id===h.id&&autoWanted()){autoHeld=false;await resumeAuto(h);}else autoHeld=true;alert(msg+' Confira seus registros no menu Início.');
  }catch(e){say('Restauração bloqueada: '+e.message);alert(msg)}finally{finish()}
 }
 const editing=()=>pfOpenDraft||!!el('modalBackdrop')&&!el('modalBackdrop').classList.contains('hidden');
 const maySync=()=>autoWanted()&&!autoHeld&&isConnected();
 async function resumeAuto(h,allowPending=false){
  if(!maySync())return false;
  const raw=current(),baseRaw=localStorage.getItem(baseKey),b=base();
  const stillLocal=()=>localUnchanged(raw)&&localStorage.getItem(baseKey)===baseRaw&&maySync();
  try{
   if(!h)throw Error(versions.length?'Há versões concorrentes no Drive. Nenhuma cópia foi substituída.':'Crie a primeira cópia no Drive para sincronizar outros aparelhos.');
   const cleanDisk=pfPersisted===raw,pristine=pfPersisted===null&&raw===JSON.stringify(defaultState);
   if(!stillLocal()||(!cleanDisk&&!pristine))throw Error('Registros locais não conferidos. Nenhuma cópia foi substituída.');
   if(!b&&!pristine)throw Error('Este aparelho tem dados sem uma versão de referência. Nenhuma cópia foi substituída.');
   if(b&&(b.account!==account||!b.id||!b.hash||!versions.some(f=>f.id===b.id)))throw Error('Referência anterior não confirmada. Nenhuma cópia foi substituída.');
   const changed=b&&b.hash!==await hash(raw);
   if(!stillLocal())throw Error('Os dados mudaram durante a conferência. Tentaremos novamente.');
   if(b?.id===h.id){
    if(changed&&!allowPending)throw Error('Há alterações locais pendentes. Nenhuma cópia foi substituída.');
    auto=true;
    if(!allowPending)say('Sincronização automática ativa neste aparelho.');
    return true;
   }
   if(changed)throw Error('Outro aparelho enviou uma versão e este também tem alterações. As duas cópias foram preservadas.');
   if(editing())return false;
   const next=await read(h);
   const old=JSON.parse(raw);
   // Legacy connector addresses were never sent to Drive; preserve the local copy, disabled.
   for(const key of ['driveUrl','barracaUrl','lastDriveSync'])next.settings[key]=old.settings[key];
   const digest=await hash(JSON.stringify(next));
   const latest=await list();
   if(latest?.id!==h.id||!stillLocal())throw Error('A versão mudou durante a consulta. Tentaremos novamente.');
   if(editing())return false;
   if(!pristine){
    localStorage.setItem(autoBackupKey,raw);
    if(localStorage.getItem(autoBackupKey)!==raw)throw Error('Cópia de recuperação não confirmada.');
   }
   setBase(h.id,digest);
   try{pfWriteLocal(next)}catch(e){if(baseRaw===null)localStorage.removeItem(baseKey);else localStorage.setItem(baseKey,baseRaw);throw e}
   state=next;auto=true;render();
   say('Recebido de outro aparelho em '+new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})+' (Brasília).');
   return true;
  }catch(e){stopAuto();say('Sincronização pausada: '+e.message);return false}
 }
 async function poll(){
  if(busy||document.hidden||!maySync())return;
  const wasActive=auto;
  busy=true;
  try{await resumeAuto(await list(true),wasActive)}
  catch(e){if(!authorized())stopAuto();say('Não foi possível consultar o Drive. A sincronização será tentada novamente.')}
  finally{finish()}
 }
 async function toggleAuto(){
  if(busy||!isConnected())return;
  if(auto){localStorage.setItem(autoPrefKey,'off');stopAuto();say('Sincronização automática desativada por você.');return}
  localStorage.setItem(autoPrefKey,'on');autoHeld=false;busy=true;say('Conferindo a versão de referência...');
  try{await resumeAuto(await list());}catch(e){stopAuto();say('Ativação bloqueada: '+e.message)}finally{finish()}
 }
 // Reuse the in-memory session first. Ask Google quietly at most once per
 // disconnected stretch, only for an already linked account. No token is persisted.
 function reconnectReady(){
  if(busy||stale||pfLoadError||document.hidden||navigator.onLine===false||authorized()||
     quietTried||location.origin!==origin||!localStorage.getItem(accountKey)||localStorage.getItem(reconnectKey)==='off')return;
  if(window.google?.accounts?.oauth2)connect(true);
 }
 function resumeSession(){
  refresh();
  if(authorized()){void poll();return;}
  reconnectReady();
 }
 function startup(){
  if(!watching){
   watching=true;setInterval(()=>void poll(),60000);
   window.addEventListener('pageshow',resumeSession);
   window.addEventListener('focus',resumeSession);
   const gis=document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
   gis?.addEventListener('load',reconnectReady,{once:true});
   gis?.addEventListener('error',()=>{if(!authorized()&&!busy&&localStorage.getItem(accountKey)&&localStorage.getItem(reconnectKey)!=='off')say('O Google não carregou. Seus dados locais foram mantidos.');},{once:true});
  }
  resumeSession();
 }
 async function exportVersion(){
  if(busy||!authorized()||!account||stale)return;
  const selected=el('pfCloudVersions')?.value;busy=true;say('Preparando cópia selecionada...');
  try{await list(true);const f=versions.find(x=>x.id===selected);if(!f)throw Error('Selecione uma versão disponível.');
   const data=await read(f);pfDownloadJson(JSON.stringify(data,null,2),'personal-financeiro-real-versao-'+f.id.slice(-8)+'.json');say('Versão baixada sem alterar os dados locais ou o Drive.');
  }catch(e){say('Falha: '+e.message)}finally{finish()}
 }
 function downloadBackup(automatic=false){
  const raw=automatic?localStorage.getItem(autoBackupKey):localStorage.getItem(backupKey)??localStorage.getItem(autoBackupKey);if(!raw){say('Ainda não há backup de recuperação neste navegador.');return}
  const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=automatic?'personal-financeiro-real-antes-sincronizacao.json':'personal-financeiro-real-antes-restauracao.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 function disconnect(){if(busy)return;localStorage.setItem(reconnectKey,'off');++attempt;stopAuto();clearTimeout(expiryTimer);token=null;expires=0;account='';verified=false;say('Sessão encerrada. Nenhum arquivo foi excluído.')}
 window.addEventListener('storage',e=>{if(e.key===KEY||e.key===baseKey||e.key===accountKey||e.key===null){stale=true;stopAuto();say('Outra aba alterou os dados. Recarregue esta página antes de sincronizar.')}});
 window.addEventListener('offline',()=>{clearTimeout(timer);say('Sem internet. Dados locais preservados; a consulta será retomada ao voltar.');});
 window.addEventListener('online',resumeSession);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)resumeSession();});
 function pauseForImport(){if(busy||stale)throw Error('Aguarde a sincronização ou recarregue a página se outra aba alterou os dados.');autoHeld=true;stopAuto();say('Sincronização pausada após restauração ou redefinição local.');}
 return {connect,send,receive,history,toggleAuto,downloadBackup,disconnect,refresh,changed,pauseForImport,exportVersion,pauseOnError,isConnected,startup};
})();
render();
pfSiaRelay.start();
pfCloud.startup();
if(typeof pfQuickExpense!=='undefined')pfQuickExpense.mount({
 read:()=>state.transactions,
 category:description=>{
  const plain=pfBpText(description),hint=/\b(?:MERCADO|MERCADINHO|HORTIFRUTI|ACOUGUE)\b/.test(plain)?'Supermercado'
   :/\b(?:PADARIA|CAFE|ALMOCO|JANTAR|PIZZA)\b/.test(plain)?'Alimentação'
   :/\b(?:UBER|ONIBUS|METRO|GASOLINA|COMBUSTIVEL)\b/.test(plain)?'Transporte':'';
  return categoryFor(description,hint);
 },
 format:money,
 async readFile(file){
  if(!file.size||file.size>10*1024*1024)throw Error('Arquivo vazio ou maior que 10 MB.');
  const kind=await pfSmartKind(file);
  if(kind==='ofx'||kind.startsWith('csv-'))return {bank:await parseBankFile(file,kind)};
  if(kind==='pdf'||kind==='image'){
   const lines=await (kind==='pdf'?extractPdfLines(file):extractImage(file));
   if(pfIsBP(lines))return {bank:await parseBankFile(file,kind,lines)};
   if(kind==='pdf'&&typeof pfAccountStatement!=='undefined'&&pfAccountStatement.isBBPdf(lines))return {bank:await parseBankFile(file,kind,lines)};
   const doc=pfBankPdfKind(lines);
   if(doc==='ourocard'&&kind==='pdf'){
    let bank;
    try{bank=await parseBankFile(file,kind,lines)}
    catch(e){if(/^(?:Os lançamentos não conferem|Não encontrei a tabela)/.test(e.message))return {notice:e.message};throw e;}
    if(bank.transactions?.length)return {bank};
    return {notice:'Este PDF é do BB/Ourocard, mas não consegui separar os lançamentos neste modelo. Tente o CSV ou OFX do cartão. Nada foi lançado.'};
   }
   if(doc)return {notice:'Este anexo parece uma fatura ou extrato, não uma nota de compra. Se for extrato da conta, não importe como gasto do cartão. Para a fatura, use o PDF Ourocard, CSV ou OFX do cartão. Nada foi lançado.'};
   return {lines,isPdf:kind==='pdf'};
  }
  throw Error('Anexe um PDF, CSV, OFX, JPEG ou PNG.');
 },
 reviewFile(parsed,file){
  if(!parsed.statement&&!parsed.payroll&&!parsed.transactions?.length&&!parsed.documentLines)throw Error('Nenhuma movimentação reconhecida.');
  if(parsed.transactions?.length>2000)throw Error('Arquivo com mais de 2.000 lançamentos.');
  $('#pfQuickDialog').close();
  if(parsed.statement)pfReviewAccountStatement(parsed.statement);
  else if(parsed.payroll)pfReviewBP(parsed.payroll);
  else if(parsed.documentLines)pfReviewDocument(parsed.documentLines,file);
  else reviewImport(parsed,file);
  requestAnimationFrame(()=>{if(!$('#modalBackdrop').classList.contains('hidden'))$('#modal').querySelector('button')?.focus();});
 },
 insert:row=>{
  const next={...state,transactions:[...state.transactions,row]};
  pfWriteLocal(next);state=next;pfCloud.changed();render();
 },
 undo:id=>{
  if(!state.transactions.some(x=>x.id===id&&x.source==='Chat do Personal'&&!x.quickCancelledAt))throw Error('O lançamento não está disponível para desfazer.');
  const next={...state,transactions:state.transactions.map(x=>x.id===id&&x.source==='Chat do Personal'
   ?{...x,countAsExpense:false,quickCancelledAt:new Date().toISOString()}:x)};
  pfWriteLocal(next);state=next;pfCloud.changed();render();
 }
});

