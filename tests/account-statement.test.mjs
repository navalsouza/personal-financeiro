import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const S=require('../real/account-statement-v1.js');
export const syntheticOfx='OFXHEADER:100\nDATA:OFXSGML\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL<BANKACCTFROM><BANKID>001<ACCTID>00000000<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST>'+
 '<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260203000000[-3:BRT]<TRNAMT>1000.00<FITID>unique1<NAME>Recebimento de Proventos</STMTTRN>'+
 '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260204000000<TRNAMT>-300.00<FITID>unique2<NAME>Pagto cartão crédito</STMTTRN>'+
 '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260205000000<TRNAMT>-150.00<FITID>unique3<NAME>BB Rende Fácil</STMTTRN>'+
 '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260205000000<TRNAMT>-34.50<FITID>unique4<NAME>Pix enviado</STMTTRN>'+
 '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260207000000<TRNAMT>-10.00<FITID>unique5<NAME>Tarifa teste</STMTTRN>'+
 '</BANKTRANLIST><LEDGERBAL><BALAMT>605.50<DTASOF>20260207000000</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>';
export const syntheticPdfLines=['SISBB - Sistema de Informações Banco do Brasil','Agência: 0000-0 Conta: 00000-0 Cliente: FICTÍCIO',
 'Data Movim. Dep. Origem Histórico Documento Valor Saldo','02/02/2026 Saldo Anterior 100,00 C 100,00 C',
 'Recebimento de Proventos','03/02/2026 Depósito Fictício 111.111 1.000,00 C',
 '04/02/2026 Pagto cartão crédito 111.111 300,00 D',
 '05/02/2026 BB Rende Fácil 111.111 150,00 D',
 'Pix - Enviado','05/02/2026 Teste 111.111 34,50 D',
 '07/02/2026 Tarifa Teste 111.111 10,00 D 605,50 C','S A L D O 605,50 C'];
const a=S.parseOfx(syntheticOfx),b=S.parseBBPdf(syntheticPdfLines);
assert.equal(S.isBBPdf(syntheticPdfLines),true);
assert.equal(S.accountOfx(syntheticOfx),true);assert.equal(S.accountOfx('<OFX><CCSTMTRS>'),false);
assert.equal(a.rows.length,5);assert.equal(b.rows.length,5);assert.equal(a.closing,60550);assert.equal(b.closing,60550);
assert.equal(b.checked,true);assert.equal(a.checked,false);
assert.deepEqual(a.rows.map(r=>r.kind),['payroll','card-payment','investment','review','fee']);
assert.deepEqual(b.rows.map(r=>r.kind),a.rows.map(r=>r.kind));
assert.equal(S.inspect(b,{incomeEntries:[{value:1000,date:'2026-02-03'}],transactions:[
 {kind:'payment',source:'Banco do Brasil / Ourocard',value:300,date:'2026-02-04'}
]}).matches,2);
assert.equal(S.inspect(a,{}).outflow,49450);
assert.equal(S.key(a),S.key(S.parseOfx(syntheticOfx)));
assert.throws(()=>S.parseBBPdf(syntheticPdfLines.map(x=>x.replace('34,50 D','34,52 D'))),/saldo/);
assert.throws(()=>S.parseBBPdf(syntheticPdfLines.slice(0,9)),/saldo final/);
assert.throws(()=>S.parseOfx(syntheticOfx.replace('CHECKING','CREDITLINE')),/conta-corrente/);
assert.throws(()=>S.parseOfx(syntheticOfx.replace('<STMTRS>','<STMTRS><CCSTMTRS>')),/combina/);
assert.throws(()=>S.parseOfx(syntheticOfx.replace('unique5','unique4')),/identificador/);
assert.throws(()=>S.parseOfx(syntheticOfx.replace('20260207000000<TRNAMT>','20260231000000<TRNAMT>')),/completas/);
console.log('Extrato: OFX bancário, PDF BB conferido em centavos, entradas, aplicações e possíveis correspondências separados.');

const prev={...a,id:'anterior',at:'2026-02-08T15:00:00Z'};
const newest={...b,id:'novo',from:'2026-01-31',to:'2026-03-01',balanceDate:'2026-03-01',at:'2026-03-02T10:00:00Z',
 rows:[{date:'2026-01-31',label:'Crédito de outro mês',cents:99999,kind:'payroll'},...b.rows,
 {date:'2026-02-08',label:'Compra com Cartão',cents:-1234,kind:'review'},
 {date:'2026-03-01',label:'Compra com Cartão',cents:-90800,kind:'review'}]};
const panel=S.monthView([prev,newest],'2026-02',{
 incomeEntries:[{date:'2026-02-03',value:1000}],
 transactions:[{date:'2026-02-04',value:300,kind:'payment',source:'Banco do Brasil / Ourocard'}]
});
assert.equal(panel.id,'novo');assert.equal(panel.other,1);assert.equal(panel.from,'2026-02-03');assert.equal(panel.to,'2026-02-08');
assert.equal(panel.inflow,100000);assert.equal(panel.outflow,50684);assert.equal(panel.balanceDate,null);
assert.equal(panel.payrollMatches,1);assert.equal(panel.cardMatches,1);
assert.equal(panel.debitPurchases,1234);assert.equal(panel.otherDebits,3450);assert.equal(panel.fees,1000);
assert.equal(S.monthView([prev],'2026-04',{}),null);
console.log('Extrato nas telas: recorte por mês sem somar períodos sobrepostos e correspondências sem gravar lançamentos.');

const debit=(date,label,cents)=>({date,label,cents,kind:'review'});
const candidate={rows:[...panel.rows,
 debit('2026-02-10','Compra no débito Farmácia',-4400),
 debit('2026-02-10','Compra com cartão Farmácia',-4400),
 debit('2026-02-11','Compra com cartão de crédito Loja',-1122),
 debit('2026-02-11','Compra no débito Mercado',-3500),
 debit('2026-02-11','Pix enviado Lanchonete',-5500),
 debit('2026-02-28','Compra no débito Lanchonete',-991),
 debit('2026-02-28','Compra com cartão Estorno',-399)
]};
const prior=[
 {date:'2026-02-12',value:35,kind:'purchase'},
 {date:'2026-03-01',value:9.91,kind:'purchase',statementMonth:'2026-03'},
 {date:'2026-02-10',value:44,kind:'payment'},
 {date:'2026-02-10',value:44,kind:'credit'},
 {date:'2026-02-18',value:44,kind:'purchase'}
];
const before=JSON.stringify([candidate,prior]);
const merged=S.reconcileExpenses(candidate,prior);
assert.deepEqual(merged.added.map(r=>r.cents),[-1234,-4400,-4400]);
assert.deepEqual(merged.possible.map(r=>r.cents),[-3500,-991]);
assert.deepEqual(merged.unclassified.map(r=>r.cents),[-3450,-1000,-1122,-5500,-399]);
assert.equal(JSON.stringify([candidate,prior]),before);
console.log('Gastos conciliados: cartão, Pix, transferências, proximidade de datas, duas compras iguais e dados intactos.');
