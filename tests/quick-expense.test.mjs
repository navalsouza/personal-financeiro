import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {parse,conflict}=createRequire(import.meta.url)('../real/quick-expense-v1.js');
const now=new Date('2026-12-20T01:00:00Z');
assert.deepEqual(parse('87,40 no mercado no Pix',now),{cents:8740,description:'Mercado',payment:'Pix',date:'2026-12-19'});
assert.deepEqual(parse('Paguei R$ 1.234,56 na farmácia no débito ontem',now),{cents:123456,description:'Farmácia',payment:'Débito',date:'2026-12-18'});
assert.equal(parse('Uber 21,00',now).description,'Uber');
assert.equal(parse('12,50 padaria em dinheiro',now).payment,'Dinheiro');
for(const text of ['Mercado','87,40','Não gastei 45 mercado','20 mercado ou 30 farmácia','10,5 mercado','-10 mercado','0 mercado','Paguei 900 fatura','Recebi 30 no Pix','20 mercado cartão','10 mercado no Pix em dinheiro','12/12 20 mercado','10 mercado <img>','20 padaria\n40 mercado','20 padaria em 3x','10.50 mercado']){
 assert.ok(parse(text,now).error,text);
}
const quick={kind:'purchase',source:'Chat do Personal',value:87.4,date:'2026-12-31',payment:'Pix'};
const bank={kind:'purchase',source:'Extrato',value:87.40,date:'2027-01-02'};
assert.equal(conflict(quick,bank),true);
assert.equal(conflict(bank,quick),true);
assert.equal(conflict(quick,{...bank,date:'2027-01-04'}),false);
assert.equal(conflict({...quick,payment:'Dinheiro'},bank),false);
assert.equal(conflict(quick,{...bank,kind:'payment'}),false);
assert.equal(conflict({...quick,countAsExpense:false},bank),false);
assert.equal(conflict(quick,quick),false);
console.log('Chat: exemplos, formatos, recusas, datas de Brasília e duplicidade entre origens conferidos.');
