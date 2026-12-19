import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const sourceRoot=fileURLToPath(new URL('../',import.meta.url));
export const stageOrigin='https://pf-wa-app-homologacao.pages.dev';
export const stageApiOrigin='https://pf-whatsapp-homologacao.cb-souza03.workers.dev';
export const stageKey='personalFinanceiro.whatsapp.homologacao.v1';
const prodOrigin='https://personal-financeiro.pages.dev';
const prodGoogleClient='813189699634-kavqlsrb1sa3m0aeb5anhahd2oqhh6ba.apps.googleusercontent.com';
const assets=['icon-192.png','icon-512.png','real/install-v1.js','real/manifest.webmanifest','real/sw.js'];
function replaceOnce(s,from,to){
 if(!s.includes(from)||s.indexOf(from)!==s.lastIndexOf(from))throw Error('A origem do build de homologação mudou.');
 return s.replace(from,()=>to);
}
function block(s,first,last,replacement){
 const i=s.indexOf(first),j=s.indexOf(last,i+first.length);
 if(i<0||j<0||s.indexOf(first,i+1)>=0)throw Error('O isolamento do build precisa ser revisado.');
 return s.slice(0,i)+replacement+s.slice(j);
}
export async function buildHomologacao({clientId,origin=stageOrigin,apiOrigin=stageApiOrigin}){
 if(origin!==stageOrigin||apiOrigin!==stageApiOrigin)throw Error('Use somente as origens dedicadas da homologação.');
 if(typeof clientId!=='string'||!/^\d{6,24}-[a-z0-9]{15,100}\.apps\.googleusercontent\.com$/.test(clientId)||clientId===prodGoogleClient)
  throw Error('Configure um ID OAuth de homologação, separado da produção.');
 const load=path=>readFile(resolve(sourceRoot,path),'utf8');
 const manifest=JSON.parse(await load('real/manifest.webmanifest'));
 Object.assign(manifest,{name:'Personal Financeiro • Homologação',short_name:'PF Teste',id:'/real/?homologacao'});
 let app=await load('real/app-v17.js');
 app=replaceOnce(app,"const KEY='personalFinanceiro.real.v1';",`const KEY=${JSON.stringify(stageKey)};`);
 app=replaceOnce(app,`if(location.origin!=='${prodOrigin}'||`,`if(location.origin!==${JSON.stringify(origin)}||`);
 app=replaceOnce(app,`Ambiente real indisponível neste endereço. Acesse ${prodOrigin}/real/`,'Abra o ambiente de homologação no endereço dedicado.');
 app=block(app,'const pfSiaRelay=(()=>{','function pfReviewCentral(',`
const pfSiaRelay=(()=>{
 let started=false,lastNode=null,active=false;
 function mount(){
  const node=document.getElementById('pfStageLogin'),g=window.google?.accounts?.id;
  if(!node||!g)return;
  if(!started){
   g.initialize({client_id:${JSON.stringify(clientId)},callback:res=>{
    if(typeof res?.credential!=='string'||!res.credential)return;
    active=true;pfWa.session(res.credential);mount();
   }});
   started=true;
  }
  if(node!==lastNode){if(!active)g.renderButton(node,{theme:'outline',size:'medium'});lastNode=node;}
  node.hidden=active;
 }
 function start(){
  mount();window.addEventListener('load',mount,{once:true});
  window.addEventListener('pf-whatsapp-session-expired',()=>{active=false;lastNode=null;const node=document.getElementById('pfStageLogin');if(node)node.replaceChildren();mount()});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)mount()});
 }
 return {mount,start};
})();
function pfCentralCard(){
 return card('Acesso à homologação','<p>Entre com a conta autorizada para consultar apenas compras fictícias.</p><div id="pfStageLogin"></div>',12);
}
`);
 app=block(app,'const pfCloud=(()=>{','\nrender();\npfSiaRelay.start();',`
const pfCloud=(()=>{
 const noop=()=>{};
 function blocked(){toast('O Google Drive está desativado na homologação.');}
 function refresh(){
  const label=document.getElementById('pfSyncSummary');
  if(label)label.textContent='Somente o WhatsApp de teste é consultado. Drive e Central não são usados.';
  for(const id of ['pfGoogleHome','pfCloudSend','pfCloudReceive','pfCloudHistory','pfCloudRestore','pfCloudAuto','pfCloudExportVersion'])
   if(document.getElementById(id))document.getElementById(id).disabled=true;
 }
 return {connect:blocked,send:blocked,receive:blocked,history:blocked,toggleAuto:blocked,downloadBackup:blocked,disconnect:blocked,
 refresh,changed:noop,pauseForImport:noop,exportVersion:blocked,pauseOnError:noop,isConnected:()=>false,startup:refresh};
})();
`);
 app=replaceOnce(app,"const pfCentralOrigin='https://central-financeira-5oc.pages.dev';","const pfCentralOrigin=location.origin;");
 // Income/extract forms stay local. Existing gates for real backups, imports and remote integrations remain closed.
 let index=await load('real/index.html');
 index=replaceOnce(index,`connect-src https://sia-relay-producao.cb-souza03.workers.dev 'self' https://www.googleapis.com https://accounts.google.com/gsi/;`,`connect-src 'self' ${apiOrigin} https://accounts.google.com/gsi/;`);
 index=replaceOnce(index,'<strong>Ambiente real:</strong> sincronização manual e automática opcional com Google Drive. Mantenha seu backup original. Importação PDF disponível para teste; integrações comerciais ainda desativadas.','<strong>Homologação do WhatsApp:</strong> somente compras fictícias. Não importe dados reais aqui.');
 index=replaceOnce(index,'<small>Do 0 ao 100</small>','<small>Homologação do WhatsApp</small>');
 const install=replaceOnce(await load('real/install-v1.js'),prodOrigin,origin);
 const wa=replaceOnce(await load('real/whatsapp-staged-v1.js'),"const PF_WA_ENDPOINT='';",`const PF_WA_ENDPOINT=${JSON.stringify(apiOrigin+'/v1/whatsapp-expenses')};`);
 const sw=replaceOnce(await load('real/sw.js'),"const CACHE='pf-real-shell-v30';","const CACHE='pf-wa-homologacao-shell-v1';").replace("k.startsWith('pf-real-shell-')","k.startsWith('pf-wa-homologacao-shell-')");
 const result=new Map([['real/index.html',index],['real/app-v17.js',app],['real/whatsapp-staged-v1.js',wa],['real/manifest.webmanifest',JSON.stringify(manifest,null,2)],['real/install-v1.js',install],['real/sw.js',sw]]);
 for(const item of assets.filter(p=>p.endsWith('.png')))result.set(item,await readFile(resolve(sourceRoot,item)));
 return result;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const dir=resolve(process.argv[2]??'dist/pf-wa-homologacao');
 const files=await buildHomologacao({clientId:process.env.PF_STAGE_GOOGLE_CLIENT_ID});
 await mkdir(dir,{recursive:true});
 if((await readdir(dir)).length)throw Error('Escolha uma pasta de saída vazia.');
 for(const [path,content] of files){const dest=resolve(dir,path);await mkdir(resolve(dest,'..'),{recursive:true});await writeFile(dest,content,{flag:'wx'});}
 console.log('Build separado para: '+stageOrigin);
}
