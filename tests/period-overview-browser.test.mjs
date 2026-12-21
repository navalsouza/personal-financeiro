import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
const files=new Map(['index.html','app-v17.js','install-v1.js','quick-expense-v1.js','quick-capture-v1.js','voice-local-v1.js'].map(x=>[x,readFileSync(new URL('../real/'+x,import.meta.url))]));
const origin='https://personal-financeiro.pages.dev', key='personalFinanceiro.real.v1';
const bpMonth='2025-01', month='2025-02', card='Banco do Brasil / Ourocard', file='fatura-ficticia.pdf';
const row={month:'2025-01',statementMonth:month,date:'2025-01-26',source:card,file,importBatchId:'batch',value:24.5,kind:'installment',countAsExpense:true,description:'Loja fictícia PARC 02/04',category:'Compras'};
const sample={profile:{name:'Conta fictícia',income:5000},incomeSources:[{id:'sea',name:'Marinha fictícia',expected:5000,type:'Fixa'}],
 incomeEntries:[{id:'entry',sourceId:'sea',sourceName:'Marinha fictícia',payrollMonth:bpMonth,month,date:'2025-02-03',value:960,note:'Registro hipotético'},{id:'legacy',sourceName:'Barraca fictícia',barraca:true,value:2000,month,date:'2025-02-09'}],
 payrollRecords:[{month:bpMonth,net:96000,gross:100000,deductions:4000,status:'Fictício',rows:[{label:'Crédito fictício',category:'Consignado',pay:0,ded:4000}]}],
 transactions:[
  {...row,id:'parcel'},
  {...row,id:'payment',kind:'payment',description:'Pagamento de fatura',value:100},
  {...row,id:'credit',kind:'credit',description:'Estorno',value:15,countAsExpense:false},
  {...row,id:'pic',statementMonth:undefined,month,date:'2025-02-05',source:'Chat do Personal',kind:'purchase',file:undefined,category:'Alimentação',description:'Almoço fictício',value:35.5},
  {...row,id:'cancel',statementMonth:undefined,month,kind:'purchase',quickCancelledAt:'2025-02-05T12:00:00Z',value:78}
 ],
 importHistory:[{id:'batch',at:'2025-02-07T12:00:00Z',file,format:'PDF Banco do Brasil/Ourocard',imported:3,duplicates:0}],
 debts:[]
};
const browser=await chromium.launch({executablePath:process.env.SIA_CHROME_PATH||undefined});
try{
 for(const width of [390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
  await ctx.addInitScript(({key,sample})=>{localStorage.setItem(key,JSON.stringify(sample));},{key,sample});
  await ctx.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin)return route.abort();
   const name=u.pathname==='/real/'?'index.html':u.pathname.replace('/real/','');
   if(!files.has(name))return route.abort();
   return route.fulfill({body:files.get(name),contentType:name.endsWith('.html')?'text/html':'application/javascript'});
  });
  const page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(9000);
  await page.goto(origin+'/real/');
  await page.getByRole('heading',{name:'O que você registrou'}).waitFor();
  const snapshot=()=>page.evaluate(k=>localStorage.getItem(k),key);const original=await snapshot();
  await page.getByLabel('Mês consultado').selectOption(month);
  assert.match(await page.locator('#pfHomeIncome').innerText(),/960,00/);
  assert.match(await page.locator('#pfHomeSpent').innerText(),/60,00/);
  assert.match(await page.locator('#pfHomeParcels').innerText(),/24,50/);
  assert.equal(await page.getByText('Pode gastar hoje',{exact:true}).count(),0);
  assert.equal(await page.locator('main').evaluate(el=>el.scrollWidth>el.clientWidth),false);
  if(process.env.PF_OVERVIEW_SHOTS)await page.screenshot({path:'/tmp/pf-visao-'+width+'.png'});
  await page.locator('#nav [data-page=income]').click();
  await page.getByRole('heading',{name:'Entrou de verdade'}).waitFor();
  assert.match(await page.locator('#pfIncomeRecorded').innerText(),/960,00/);
  assert.equal(await page.getByText('Barraca fictícia',{exact:true}).isVisible(),false);
  await page.getByText('Histórico automático da Barraca (separado da renda pessoal)',{exact:true}).click();
  assert.equal(await page.getByText('Barraca fictícia',{exact:true}).isVisible(),true);
  await page.locator('#nav [data-page=debts]').click();
  assert.match(await page.locator('#content').innerText(),/24,50/);
  assert.match(await page.locator('#content').innerText(),/40,00/);
  assert.match(await page.locator('#content').innerText(),/Nenhuma dívida cadastrada/);
  await page.locator('#nav [data-page=importer]').click();
  assert.equal(await page.getByRole('heading',{name:'Movimentações',exact:true}).isVisible(),true);
  assert.match(await page.locator('#txTableWrap').innerText(),/Parcela/);
  await page.locator('#txKindFilter').selectOption('installment');
  assert.doesNotMatch(await page.locator('#txTableWrap').innerText(),/Pagamento de fatura/);
  assert.match(await page.locator('#txTableWrap').innerText(),/Loja fictícia/);
  await page.locator('#nav [data-page=budget]').click();
  assert.match(await page.locator('#content').innerText(),/60,00/);
  assert.match(await page.locator('#content').innerText(),/não significa que todo o valor da renda está disponível/);
  await page.getByText('Mais ferramentas',{exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Simulador',exact:true}).isVisible(),true);
  await page.evaluate(()=>{window.pfChooser=0;document.getElementById('pfSmartFile').addEventListener('click',()=>window.pfChooser++);});
  await page.locator('#nav [data-page=home]').click();
  await page.getByRole('button',{name:'Adicionar documento',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.pfChooser),1);
  assert.equal(await snapshot(),original);
  assert.deepEqual(errors,[]);
  await ctx.close();
 }
}finally{await browser.close();}
console.log('Visão do mês: fontes reais em primeiro plano, competência da fatura, exclusão de pagamentos, BP e parcelas nas telas, navegação e armazenamento inalterado.');
