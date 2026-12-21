import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../real/index.html',import.meta.url),'utf8');
const js=readFileSync(new URL('../real/app-v17.js',import.meta.url),'utf8');
const sw=readFileSync(new URL('../real/sw.js',import.meta.url),'utf8');
for(const id of ['pfActions','pfAddFile','pfSmartFile','importFile','pfGoogleHome'])assert.equal([...html.matchAll(new RegExp('id="'+id+'"','g'))].length,1);
assert.match(html,/accept="\.json,\.pdf,\.csv,\.ofx,\.txt/);
assert.match(html,/app-v17\.js/);assert.match(sw,/pf-real-shell-v42-extrato-nas-visoes/);
const start=js.indexOf('async function pfSmartKind('),end=js.indexOf("$('#pfAddFile').onclick=",start);
assert.ok(start>=0&&end>start);
const calls=[],ctx={TextDecoder,toast:message=>calls.push(['message',message]),importLocalBackup:async f=>calls.push(['backup',f.name]),handleBankImport:async(f,kind)=>calls.push(['bank',f.name,kind]),render:()=>calls.push(['render']),page:'home'};
vm.runInNewContext(js.slice(start,end),ctx);
const file=(name,body)=>Object.assign(new Blob([body]),{name});
const examples=[
 ['fatura.txt','%PDF-1.7\n','pdf'],
 ['extrato.pdf','Data;Descrição;Valor\n2026-12-01;Teste;10,00','csv-semicolon'],
 ['extrato.txt','Date,Description,Amount\n2026-12-01,Teste,10','csv-comma'],
 ['extrato.csv','OFXHEADER:100\n<OFX><BANKMSGSRSV1>','ofx'],
 ['extrato.txt','<?xml version="1.0"?><OFX>','ofx']
];
for(const [name,body,kind] of examples){await ctx.pfSmartImport(file(name,body));assert.deepEqual(calls.at(-1),['bank',name,kind]);}
assert.equal(ctx.page,'importer');
await ctx.pfSmartImport(file('backup.txt','{"profile":{},"incomeSources":[]}'));assert.deepEqual(calls.at(-1),['backup','backup.txt']);
await ctx.pfSmartImport(file('falso.pdf','texto qualquer'));assert.equal(calls.at(-1)[0],'message');
await ctx.pfSmartImport(file('falso.csv','nome;cidade\nA;B'));assert.equal(calls.at(-1)[0],'message');
assert.match(js,/if\(pfIsBP\(lines\)\)/);
assert.match(js,/pfValidateBackup\(parsed\)/);
assert.match(js,/pfBeforeReplace\(raw\)/);
const parserStart=js.indexOf('function pfBankPdfKind('),parserEnd=js.indexOf('function reviewImport(',parserStart);
assert.ok(parserStart>=0&&parserEnd>parserStart);
ctx.parseOFX=()=>['ofx'];ctx.parseDelimited=(text,sep)=>[sep];ctx.extractPdfLines=async()=>['BP'];ctx.pfIsBP=()=>true;ctx.pfParseBP=()=>({test:true});
vm.runInNewContext(js.slice(parserStart,parserEnd),ctx);
assert.equal((await ctx.parseBankFile(file('extrato.pdf',examples[1][1]))).transactions[0],';');
assert.equal((await ctx.parseBankFile(file('extrato.txt',examples[2][1]))).transactions[0],',');
assert.equal((await ctx.parseBankFile(file('extrato.csv',examples[3][1]))).transactions[0],'ofx');
assert.equal((await ctx.parseBankFile(file('contracheque.txt','%PDF-1.7\n'))).payroll.test,true);
await assert.rejects(()=>ctx.parseBankFile(file('falso.pdf','texto qualquer')),/Formato não suportado/);
console.log('SIA: assinatura real, documentos renomeados, roteamento aos leitores e rejeição de conteúdo incompatível aprovados.');

for(const bytes of [[255,216,255,0],[137,80,78,71,13,10,26,10]]){
 const photo=file('imagem.txt',new Uint8Array(bytes));assert.equal(await ctx.pfSmartKind(photo),'image');
 await ctx.pfSmartImport(photo);assert.deepEqual(calls.at(-1),['bank','imagem.txt','image']);
}
ctx.pfIsBP=()=>false;ctx.pfBpText=v=>v.toUpperCase();ctx.extractImage=async()=>['COMPROVANTE FICTICIO','TOTAL 92,00'];
ctx.parseBBPdf=()=>{throw Error('Documento genérico não é fatura');};
const generic=await ctx.parseBankFile(file('imagem.png',new Uint8Array([137,80,78,71,13,10,26,10])),'image');
assert.deepEqual([...generic.documentLines],['COMPROVANTE FICTICIO','TOTAL 92,00']);assert.equal(generic.transactions.length,0);
ctx.extractPdfLines=async()=>['COMPROVANTE FICTICIO','TOTAL 92,00'];
assert.equal((await ctx.parseBankFile(file('doc.pdf','%PDF-1.4'),'pdf')).transactions.length,0);
console.log('OCR: assinatura JPEG/PNG e documentos genéricos não tratados como faturas.');

{
 const start=js.indexOf('function pfImportPlan('),end=js.indexOf('function reviewImport(',start);
 const signatures=js.slice(js.indexOf('function txSig('),js.indexOf('function parseDelimited('));
 const context={normalizeDesc:s=>String(s||'').replace(/\s+/g,' ').trim(),clone:x=>JSON.parse(JSON.stringify(x)),merchantKey:x=>x.toUpperCase(),TX_CATEGORIES:['Outros','Alimentação']};
 vm.runInNewContext(signatures+'\n'+js.slice(start,end),context);
 const tx={date:'2026-12-15',month:'2026-12',description:'Compra fictícia',source:'CSV',value:25,category:'Outros',kind:'purchase',countAsExpense:true};
 const existing={transactions:[{...tx,id:'old'}],categoryRules:[],importHistory:[]};
 const before=JSON.stringify(existing);
 const plan=context.pfImportPlan([tx,{...tx},{...tx,source:'OFX'},{...tx,description:'Outra compra'}],existing.transactions);
 assert.deepEqual(Array.from(plan,x=>x.status),['same','new','other','new']);
 assert.deepEqual(Array.from(plan,x=>x.selected),[false,true,false,true]);
 assert.deepEqual(Array.from(context.pfImportPlan([tx,tx],[]),x=>x.status),['new','new']);
 let id=0;const next=context.pfApplyImport(existing,plan,[{index:1,category:'Alimentação'},{index:3,category:'Outros'}],'ficticio.csv','CSV','batch','2026-12-17T12:00:00Z',()=>String(++id));
 assert.equal(next.transactions.length,3);assert.equal(next.transactions[0].id,'old');assert.equal(next.categoryRules.length,1);assert.equal(next.categoryRules[0].category,'Alimentação');
 assert.equal(next.importHistory[0].duplicates,2);assert.equal(next.importHistory[0].imported,2);assert.equal(JSON.stringify(existing),before);
 assert.throws(()=>context.pfApplyImport(existing,plan,[],'x','CSV','b','t',()=> '1'),/Selecione/);
 assert.throws(()=>context.pfApplyImport(existing,plan,[{index:1,category:'Outros'},{index:1,category:'Outros'}],'x','CSV','b','t',()=> '1'),/Seleção inválida/);
 assert.throws(()=>context.pfApplyImport(existing,plan,[{index:0,category:'Inválida'}],'x','CSV','b','t',()=> '1'),/Seleção inválida/);
 const repeat=context.pfImportPlan([tx,tx],next.transactions);assert.deepEqual(Array.from(repeat,x=>x.selected),[false,false]);
 assert.match(js,/pfBeforeReplace\(before\);pfWriteLocal\(next\);state=next;closeModal\(\);page='importer'/);
 assert.match(js,/Confirma que os selecionados são movimentos distintos/);
 assert.match(js,/class="import-preview" style="white-space:pre-wrap;overflow:auto"/);
 console.log('Importação: coincidências por ocorrência, outras fontes, seleção explícita, aprendizado somente da correção e preservação dos dados anteriores.');
}

{
 const start=js.indexOf('function pfDisplayDate('),end=js.indexOf('function txKindLabel(',start);
 const normalize=js.slice(js.indexOf('function pfBpText('),js.indexOf('function pfBpEscape('));
 const context={state:{categoryRules:[]}};
 vm.runInNewContext(normalize+'\n'+js.slice(start,end),context);
 assert.equal(context.pfDisplayDate('2026-12-17'),'17/12/2026');
 assert.equal(context.pfDisplayMonth('2026-12'),'12/2026');
 assert.equal(context.pfDisplayDate(null),'');
 assert.equal(context.isoFromDMY('17/12/2026'),'2026-12-17');
 assert.equal(context.categoryFor('Condomínio Edifício'),'Moradia');
 assert.equal(context.categoryFor('Colégio fictício'),'Educação');
 assert.equal(context.categoryFor('Comércio fictício','Restaurantes'),'Alimentação');
 assert.equal(context.categoryFor('Comércio fictício','Outros lançamentos'),'Outros');
 context.state.categoryRules=[{key:context.merchantKey('COMERCIO FICTICIO'),category:'Barraca/Negócio'}];
 assert.equal(context.categoryFor('COMERCIO FICTICIO 123','Restaurantes'),'Barraca/Negócio');
 assert.equal(context.categoryFor('COMERCIO FICTICIO OUTRO'),'Outros');
 context.state.categoryRules.push({key:'COMERCIO FICTICIO',category:'Compras'});
 assert.equal(context.categoryFor('COMERCIO FICTICIO'),'Outros');
 context.state.categoryRules=[{key:'COMERCIO FICTICIO',category:'Inválida'}];
 assert.equal(context.categoryFor('COMERCIO FICTICIO'),'Outros');
 assert.match(js,/pfBpEscape\(pfDisplayMonth\(b.month\)\)/);
 assert.match(js,/data-action="bp-show:'\+pfBpEscape\(b.month\)/);
 assert.match(js,/pfBpEscape\(pfDisplayDate\(x.date\)\)/);
 console.log('Datas e categorias: formato brasileiro, valores internos preservados, regras aprendidas aplicadas por correspondência exata, conflitos e categorias inválidas ignorados.');
}

{
 const a=js.indexOf('function pfValidateCentral('),b=js.indexOf('function pfCentralDetails(',a);
 assert.ok(a>=0&&b>a);
 const c={clone:x=>JSON.parse(JSON.stringify(x))};
 vm.runInNewContext(js.slice(a,b),c);
 const summary={format:'central-personal-summary-v1',month:'2026-12',exportedAt:'2026-12-17T12:00:00.000Z',sales:100000,labor:5000,expenses:3000,cmv:null,purchases:40000,operatingResult:null};
 const original={incomeSources:[{id:'ficticio',expected:100}],incomeEntries:[{id:'recebimento',value:100}],transactions:[{id:'despesa',value:50}],settings:{example:true},centralSummaries:[]};
 const before=JSON.stringify(original),next=c.pfApplyCentral(original,summary);
 assert.equal(next.centralSummaries.length,1);
 assert.equal(next.centralSummaries[0].operatingResult,null);
 for(const k of ['incomeSources','incomeEntries','transactions','settings'])assert.equal(JSON.stringify(next[k]),JSON.stringify(original[k]));
 assert.equal(JSON.stringify(original),before);
 assert.throws(()=>c.pfApplyCentral(next,summary),/já importado/);
 assert.throws(()=>c.pfApplyCentral(next,{...summary,purchases:1}),/conflitantes/);
 assert.throws(()=>c.pfApplyCentral(next,{...summary,exportedAt:'2026-12-16T12:00:00.000Z'}),/mais recente/);
 assert.throws(()=>c.pfValidateCentral({...summary,operatingResult:92000}),/sem cobertura/);
 assert.throws(()=>c.pfValidateCentral({...summary,cmv:20000,operatingResult:92000}),/não confere/);
 assert.throws(()=>c.pfValidateCentral({...summary,purchases:-1}),/inválidos/);
 assert.throws(()=>c.pfValidateCentral({...summary,extra:true}),/inválido/);
 const newer=c.pfApplyCentral(next,{...summary,exportedAt:'2026-12-18T12:00:00.000Z',cmv:20000,operatingResult:72000});
 assert.equal(newer.centralSummaries.length,1);assert.equal(newer.centralSummaries[0].operatingResult,72000);
 ctx.pfReviewCentral=x=>calls.push(['central',x.month]);
 const doc=file('resumo.json',JSON.stringify(summary));
 assert.equal(await ctx.pfSmartKind(doc),'central');
 await ctx.pfSmartImport(doc);assert.deepEqual(calls.at(-1),['central','2026-12']);
 console.log('Resumo Central: importação separada da renda, cobertura desconhecida, proteção contra versões antigas e validação dos totais.');
}

{
 const start=js.indexOf('function pfVersionHead('),end=js.indexOf('const pfCloud=(()=>',start);
 assert.ok(start>=0&&end>start);
 const c={};vm.runInNewContext(js.slice(start,end),c);
 const node=(id,parent)=>({id,name:'PF-SNAPSHOT-REAL-'+id+'.json',createdTime:'2026-12-17T12:00:00Z',appProperties:{aplicativo:'pf-real-snapshot-v1',parent,nonce:id}});
 const a=node('a','root'),b=node('b','a'),d=node('d','b');
 assert.equal(c.pfVersionHead([]),null);
 assert.equal(c.pfVersionHead([d,a,b]).id,'d');
 assert.equal(c.pfVersionHead([a,b,node('c','a')]),null);
 assert.equal(c.pfVersionHead([a,node('c','root')]),null);
 assert.equal(c.pfVersionHead([a,b,node('c','e'),node('e','c')]),null);
 assert.equal(c.pfVersionHead([node('c','e'),node('e','c')]),null);
 assert.throws(()=>c.pfVersionHead([a,node('c','missing')]),/incompleto/);
 assert.throws(()=>c.pfVersionHead([a,a]),/incompatível/);
 assert.throws(()=>c.pfVersionHead([node('root','root')]),/incompatível/);
 assert.throws(()=>c.pfVersionHead([{...a,appProperties:{...a.appProperties,nonce:''}}]),/incompatível/);
 assert.match(js,/head=pfVersionHead\(all\)/);
 const write=js.slice(js.indexOf('function pfWriteLocal('),js.indexOf('function pfBeforeReplace('));
 let stored='old',ignore=false;
 const local={KEY:'test',pfLoadError:false,pfPersisted:'old',localStorage:{getItem:()=>stored,setItem:(k,v)=>{if(!ignore)stored=v}}};
 vm.runInNewContext(write,local);
 local.pfWriteLocal({synthetic:true});
 assert.equal(stored,'{"synthetic":true}');assert.equal(local.pfPersisted,stored);
 ignore=true;assert.throws(()=>local.pfWriteLocal({synthetic:false}),/não confirmado/);
 assert.equal(local.pfPersisted,stored);
 stored='changed';assert.throws(()=>local.pfWriteLocal({}),/Outra aba/);
 console.log('Sincronização: cadeia única, bifurcações, ciclos, raízes e versões incompletas; confirmação local e proteção contra alterações externas.');
}

{
 const a=js.indexOf('function pfWriteLocal('),b=js.indexOf('function pfBeforeReplace(',a);
 const raw=JSON.stringify({incomeSources:[{id:'ficticio',expected:100}],profile:{name:'Teste'},transactions:[]});
 const normalized={...JSON.parse(raw),centralSummaries:[]};
 const values=new Map([['test',raw],['test.cloudBase','reference-ficticia']]);
 const c={KEY:'test',pfLoadError:false,pfPersisted:raw,state:normalized,localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)},pfValidateBackup:x=>({...x,centralSummaries:x.centralSummaries||[]})};
 vm.runInNewContext(js.slice(a,b),c);
 assert.equal(c.pfLocalCheck().status,'format');
 assert.equal(values.get('test'),raw);
 c.pfSaveLocalFormat();
 assert.equal(values.get('test.beforeLocalFormat'),raw);
 assert.equal(values.get('test'),JSON.stringify(normalized));
 assert.equal(values.get('test.cloudBase'),'reference-ficticia');
 assert.equal(c.pfLocalCheck().status,'ready');
 assert.throws(()=>c.pfSaveLocalFormat(),/conferido/);
 values.set('test',raw);c.pfPersisted=raw;c.state={...normalized,transactions:[{id:'new'}]};
 assert.equal(c.pfLocalCheck().status,'different');
 assert.throws(()=>c.pfSaveLocalFormat(),/diferenças/);
 c.state=normalized;values.set('test.beforeLocalFormat','older-original');
 assert.throws(()=>c.pfSaveLocalFormat(),/cópia de formato anterior/);
 assert.equal(values.get('test'),raw);
 values.set('test','other');assert.equal(c.pfLocalCheck().status,'changed');
 values.delete('test');c.pfPersisted=null;assert.equal(c.pfLocalCheck().status,'empty');
 c.pfLoadError=true;assert.equal(c.pfLocalCheck().status,'blocked');
 assert.match(js,/data-action="pf-local-format"/);
 assert.match(js,/const changed=b&&b.hash!==await hash\(raw\)/);
 assert.match(js,/if\(changed&&!allowPending\)throw Error/);
 console.log('Conferência local: adaptação de formato com cópia original, divergências bloqueadas, referência remota intacta.');
}

{
 const start=js.indexOf("const pfCentralOrigin="),end=js.indexOf("function pfOpenCentral(",start);
 assert.ok(start>=0&&end>start);
 const c={};vm.runInNewContext(js.slice(start,end),c);
 const target={},nonce='a'.repeat(32),request={window:target,nonce,until:1000};
 const event={origin:'https://central-financeira-5oc.pages.dev',source:target,data:{type:'central-personal-summary-transfer-v1',nonce,summary:{}}};
 assert.equal(c.pfCentralMatches(event,request,1000),true);
 assert.equal(c.pfCentralMatches(event,request,1001),false);
 assert.equal(c.pfCentralMatches(event,null,0),false);
 assert.equal(c.pfCentralMatches({...event,origin:'https://other.example'},request,0),false);
 assert.equal(c.pfCentralMatches({...event,origin:'https://central-financeira.pages.dev'},request,0),false);
 assert.match(js,/const pfCentralOrigin='https:\/\/central-financeira-5oc\.pages\.dev'/);
 assert.equal(c.pfCentralMatches({...event,source:{}},request,0),false);
 assert.equal(c.pfCentralMatches({...event,data:{...event.data,nonce:'wrong'}},request,0),false);
 assert.equal(c.pfCentralMatches({...event,data:null},request,0),false);
 assert.match(js,/pfCentralRequest=null;\s*try\{pfReviewCentral\(event.data.summary\)/);
 assert.match(js,/data-action="pf-open-central"/);
 assert.match(js,/if\(!\$\('#modalBackdrop'\)\.classList\.contains\('hidden'\)\)/);
 console.log('Transferência Central: origem, janela, identificador, validade, consumo único e revisão obrigatória.');
}

{
 const home=js.slice(js.indexOf('function home(){'),js.indexOf('function income(){'));
 const income=js.slice(js.indexOf('function income(){'),js.indexOf('function incomeSourceRows(',js.indexOf('function income(){')));
 assert.ok(!home.includes('bd.lastSync')&&!home.includes('Pode gastar hoje'));
 assert.match(home,/Entradas pessoais registradas/);
 assert.match(income,/\$\{pfCentralCard\(\)\}/);
 assert.ok(!income.includes('data-action="sync-business"'));
 console.log('Painel empresarial: consulta Central separada dos indicadores pessoais e sem exibição de valores legados.');
}

{
 const a=js.indexOf('function pfValidateCentral('),b=js.indexOf('function pfCentralDetails(',a);
 assert.ok(a>=0&&b>a);
 const original={format:'central-personal-summary-v1',month:'2026-12',exportedAt:'2026-12-17T12:00:00.000Z',sales:100000,labor:5000,expenses:3000,cmv:null,purchases:40000,operatingResult:null};
 const state={centralSummaries:[original],incomeEntries:[{value:100}]},before=JSON.stringify(state);
 const c={state,pfCentralPending:null,clone:x=>JSON.parse(JSON.stringify(x)),money:v=>String(v),toast:msg=>messages.push(msg),openModal:()=>{throw Error('Revisão indevida')},pfBeforeReplace:()=>{throw Error('Gravação indevida')},pfWriteLocal:()=>{throw Error('Gravação indevida')},pfCloud:{changed(){throw Error('Sincronização indevida')}}};
 const messages=[];
 vm.runInNewContext(js.slice(a,b)+js.slice(js.indexOf('function pfReviewCentral('),js.indexOf('async function pfSmartKind(')),c);
 const same={...original,exportedAt:'2026-12-18T12:00:00.000Z'};
 assert.equal(c.pfCentralComparison(state,same).status,'same');
 c.pfReviewCentral(same);assert.match(messages[0],/nenhum valor mudou/);
 assert.throws(()=>c.pfApplyCentral(state,same),/já importado/);
 const changed={...same,cmv:20000,operatingResult:72000};
 const diff=c.pfCentralComparison(state,changed);
 assert.equal(diff.status,'changed');
 assert.deepEqual(Array.from(diff.changes,x=>x.key),['cmv','operatingResult']);
 assert.match(c.pfCentralChangesHTML(diff),/Não comprovado/);
 assert.equal(c.pfApplyCentral(state,changed).centralSummaries[0].operatingResult,72000);
 assert.throws(()=>c.pfCentralComparison(state,{...changed,exportedAt:original.exportedAt}),/conflitantes/);
 assert.throws(()=>c.pfCentralComparison(state,{...original,exportedAt:'2026-12-16T12:00:00.000Z'}),/mais recente/);
 assert.equal(c.pfCentralComparison({centralSummaries:[]},same).status,'new');
 assert.equal(JSON.stringify(state),before);
 console.log('Resumo sem repetição: valores iguais dispensam revisão, gravação e sincronização; mudanças e conflitos são identificados.');
}

{
 const a=js.indexOf('function pfValidateCentral('),b=js.indexOf('function pfCentralDetails(',a),x=js.indexOf('function pfFollowMatches('),y=js.indexOf('function pfFollowStatus(',x);
 assert.ok(a>=0&&b>a&&x>=0&&y>x);
 const c={pfCentralOrigin:'https://central-financeira-5oc.pages.dev'};
 vm.runInNewContext(js.slice(a,b)+js.slice(x,y),c);
 const nonce='a'.repeat(32),target={},request={nonce,window:target,until:1000};
 const event={origin:c.pfCentralOrigin,source:target,data:{type:'central-personal-summary-follow-v1',nonce}};
 assert.equal(c.pfFollowMatches(event,request,1000),true);
 assert.equal(c.pfFollowMatches(event,request,1001),false);
 assert.equal(c.pfFollowMatches({...event,source:{}},request,0),false);
 assert.equal(c.pfFollowMatches({...event,origin:'https://other.example'},request,0),false);
 assert.equal(c.pfFollowMatches({...event,data:{...event.data,nonce:'wrong'}},request,0),false);
 assert.equal(c.pfFollowMatches(event,null,0),false);
 const old={format:'central-personal-summary-v1',month:'2026-12',exportedAt:'2026-12-17T12:00:00.000Z',sales:100000,labor:5000,expenses:3000,cmv:null,purchases:40000,operatingResult:null};
 const state={centralSummaries:[old],incomeEntries:[{value:100}]},before=JSON.stringify(state);
 const same={...old,exportedAt:'2026-12-18T12:00:00.000Z'};
 assert.equal(c.pfFollowCandidate(state,null,same),null);
 const changed={...same,cmv:20000,operatingResult:72000};
 const pending=c.pfFollowCandidate(state,null,changed);
 assert.equal(pending.cmv,20000);
 assert.throws(()=>c.pfFollowCandidate(state,pending,{...changed,month:'2026-11'}),/Competência diferente/);
 assert.throws(()=>c.pfFollowCandidate(state,pending,{...changed,exportedAt:'2026-12-17T15:00:00.000Z'}),/anterior à pendente/);
 assert.throws(()=>c.pfFollowCandidate(state,pending,same),/conflitantes/);
 assert.equal(c.pfFollowCandidate(state,pending,{...same,exportedAt:'2026-12-18T13:00:00.000Z'}),null);
 assert.equal(JSON.stringify(state),before);
 assert.match(js,/pfCentralFollow=\{nonce,window:target,until:Date.now\(\)\+2\*60\*60\*1000,automatic:true\}/);
 assert.match(js,/if\(follow&&!pfSameFollowValues\(pfCentralPending,x\)\)/);
 const receive=js.slice(js.indexOf('function pfReceiveFollow('),js.indexOf('function pfReviewFollow('));
 assert.ok(!/pfWriteLocal|pfCloud.changed|openModal/.test(receive));
 assert.ok(receive.includes('if(saved)pfCommitCentralAutomatically(candidate)'));
 console.log('Acompanhamento: origem, janela, prazo, competência, atualizações pendentes e revisão sem gravação automática.');
}

{
 const a=js.indexOf('function pfValidateCentral('),b=js.indexOf('function pfCentralDetails(',a),x=js.indexOf('function pfFollowMatches('),y=js.indexOf('function pfFollowStatus(',x);
 const f=js.indexOf('function pfSendFollowAck('),g=js.indexOf('function pfReviewFollow(',f);
 const statusNode={},reviewNode={},stopNode={};
 const document={querySelectorAll:q=>q==='.pf-follow-status'?[statusNode]:q.includes('pf-follow-review')?[reviewNode]:[stopNode]};
 const sent=[],nonce='a'.repeat(32),target={closed:false,postMessage:(message,origin)=>sent.push({message,origin})},request={nonce,window:target,until:Date.now()+60000};
 const old={format:'central-personal-summary-v1',month:'2026-12',exportedAt:'2026-12-17T12:00:00.000Z',sales:100000,labor:5000,expenses:3000,cmv:null,purchases:40000,operatingResult:null};
 const state={centralSummaries:[old],incomeEntries:[{value:100}]},before=JSON.stringify(state);
 const notices=[];const c={document,pfCentralOrigin:'https://central-financeira-5oc.pages.dev',pfCentralFollow:request,pfCentralPending:null,pfDisplayMonth:m=>m.slice(5)+'/'+m.slice(0,4),state,toast:v=>notices.push(v)};
 vm.runInNewContext(js.slice(a,b)+js.slice(x,js.indexOf('function pfStopFollow(',y))+js.slice(f,g),c);
 c.pfFollowStatus();
 assert.match(statusNode.textContent,/Aguardando o primeiro resumo/);
 assert.equal(reviewNode.hidden,true);
 const msg={origin:c.pfCentralOrigin,source:target,data:{type:'central-personal-summary-follow-v1',nonce,summary:{...old,exportedAt:'2026-12-18T12:00:00.000Z'}}};
 c.pfReceiveFollow({...msg,origin:'https://other.example'});
 assert.match(statusNode.textContent,/Aguardando/);
 assert.equal(sent.length,0);
 c.pfReceiveFollow(msg);
 assert.equal(sent.length,1);
 assert.equal(sent[0].origin,c.pfCentralOrigin);
 assert.equal(sent[0].message.type,'central-personal-summary-follow-ack-v1');
 assert.equal(sent[0].message.status,'unchanged');
 assert.equal(sent[0].message.month,'2026-12');
 assert.equal(sent[0].message.exportedAt,msg.data.summary.exportedAt);
 assert.equal(sent[0].message.nonce,nonce);
 assert.equal(Object.keys(sent[0].message).length,5);
 assert.match(statusNode.textContent,/Resumo de 12\/2026 recebido/);
 assert.match(statusNode.textContent,/Nenhuma alteração pendente/);
 assert.equal(c.pfCentralPending,null);
 assert.equal(reviewNode.disabled,true);
 assert.equal(reviewNode.hidden,true);
 c.pfReceiveFollow({...msg,data:{...msg.data,summary:{...msg.data.summary,exportedAt:'2026-12-18T13:00:00.000Z',sales:110000}}});
 assert.equal(sent.at(-1).message.status,'pending');
 assert.match(statusNode.textContent,/disponível para conferência/);
 assert.equal(reviewNode.disabled,false);
 assert.equal(reviewNode.hidden,false);
 const changed=c.pfCentralPending,noticesBefore=notices.length;
 const repeated={...changed,exportedAt:'2026-12-18T14:00:00.000Z'};
 c.pfReceiveFollow({...msg,data:{...msg.data,summary:repeated}});
 assert.equal(sent.at(-1).message.status,'pending');
 assert.equal(c.pfCentralPending.exportedAt,repeated.exportedAt);
 assert.equal(c.pfSameFollowValues(c.pfCentralPending,changed),true);
 assert.equal(notices.length,noticesBefore,'não repete aviso sem alterações');
 c.pfReceiveFollow(msg);
 assert.equal(sent.at(-1).message.status,'rejected','resumo atrasado não desfaz pendência');
 c.pfReceiveFollow({...msg,data:{...msg.data,summary:{...msg.data.summary,sales:-1}}});
 assert.equal(sent.at(-1).message.status,'rejected');
 assert.match(statusNode.textContent,/Resumo não aceito/);
 assert.equal(reviewNode.hidden,false);
 assert.equal(JSON.stringify(state),before);
 assert.ok(js.includes('class="muted pf-follow-status" role="status" aria-live="polite"'));
 assert.match(js,/pfCentralPending\?'':'disabled hidden'/);
 assert.ok(html.includes('button[data-action="pf-follow-review"]:disabled{display:none!important}'));
 console.log('Recebimento: confirmação persistente mesmo sem mudanças, falha explícita e revisão visível somente com pendência.');
}


{
 const part=(a,b)=>js.slice(js.indexOf(a),js.indexOf(b,js.indexOf(a)+1));
 const c={state:{categoryRules:[]}};
 vm.runInNewContext(part('function isoFromDMY(','async function extractPdfLines(')
  +part('function pfOurocardDetailed(','function pfBpCategory(')
  +part('function pfBankPdfKind(','function pfApplyImport('),c);
 const lines=['OUROCARD','Fatura fechada em 12/01/2027',
  '22/12 SIMULAÇÃO PAGAMENTO BR R$ 200,00','Lançamentos nesta fatura','Data Descrição País Valor',
  'SALDO FATURA ANTERIOR BR R$ 140,00','Pagamentos/Créditos','02/01 PAGAMENTO TESTE BR R$ -130,00',
  '03/01 LOJA TESTE PARC 02/04 BR R$ -10,00','Compras parceladas','18/12 FARMACIA TESTE PARC 02/03 BR R$ 60,00',
  'Outros lançamentos','04/01 IOF TESTE BR R$ 2,00','Total da Fatura R$ 62,00',
  '05/01 FORA DA TABELA BR R$ 500,00'];
 const out=c.parseBBPdf(lines);
 assert.deepEqual(JSON.parse(JSON.stringify(out.meta.statementCheck)),{closing:'2027-01-12',prior:14000,
  positive:6200,payments:13000,credits:1000,installments:6000,fees:200,total:6200});
 assert.deepEqual(Array.from(out.transactions,x=>x.kind),['payment','credit','installment','fee']);
 assert.equal(out.transactions[2].date,'2026-12-18');assert.equal(out.transactions[2].statementMonth,'2027-01');
 assert.equal(out.transactions[2].installmentNumber,2);assert.equal(out.transactions[2].installmentTotal,3);
 assert.equal(out.transactions[1].countAsExpense,false);
 assert.throws(()=>c.parseBBPdf(lines.map(x=>x.replace('Total da Fatura R$ 62,00','Total da Fatura R$ 62,01'))),/não conferem/);
 assert.throws(()=>c.parseBBPdf(lines.filter(x=>x!=='Lançamentos nesta fatura')),/tabela/);
 assert.deepEqual(Array.from(c.pfImportPlan(out.transactions,out.transactions),x=>x.selected),[false,false,false,false]);
 const old={...out.transactions[2],statementMonth:undefined,date:'2027-12-18',kind:'purchase'};
 assert.equal(c.pfImportPlan([out.transactions[2]],[old])[0].selected,false);
 assert.equal(c.pfBankPdfKind(['SISBB','BANCO DO BRASIL','Data Movim. Dep. Origem Histórico Documento Valor Saldo']),'statement');
 console.log('Ourocard: tabela isolada, fechamento em centavos, virada do ano, duplicidade legada e exclusão de extrato.');
}

{
 const a=js.indexOf('const pfMonthOk='),b=js.indexOf('function pfPeriod(){',a),c={};
 vm.runInNewContext(js.slice(a,b),c);
 const older={
  incomeEntries:[{month:'2026-12',value:250,barraca:true},{month:'2026-12',value:45}],
  transactions:[
   {id:'a',month:'2026-10',date:'2026-10-07',source:'Banco do Brasil / Ourocard',file:'antiga.pdf',importedAt:'2026-12-19',kind:'installment',value:20},
   {id:'b',month:'2026-12',kind:'purchase',value:33,category:'Mercado'},
   {id:'c',month:'2026-12',kind:'payment',value:99},
   {id:'d',month:'2026-12',kind:'purchase',value:80,quickCancelledAt:'2026-12-05'}
  ]};
 const original=JSON.stringify(older),v=c.pfPeriodData(older,'2026-12');
 assert.equal(v.spent,3300);assert.equal(v.received,4500);assert.equal(v.installmentValue,0);
 assert.equal(v.oldInstallmentValue,2000);assert.equal(v.oldFile,'antiga.pdf');
 assert.equal(v.rows.some(x=>x.id==='d'),true);
 assert.equal(JSON.stringify(older),original);
 console.log('Visão do mês: faturas legadas separadas, gastos sem duplicar pagamentos ou cancelamentos.');
}
