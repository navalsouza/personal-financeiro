import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright';

const fixture=process.env.PF_VOICE_FIXTURE;
assert.ok(fixture,'PF_VOICE_FIXTURE deve apontar para áudio de teste português');
const files=['index.html','app-v17.js','install-v1.js','quick-expense-v1.js','quick-capture-v1.js','voice-local-v1.js','voice-local-worker-v1.mjs'];
const sources=new Map(await Promise.all(files.map(async name=>[name,await readFile(new URL('../real/'+name,import.meta.url))])));
const rules=await readFile(new URL('../_headers',import.meta.url),'utf8');
const csp=rules.match(/^\s*Content-Security-Policy: (.+)$/m)?.[1];
assert.ok(csp?.includes("default-src 'none'"));
const server=createServer((req,res)=>{
 const name=req.url?.split('?')[0].replace(/^\/real\//,'')||'index.html',body=sources.get(name);
 if(!body||req.method!=='GET'){res.writeHead(404).end();return;}
 if(name.endsWith('.mjs'))res.setHeader('Content-Security-Policy',csp);
 res.setHeader('Content-Type',name.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8');
 // Substitute only the production origin guard in the isolated loopback test.
 const guard="location.origin!=='https://personal-financeiro.pages.dev'";
 if(name==='app-v17.js'){
  assert.ok(body.toString().includes(guard));
  res.end(body.toString().replace(guard,"location.origin!=='http://"+req.headers.host+"'"));
 }else res.end(body);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/real/';
const browser=await chromium.launch({
 executablePath:process.env.SIA_CHROME_PATH||undefined,
 args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+fixture+'%noloop',...(process.env.PF_TEST_PROXY?['--proxy-server='+process.env.PF_TEST_PROXY,'--proxy-bypass-list=127.0.0.1;localhost','--ignore-certificate-errors']:[])]
});
try{
 const context=await browser.newContext({
  permissions:['microphone'],ignoreHTTPSErrors:!!process.env.PF_TEST_PROXY,
  userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/141.0.0.0 Safari/537.36'
 });
 await context.addInitScript(()=>{
  for(const name of ['SpeechRecognition','webkitSpeechRecognition']){
   Object.defineProperty(window,name,{value:undefined,configurable:true});
  }
  const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia=async options=>{
   if(window.denyMic)throw new DOMException('blocked','NotAllowedError');
   window.fixtureStream=await original(options);return window.fixtureStream;
  };
 });
 await context.route(/https:\/\/(?:accounts\.google\.com|sia-relay-producao\.cb-souza03\.workers\.dev)\//,r=>r.abort());
 const page=await context.newPage(), unexpected=[],failures=[];
 page.setDefaultTimeout(8000);
 page.on('console',msg=>{if(msg.type()==='error')failures.push(msg.text().slice(0,250));});
 page.on('pageerror',e=>unexpected.push(e.message));
 context.on('request',req=>{if(!['GET','HEAD','OPTIONS'].includes(req.method()))unexpected.push(req.method()+' '+new URL(req.url()).origin);});
 const response=await page.goto(url,{waitUntil:'domcontentloaded'});
 assert.equal(response?.status(),200);
 const launcher=page.getByRole('button',{name:'Lançar gasto'}),d=page.getByRole('dialog');
 await launcher.click();
 await d.getByRole('button',{name:'Ditar gasto'}).click();
 await d.getByRole('button',{name:'Parar ditado'}).waitFor();
 await page.waitForTimeout(6200); // wait for the fictional spoken purchase to end
 await d.getByRole('button',{name:'Parar ditado'}).click();
 try{
  const result=d.locator('#pfQuickReply');
  await page.waitForFunction(()=>/Texto transcrito|Não consegui|demorou demais|reconhecimento local não iniciou/.test(document.getElementById('pfQuickReply').textContent),{},{timeout:185000});
  assert.match(await result.textContent(),/Texto transcrito/);
 }
 catch(e){console.error({status:await d.locator('#pfQuickReply').textContent(),failures});throw e;}
 const text=await d.getByRole('textbox').inputValue();
 console.log('Transcrição fictícia:',text);
 assert.match(text,/mercado/i);
 assert.match(text,/(?:87,40|87\.40|oitenta e sete reais)/i);
 const entries=await page.evaluate(()=>JSON.parse(localStorage.getItem('personalFinanceiro.real.v1'))?.transactions??[]);
 assert.equal(entries.length,0);
 assert.ok(await page.evaluate(()=>window.fixtureStream.getTracks().every(x=>x.readyState==='ended')));
 await page.evaluate(()=>window.denyMic=true);
 await d.getByRole('button',{name:'Ditar gasto'}).click();
 await d.getByText('A permissão do microfone foi negada.',{exact:false}).waitFor();
 await page.evaluate(()=>window.denyMic=false);
 await d.getByRole('button',{name:'Ditar gasto'}).click();
 await d.getByRole('button',{name:'Parar ditado'}).waitFor();
 await d.getByRole('button',{name:'Fechar',exact:true}).click();
 await page.waitForFunction(()=>window.fixtureStream.getTracks().every(x=>x.readyState==='ended'));
 assert.deepEqual(unexpected,[]);
 console.log('Áudio português real pelo botão, sem Web Speech, sem upload e sem lançamento automático.');
}finally{
 await browser.close();
 await new Promise(resolve=>server.close(resolve));
}
