/* Read-only account snapshots. No payment instructions, uploads or ledger writes. */
'use strict';
const pfAccountStatement=(()=>{
 const fold=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ').trim();
 const safeLabel=v=>String(v??'').replace(/[\u0000-\u001f\u007f<>]/g,' ').replace(/\b(?:\d{3}\.){2}\d{3}-\d{2}\b/g,'').replace(/\b\d{5,}\b/g,'').replace(/\s+/g,' ').trim().slice(0,110)||'Movimentação';
 const iso=value=>{
  const m=String(value??'').match(/^(20\d{2})-?(\d\d)-?(\d\d)(?=$|\d{6}|\[)/);
  if(!m)return null;const v=m.slice(1).join('-'),n=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v?v:null;
 };
 const dmy=value=>{const m=value?.match(/^(\d\d)\/(\d\d)\/(20\d{2})$/);return m?iso(m[3]+'-'+m[2]+'-'+m[1]):null;};
 const amount=v=>{
  const s=String(v??'').trim();if(!/^[+-]?\d{1,10}(?:\.\d{1,2})?$/.test(s))return NaN;
  return Math.round(Number(s)*100);
 };
 const pt=(n,side)=>amount((side==='D'?'-':'')+n.replace(/\./g,'').replace(',','.'));
 const fail=reason=>Object.assign(Error(reason),{code:'PF_STATEMENT'});
 function type(label,cents){
  const s=fold(label);
  if(cents<0&&/^(?:PAGTO|PGTO|PAGAMENTO)(?:[. ]+).*(?:CARTAO|FATURA)/.test(s))return 'card-payment';
  if(cents>0&&/\b(?:PROVENTOS|FOLHA DE PAGAMENTO|CREDITO SALARIO|CREDITO DE SALARIO)\b/.test(s))return 'payroll';
  if(/\b(?:RENDE FACIL|APLICACAO|RESGATE)\b/.test(s))return 'investment';
  if(cents<0&&/\b(?:TARIFA|JUROS|I\.O\.F\.?|IOF|ENCARGOS)\b/.test(s))return 'fee';
  return 'review';
 }
 const row=(date,label,cents)=>({date,label:safeLabel(label),cents,kind:type(label,cents)});
 const accountOfx=text=>/<(?:BANKMSGSRSV1|STMTTRNRS|STMTRS)(?:\s*>)/i.test(text);
 function pack(data){
  if(!data.rows.length||data.rows.length>2000||data.rows.some(r=>!r.date||!Number.isSafeInteger(r.cents)||!r.cents))
   throw fail('O extrato não contém movimentações completas ou ultrapassa 2.000 linhas. Nada foi gravado.');
  const rows=[...data.rows].sort((a,b)=>a.date.localeCompare(b.date,'en'));
  return {...data,from:rows[0].date,to:rows.at(-1).date,rows};
 }
 function parseOfx(text){
  if(/<(?:CCSTMTRS|CREDITCARDMSGSRSV1|INVSTMTRS)\s*>/i.test(text))throw fail('Este OFX combina conta e cartão ou investimentos. Exporte apenas o extrato de uma conta-corrente.');
  const blocks=[...text.matchAll(/<STMTRS\s*>([\s\S]*?)<\/STMTRS\s*>/gi)];
  if(blocks.length!==1)throw fail('O OFX deve conter o extrato de uma única conta-corrente.');
  const stmt=blocks[0][1], tag=(b,t)=>(b.match(new RegExp('<'+t+'\\s*>([^<\\r\\n]+)','i'))?.[1]??'').trim();
  if(tag(stmt,'CURDEF').toUpperCase()!=='BRL'||tag(stmt,'ACCTTYPE').toUpperCase()!=='CHECKING')
   throw fail('Use o OFX em reais de uma conta-corrente (não o da fatura).');
  const list=stmt.match(/<BANKTRANLIST\s*>([\s\S]*?)<\/BANKTRANLIST\s*>/i)?.[1];
  if(!list)throw fail('A lista de lançamentos da conta não foi encontrada.');
  const moves=[...list.matchAll(/<STMTTRN\s*>([\s\S]*?)<\/STMTTRN\s*>/gi)];
  if(moves.length!==(list.match(/<STMTTRN\s*>/gi)||[]).length)throw fail('Há movimentações incompletas no OFX.');
  const seen=new Map(),rows=[];
  for(const [,b] of moves){
   const d=iso(tag(b,'DTPOSTED')),val=amount(tag(b,'TRNAMT')),id=tag(b,'FITID');
   if(val===0&&d)continue;
   const name=tag(b,'NAME'),memo=tag(b,'MEMO'),label=[name,memo===name?'':memo].filter(Boolean).join(' ')||tag(b,'TRNTYPE');
   const x=row(d,label,val);
   if(id&&seen.has(id)){
    if(seen.get(id)!==JSON.stringify(x))throw fail('O mesmo identificador bancário aparece com valores diferentes. Nada foi gravado.');
    continue;
   }
   if(id)seen.set(id,JSON.stringify(x));rows.push(x);
  }
  const bal=stmt.match(/<LEDGERBAL\s*>([\s\S]*?)<\/LEDGERBAL\s*>/i)?.[1]??'';
  const value=amount(tag(bal,'BALAMT')),asOf=iso(tag(bal,'DTASOF'));
  return pack({format:'Extrato OFX',closing:Number.isSafeInteger(value)&&asOf?value:null,balanceDate:Number.isSafeInteger(value)&&asOf?asOf:null,checked:false,rows});
 }
 function isBBPdf(lines){
  const head=fold(lines.slice(0,65).join(' '));
  return /\b(?:SISBB|BANCO DO BRASIL)\b/.test(head)&&/\bDATA MOVIM(?:ENTO)?[. ]+DEP[. ]+ORIGEM HISTORICO DOCUMENTO VALOR SALDO\b/.test(head);
 }
 function parseBBPdf(lines){
  const header=/^DATA MOVIM(?:ENTO)?[. ]+DEP[. ]+ORIGEM HISTORICO DOCUMENTO VALOR SALDO$/;
  const signed=/\b(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})\s*([CD])\b/g;
  const markers=/^(?:PIX\s*[-–]|RECEBIMENTO DE PROVENTOS|PAGTO\b|PGTO\b|PAGAMENTO\b|BB RENDE FACIL|COBRANCA DE|TARIFA|COMPRA COM CARTAO|RESGATE|APLICACAO)/;
  let active=false,opening=null,running=0,checkedAt=0,closed=false,lastPrefix='',currentDay=null,closing=null;
  const rows=[];
  for(const raw of lines){
   const text=String(raw??'').trim(),clean=fold(text);
   if(header.test(clean)){if(closed)throw fail('O PDF reúne mais de um extrato. Exporte um período por arquivo.');active=true;lastPrefix='';continue;}
   if(!active||!clean||closed)continue;
   const prefix=text.match(/^(\d\d\/\d\d\/20\d{2})(?=\s|$)/);
   const values=[...clean.matchAll(signed)];
   if(!prefix){
    if(/^S\s*A\s*L\s*D\s*O(?:\s+F\s*I\s*N\s*A\s*L)?\s+/.test(clean)&&values.length===1&&opening!==null&&rows.length){
     closing=pt(values[0][1]+','+values[0][2],values[0][3]);if(closing!==running)throw fail('O saldo final do PDF não confere com os lançamentos. Use o extrato OFX.');
     checkedAt=rows.length;closed=true;continue;
    }
    if(values.length)throw fail('Há valores fora das linhas de movimentação do PDF. Para não omitir dados, importe o OFX da conta.');
    lastPrefix=markers.test(clean)?text:'';
    continue;
   }
   const date=dmy(prefix[1]);if(!date||currentDay&&date<currentDay)throw fail('Datas do extrato fora de ordem. Use o OFX da conta.');
   currentDay=date;
   if(values.length<1||values.length>2)throw fail('Há linha sem crédito/débito legível. Para não omitir dados, importe o OFX da conta.');
   const cents=values.map(m=>pt(m[1]+','+m[2],m[3]));
   if(cents.some(x=>!Number.isSafeInteger(x)))throw fail('Valor do extrato inválido.');
   const details=text.slice(prefix[0].length).split(/(?:\d[\d.]*,\d\d)\s*[CD]\b/i)[0].trim();
   if(/\bSALDO ANTERIOR\b/.test(fold(details))&&opening===null&&!rows.length){
    if(cents.length>1&&cents[0]!==cents[1])throw fail('O saldo inicial do PDF não confere.');
    opening=cents.at(-1);running=opening;lastPrefix='';continue;
   }
   if(opening===null)throw fail('O saldo inicial não foi encontrado. Use o OFX da conta.');
   if(!cents[0])throw fail('Há uma linha ambígua de valor zero. Use o OFX da conta.');
   const strong=markers.test(fold(details));
   const label=strong?details:lastPrefix||details||'Movimentação';
   rows.push(row(date,label,cents[0]));lastPrefix='';running+=cents[0];
   if(cents.length===2){
    if(running!==cents[1])throw fail('A soma não confere com o saldo informado pelo BB. Use o OFX da conta.');
    checkedAt=rows.length;closing=running;
   }
  }
  if(!rows.length||checkedAt!==rows.length)throw fail('O saldo final do PDF não pôde ser conferido. Exporte o OFX para importar com segurança.');
  return pack({format:'Extrato PDF Banco do Brasil',closing,balanceDate:currentDay,checked:true,rows});
 }
 function inspect(data,personal){
  const sum={inflow:0,outflow:0,cardPayments:0,payroll:0,investmentNet:0,fees:0,reviews:0,matches:0};
  const matches=new Map(),add=(kind,date,cents)=>{const k=kind+'|'+date+'|'+cents;matches.set(k,(matches.get(k)||0)+1)};
  for(const x of personal.incomeEntries||[])if(!x.barraca)add('payroll',x.date,Math.round(Number(x.value)*100));
  for(const x of personal.transactions||[])if(x.kind==='payment'&&x.source==='Banco do Brasil / Ourocard'&&!x.quickCancelledAt)add('card-payment',x.date,-Math.round(Number(x.value)*100));
  const rows=data.rows.map(r=>{
   if(r.cents>0)sum.inflow+=r.cents;else sum.outflow-=r.cents;
   if(r.kind==='card-payment')sum.cardPayments-=r.cents;
   else if(r.kind==='payroll')sum.payroll+=r.cents;
   else if(r.kind==='investment')sum.investmentNet+=r.cents;
   else if(r.kind==='fee')sum.fees-=r.cents;
   else sum.reviews++;
   const k=r.kind+'|'+r.date+'|'+r.cents,n=matches.get(k)||0;
   if(n>0){matches.set(k,n-1);sum.matches++;}
   return {...r,match:n>0};
  });
  return {...sum,rows};
 }
 const purchasePrefix=/^COMPRA (?:COM (?:O |SEU )?CARTAO(?: DE DEBITO)?|NO DEBITO|DEBITO)\b/;
 const isDebitPurchase=r=>r.cents<0&&r.kind==='review'&&purchasePrefix.test(fold(r.label))&&
  !/\b(?:CREDITO|ESTORNO|DEVOLUCAO|CANCELAMENTO)\b/.test(fold(r.label));
 // Supplement the display only. An equal amount near the posted date is
 // ambiguous, not proof of a duplicate. Keep all such candidates out of totals.
 function reconcileExpenses(view,transactions){
  const index=new Map();
  for(const x of transactions){
   if(['credit','payment','summary','transfer'].includes(x.kind))continue;
   const d=iso(x.date),n=Math.round(Number(x.value)*100);
   if(!d||!Number.isSafeInteger(n)||n<=0)continue;
   const days=index.get(n)||new Set();
   days.add(Date.parse(d+'T00:00:00Z')/86400000);index.set(n,days);
  }
  const added=[],possible=[],unclassified=[];
  for(const r of view.rows){
   if(r.cents>=0||['card-payment','investment'].includes(r.kind))continue;
   if(!isDebitPurchase(r)){unclassified.push(r);continue;}
   const desc=fold(r.label).replace(purchasePrefix,'').replace(/^[ .:–-]+/,'');
   const day=Date.parse(r.date+'T00:00:00Z')/86400000;
   const days=index.get(-r.cents),match=days&&[-2,-1,0,1,2].some(offset=>days.has(day+offset));
   (match?possible:added).push({...r,description:desc});
  }
  return {added,possible,unclassified};
 }
 // Use one original statement per month. Never add overlapping windows or
 // assume that a statement covers days outside the dates of its movements.
 function monthView(documents,month,personal){
  if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))return null;
  const begin=month+'-01',end=month+'-31';
  const docs=documents.filter(x=>x.from<=end&&x.to>=begin&&x.rows.some(r=>r.date.startsWith(month+'-')));
  const cmp=(a,b)=>(b.to<end?b.to:end).localeCompare(a.to<end?a.to:end)
   ||(a.from>begin?a.from:begin).localeCompare(b.from>begin?b.from:begin)||b.at.localeCompare(a.at);
  const doc=[...docs].sort(cmp)[0];if(!doc)return null;
  const rows=doc.rows.filter(r=>r.date.startsWith(month+'-')).sort((a,b)=>a.date.localeCompare(b.date));
  const stat=inspect({rows},personal);
  const payroll=stat.rows.filter(x=>x.kind==='payroll'),card=stat.rows.filter(x=>x.kind==='card-payment');
  const debitPurchases=stat.rows.filter(isDebitPurchase);
  const purchaseSet=new Set(debitPurchases);
  const rest=stat.rows.filter(x=>x.cents<0&&x.kind==='review'&&!purchaseSet.has(x));
  const debits=x=>x.reduce((n,r)=>n-r.cents,0);
  return {id:doc.id,from:rows[0].date,to:rows.at(-1).date,other:docs.length-1,
   balanceDate:doc.balanceDate?.startsWith(month+'-')?doc.balanceDate:null,closing:doc.balanceDate?.startsWith(month+'-')?doc.closing:null,
   ...stat,payrollCount:payroll.length,payrollMatches:payroll.filter(x=>x.match).length,cardCount:card.length,
   cardMatches:card.filter(x=>x.match).length,debitPurchases:debits(debitPurchases),otherDebits:debits(rest)};
 }
 const key=x=>JSON.stringify([x.from,x.to,x.closing,x.balanceDate,x.rows]);
 return {accountOfx,parseOfx,isBBPdf,parseBBPdf,inspect,monthView,reconcileExpenses,key};
})();
if(typeof module!=='undefined')module.exports=pfAccountStatement;
