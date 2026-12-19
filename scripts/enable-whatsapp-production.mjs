// Run in a disposable checkout/build directory only after the production API smoke tests.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
function replaceOnce(s,from,to){
 if(s.split(from).length!==2)throw Error('Arquivo inesperado ou canal já habilitado.');
 return s.replace(from,()=>to);
}
export function enableWhatsAppProduction({origin,wa,index,sw}){
 if(typeof origin!=='string'||!/^https:\/\/pf-whatsapp-producao\.[a-z0-9-]+\.workers\.dev$/.test(origin))throw Error('Informe o Worker dedicado de produção.');
 const endpoint=origin+'/v1/whatsapp-expenses';
 const nextWa=replaceOnce(replaceOnce(wa,"const PF_WA_ENDPOINT='';",`const PF_WA_ENDPOINT=${JSON.stringify(endpoint)};`),
  "const PF_WA_CHANNEL='homologacao';","const PF_WA_CHANNEL='producao';");
 const nextIndex=replaceOnce(index,"connect-src https://sia-relay-producao.cb-souza03.workers.dev 'self'",`connect-src ${origin} https://sia-relay-producao.cb-souza03.workers.dev 'self'`);
 const nextSw=replaceOnce(sw,"const CACHE='pf-real-shell-v30';","const CACHE='pf-real-shell-v31-wa';");
 return {wa:nextWa,index:nextIndex,sw:nextSw};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.env.PF_WA_RELEASE_APPROVED!=='true')throw Error('A liberação exige validação prévia do ambiente.');
 const paths={wa:'real/whatsapp-staged-v1.js',index:'real/index.html',sw:'real/sw.js'};
 const input=Object.fromEntries(await Promise.all(Object.entries(paths).map(async([k,p])=>[k,await readFile(resolve(root,p),'utf8')])));
 const files=enableWhatsAppProduction({origin:process.env.PF_WA_PRODUCTION_ORIGIN,...input});
 for(const [k,p] of Object.entries(paths))await writeFile(resolve(root,p),files[k]);
}
