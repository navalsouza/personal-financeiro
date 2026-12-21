import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const origin='https://personal-financeiro.pages.dev',key='personalFinanceiro.real.v1';
const files=new Map(await Promise.all(['index.html','app-v17.js','install-v1.js','quick-expense-v1.js','quick-capture-v1.js'].map(async x=>[x,await readFile(new URL('../real/'+x,import.meta.url))])));
const browser=await chromium.launch({executablePath:process.env.SIA_CHROME_PATH||undefined});
function fakeReader(kind){
 const isPdf=kind==='pdf',code=`
 addEventListener('message',e=>{
  if(e.source!==parent||e.data?.type!=='pf-${kind}-extract')return;
  if(!(e.data.buffer instanceof ArrayBuffer))return;
  const marker=new Uint8Array(e.data.buffer).at(-1);
  const suspect=marker===0x58;
  const bank=marker===0x42?[...Array(40).fill('Linha inicial de exemplo'),'BANCO DO BRASIL OUROCARD','FATURA 2026','Fatura fechada em 16/12/2026','12/12 R$ 10,00 pagamento simulado BR R$ 149,99','Lançamentos nesta fatura','Data Descrição País Valor','SALDO FATURA ANTERIOR BR R$ 200,00','Supermercados','01/12 SUPERMERCADO TESTE BR R$ 87,40','Compras parceladas','02/12 DROGARIA TESTE PARC 02/03 BR R$ 40,00','Pagamentos/Créditos','03/12 PAGAMENTO DA FATURA BR R$ -200,00','Total da Fatura R$ 127,40']:marker===0x45?['BANCO DO BRASIL','EXTRATO DE CONTA CORRENTE','01/12/2026 MOVIMENTO TESTE R$ 40,00','TOTAL 40,00']:marker===0x47?['CARTAO EXEMPLO','EXTRATO DO CARTAO','TOTAL 200,00']:marker===0x50?['MARINHA DO BRASIL - PAPEM - FICTICIO','BILHETE DE PAGAMENTO','MES DE PAGAMENTO: NOVEMBRO / 2026','ESTADO: EM PAGAMENTO','DESCRICAO PAGAMENTOS DESCONTOS','SOLDO 1.000,00 -','FUSMA - 50,00','TOTAL PAGAMENTO TOTAL DESCONTO TOTAL LIQUIDO','R$ 1.000,00 R$ 50,00 R$ 950,00']:null;
  parent.postMessage({type:'pf-${kind}-result',id:e.data.id,${isPdf?'scans:[],':''}lines:bank??(suspect
   ?['CUPOM FISCAL','TOTAL 23,40','VALOR PAGO 70,00']
   :['CUPOM FISCAL','ESTABELECIMENTO: Mercado Central','DATA DA COMPRA: 18/12/2026','VALOR TOTAL R$ 87,40','FORMA DE PAGAMENTO: PIX'])},'*');
 },{once:true});
 parent.postMessage({type:'pf-${kind}-ready'},'*');
 `;
 return '<!doctype html><meta charset=utf-8><script>'+code+'</script>';
}
const jpeg=Buffer.from([255,216,255,0]);
try{
 for(const [width,mode] of [[320,'fallback'],[390,'local'],[390,'android'],[1440,'unsupported'],[1280,'windows-timeout']]){
  const ctx=await browser.newContext({viewport:{width,height:820},serviceWorkers:'block'});
  await ctx.addInitScript(mode=>{
   if(mode==='android'){
    Object.defineProperty(navigator,'userAgent',{get:()=> 'Mozilla/5.0 (Linux; Android 14; SM-S911B) SamsungBrowser/28.0 Chrome/130.0.0.0'});
    for(const name of ['SpeechRecognition','webkitSpeechRecognition']){
     Object.defineProperty(window,name,{get:()=>{throw Error('Never access browser speech on Android');}});
    }
    return;
   }
   if(mode==='windows-timeout')Object.defineProperty(navigator,'userAgent',{get:()=> 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0.0.0'});
   window.speechStarts=0;
   window.speechAbort=0;
   window.emitSpeech=()=>{};
   if(mode==='unsupported'){window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined;return;}
   class FakeSpeech{
    static async available({langs,processLocally}){
     if(langs.join()!=='pt-BR'||!processLocally)throw Error('idioma');
     if(mode==='windows-timeout')return new Promise(()=>{});
     return mode==='local'?'available':'unavailable';
    }
    processLocally=false;
    start(){
     if(this.lang!=='pt-BR'||this.processLocally!==(mode==='local'))throw Error('modo');
     window.speechStarts++;
     window.emitSpeechError=(error)=>this.onerror?.({error});
     window.emitSpeech=(text)=>{this.onresult?.({results:[[{transcript:text}]]});this.onend?.();};
    }
    stop(){this.onend?.();}
    abort(){window.speechAbort++;this.onend?.();}
   }
   window.SpeechRecognition=FakeSpeech;
  },mode);
  const reqs=[];
  await ctx.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),name=u.pathname.replace(/^\/real\//,'')||'index.html';
   if(u.origin===origin&&files.has(name))return route.fulfill({contentType:name.endsWith('.js')?'application/javascript':'text/html',body:files.get(name)});
   if(u.origin===origin&&['pdf-reader.html','ocr-reader.html'].includes(name))return route.fulfill({contentType:'text/html',body:fakeReader(name.startsWith('pdf-')?'pdf':'ocr')});
   if(u.origin!==origin&&!u.origin.includes('accounts.google.com'))reqs.push(u.origin);
   return route.abort();
  });
  const page=await ctx.newPage(),errors=[];
  // Playwright's SW blocking shim raises this in the deliberately sandboxed reader.
  page.on('pageerror',e=>{if(e.message!=="Failed to read the 'serviceWorker' property from 'Navigator': Service worker is disabled because the context is sandboxed and lacks the 'allow-same-origin' flag.")errors.push(e.message);});
  await page.goto(origin+'/real/');
  const launch=page.getByRole('button',{name:'Lançar gasto'});await launch.click();
  const d=page.getByRole('dialog'),input=d.getByRole('textbox'),entries=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.transactions??[],key);
  await d.getByRole('button',{name:'Anexar',exact:true}).click();
  for(const name of ['Arquivos','Fotos','Câmera'])assert.ok(await d.getByRole('button',{name,exact:true}).isVisible());
  assert.equal(await d.locator('#pfQuickCameraPicker').getAttribute('capture'),'environment');
  for(const [button,id,file] of [
   ['Arquivos','pfQuickFilePicker',{name:'compra.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\n%%EOF')}],
   ['Fotos','pfQuickPhotoPicker',{name:'compra.jpg',mimeType:'image/jpeg',buffer:jpeg}],
   ['Câmera','pfQuickCameraPicker',{name:'compra.png',mimeType:'image/png',buffer:Buffer.from([137,80,78,71,13,10,26,10,0])}]
  ]){
   if(!(await d.getByRole('button',{name:button,exact:true}).isVisible()))await d.getByRole('button',{name:'Anexar',exact:true}).click();
   const picker=page.waitForEvent('filechooser');
   await d.getByRole('button',{name:button,exact:true}).click();const handle=await picker;
   assert.equal(await handle.element().getAttribute('id'),id);
   await handle.setFiles(file);
   await d.getByText('Confira o valor e a compra', {exact:false}).waitFor();
   assert.equal(await input.inputValue(),'87,40 Mercado Central no Pix 18/12/2026');
   assert.equal((await entries()).length,0);
   await input.fill('');
  }
  await d.locator('#pfQuickPhotoPicker').setInputFiles({name:'ruim.jpg',mimeType:'image/jpeg',buffer:Buffer.concat([jpeg,Buffer.from('X')])});
  await d.getByText('Não achei um total único', {exact:false}).waitFor();
  assert.equal(await input.inputValue(),'');
  await d.locator('#pfQuickPhotoPicker').setInputFiles({name:'nota.jpg',mimeType:'image/jpeg',buffer:jpeg});
  await d.getByText('Confira o valor e a compra', {exact:false}).waitFor();
  await d.getByRole('button',{name:'Lançar',exact:true}).click();
  await d.getByText('Salvo neste aparelho:',{exact:false}).waitFor();
  assert.equal((await entries())[0].date,'2026-12-18');
  await d.locator('#pfQuickPhotoPicker').setInputFiles({name:'nota.jpg',mimeType:'image/jpeg',buffer:jpeg});
  await d.getByText('Confira o valor e a compra',{exact:false}).waitFor();
  await input.press('Enter');
  await d.getByText('Já existe um gasto',{exact:false}).waitFor();
  assert.equal((await entries()).length,1);
  await input.fill('');
  await d.getByRole('button',{name:'Ditar gasto'}).click();
  if(mode==='android'){
   await d.getByText('toque no microfone do teclado para ditar',{exact:false}).waitFor();
   assert.equal(await input.evaluate(el=>el===document.activeElement),true);
   assert.equal(await d.getByRole('button',{name:'Iniciar ditado'}).isVisible(),false);
   assert.equal((await entries()).length,1);
   await input.fill('Gastei doze reais na padaria e vinte reais no mercado');
   await d.getByRole('button',{name:'Lançar',exact:true}).click();
   await d.getByText('Não encontrei uma compra clara',{exact:false}).waitFor();
   assert.equal((await entries()).length,1);
   await input.fill('Gastei doze reais e cinquenta centavos na padaria no Pix');
   await d.getByRole('button',{name:'Lançar',exact:true}).click();
   assert.equal((await entries())[1].value,12.5);
  }else if(mode==='windows-timeout'){
   await d.getByText('pressione Windows + H',{exact:false}).waitFor({timeout:4000});
   assert.equal(await page.evaluate(()=>window.speechStarts),0);
   await d.getByRole('button',{name:'Iniciar ditado'}).click();
   await page.evaluate(()=>window.emitSpeechError('network'));
   await d.getByText('O serviço de ditado do navegador não respondeu.',{exact:false}).waitFor();
   await d.getByText('pressione Windows + H',{exact:false}).first().waitFor();
   assert.equal((await entries()).length,1);
   assert.equal(await d.getByRole('button',{name:'Ditar gasto'}).isVisible(),true);
  }else if(mode==='unsupported'){
   await d.getByText('Este navegador não oferece ditado',{exact:false}).waitFor();
  }else{
   if(mode==='fallback'){
    await d.getByText('pode processar sua voz online',{exact:false}).waitFor();
    assert.equal(await page.evaluate(()=>window.speechStarts),0);
    await d.getByRole('button',{name:'Iniciar ditado'}).click();
   }
   await d.getByRole('button',{name:'Parar ditado'}).waitFor();
   await page.evaluate(()=>window.emitSpeech('Gastei doze reais e cinquenta centavos na padaria no Pix'));
   await d.getByText('Texto transcrito',{exact:false}).waitFor();
   assert.equal(await input.inputValue(),'Gastei 12,50 na padaria no Pix');
   assert.equal((await entries()).length,1);
   await d.getByRole('button',{name:'Lançar',exact:true}).click();
   assert.equal((await entries())[1].value,12.5);
   await d.getByRole('button',{name:'Ditar gasto'}).click();
   if(mode==='fallback')await d.getByRole('button',{name:'Iniciar ditado'}).click();
   await d.getByRole('button',{name:'Parar ditado'}).waitFor();
   await d.getByRole('button',{name:'Fechar',exact:true}).click();
   await page.waitForFunction(()=>window.speechAbort===1);
   await page.evaluate(()=>window.emitSpeech('100 no mercado'));
   await launch.click();
   assert.equal(await input.inputValue(),'');
  }
  if(mode==='android'){
   const launchFile=async(file)=>{
    if(!(await d.isVisible()))await launch.click();
    await d.getByRole('button',{name:'Anexar',exact:true}).click();
    const attachMenu=d.getByRole('group',{name:'Anexar ao chat'});
    assert.deepEqual(await attachMenu.getByRole('button').allTextContents(),['Câmera','Fotos','Arquivos']);
    const bounds=await attachMenu.boundingBox(),toolbar=await d.locator('.pf-quick-composer').boundingBox();
    assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width&&bounds.y+bounds.height<=toolbar.y);
    const chooser=page.waitForEvent('filechooser');
    await attachMenu.getByRole('button',{name:'Arquivos'}).click();
    await (await chooser).setFiles(file);
   };
   for(const [name,marker] of [['extrato-conta-bb.pdf','E'],['extrato-cartao.pdf','G']]){
    await launchFile({name,mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\n%%EOF'+marker)});
    await d.getByText('Este anexo parece uma fatura ou extrato', {exact:false}).waitFor();
    assert.equal(await input.inputValue(),'');
    assert.equal((await entries()).length,2);
    assert.equal(await page.getByRole('heading',{name:'Revisar importação'}).isVisible(),false);
   }
   const statement={name:'fatura-teste.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\n%%EOFB')};
   await launchFile(statement);
   await page.getByRole('heading',{name:'Revisar importação'}).waitFor();
   await page.getByText('Fatura conferida:',{exact:false}).waitFor();
   assert.equal(await d.isVisible(),false);
   assert.equal((await entries()).length,2);
   const pharmacy=page.getByRole('row').filter({hasText:'DROGARIA TESTE PARC 02/03'});
   assert.match(await pharmacy.innerText(),/Parcela/);
   assert.equal(await pharmacy.getByRole('combobox').inputValue(),'Saúde');
   await page.getByRole('button',{name:'Confirmar selecionados'}).click();
   await page.getByRole('heading',{name:'Últimas importações'}).waitFor();
   const saved=await entries();
   assert.equal(saved.length,5);
   assert.equal(saved.find(x=>x.category==='Supermercado'&&x.source!=='Chat do Personal').value,87.4);
   assert.equal(saved.find(x=>x.kind==='payment').countAsExpense,false);
   await launchFile(statement);
   await page.getByRole('heading',{name:'Revisar importação'}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Confirmar selecionados'}).isDisabled(),true);
   await page.locator('#bankReviewClose').click();
   await launchFile({name:'cartao.csv',mimeType:'text/csv',buffer:Buffer.from('Data;Descrição;Valor\n01/12/2026;POSTO TESTE;15,00')});
   await page.getByRole('heading',{name:'Revisar importação'}).waitFor();
   assert.equal(await page.locator('.imp-cat').inputValue(),'Transporte');
   await page.locator('#bankReviewClose').click();
   await launchFile({name:'cartao.ofx',mimeType:'application/x-ofx',buffer:Buffer.from('OFXHEADER:100\n<OFX><BANKTRANLIST><STMTTRN><DTPOSTED>20261201<TRNAMT>45.80<NAME>LANCHONETE TESTE</STMTTRN></BANKTRANLIST></OFX>')});
   await page.getByRole('heading',{name:'Revisar importação'}).waitFor();
   assert.equal(await page.locator('.imp-cat').inputValue(),'Alimentação');
   await page.locator('#bankReviewClose').click();
   await launchFile({name:'bp-teste.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\n%%EOFP')});
   await page.getByRole('heading',{name:'Revisar contracheque'}).waitFor();
   await page.locator('#bpClose').click();
   assert.deepEqual(await entries(),saved);
  }
  assert.deepEqual(reqs,[]);assert.deepEqual(errors,[]);
  await ctx.close();
 }
}finally{await browser.close();}
console.log('Captura no chat: menu com três seletores, fatura PDF/CSV/OFX e contracheque, revisão sem salvar, duplicidade, voz local/online/indisponível e abandono seguro.');

await import('./account-statement-browser.test.mjs');
