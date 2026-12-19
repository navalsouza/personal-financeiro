const zone='America/Sao_Paulo';
export const maxCents=100_000_000;
const normalize=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
export function brazilDate(epochMs, yesterday=false){
 const date=formatter.format(new Date(epochMs));
 if(!yesterday)return date;
 return new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10);
}
export function parseExpense(input, sentAtMs){
 const t=String(input??'').normalize('NFC').trim().replace(/\s+/gu,' ');
 if(!t||t.length>180||/[<>\p{Cf}\p{Cc}]/u.test(t))return null;
 const n=normalize(t);
 // No guessing transactions involving credit refunds, installments, multiple figures, or dates.
 if(/\b(recebi|recebimento|estorno|reembolso|transferencia|parcel\w*|nao|talvez|ou|amanha|anteontem|semana|vencimento|boleto|fatura|entrada|saque|devolv\w*)\b|\?|\b\d+\s*x\b|\b(?:segunda|terca|quarta|quinta|sexta|sabado|domingo|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/u.test(n))return null;
 const a=[...t.matchAll(/(?:R\$\s*)?((?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{2})?)(?![\d.,])/giu)];
 if(a.length!==1||/[\d]/u.test(t.slice(0,a[0].index)+t.slice(a[0].index+a[0][0].length))||/[-+\/][ ]*$/u.test(t.slice(0,a[0].index)))return null;
 const [whole,cent='00']=a[0][1].replaceAll('.','').split(',');
 const cents=Number(whole)*100+Number(cent);
 if(!Number.isSafeInteger(cents)||cents<=0||cents>maxCents)return null;
 const payments=[[/\bpix\b/iu,'Pix'],[/\b(?:cartão\s+de\s+)?cr[eé]dito\b/iu,'Crédito'],[/\b(?:cartão\s+de\s+)?d[eé]bito\b/iu,'Débito'],[/\bdinheiro(?:\s+vivo)?\b/iu,'Dinheiro']];
 const methods=payments.filter(([r])=>r.test(t));
 if(methods.length>1||(!methods.length&&/\bcartao\b/u.test(n)))return null;
 let description=(t.slice(0,a[0].index)+' '+t.slice(a[0].index+a[0][0].length))
  .replace(/\b(?:gastei|paguei|comprei|hoje|ontem|reais|real)\b/giu,' ')
  .replace(/\b(?:por|com|via|no|na|em|de|do|da)\s+(?=(?:cartão\s+de\s+)?(?:pix|cr[eé]dito|d[eé]bito|dinheiro)\b)/giu,' ');
 for(const [r] of methods)description=description.replace(r,' ');
 description=description.replace(/[,:;.]+$/u,'').trim().replace(/^(?:(?:no|na|em|de|do|da|por)\s+)+/iu,'').replace(/[,;:.]+\s*$/u,'').replace(/\s+/gu,' ').trim();
 if(description.length<2||description.length>90||!/^\p{L}[\p{L}\p{M}\s&'’-]*$/u.test(description)||/^(?:(?:com|via|no|na|em|de|do|da|por|e)\s*)+$/iu.test(description))return null;
 description=description.charAt(0).toLocaleUpperCase('pt-BR')+description.slice(1);
 const name=normalize(description);
 const category=/\b(?:mercado|supermercado|hortifruti|feira|atacadao)\b/u.test(name)?'Supermercados':/\b(?:restaurante|almoco|jantar|lanche|pizza|ifood|padaria)\b/u.test(name)?'Restaurantes':/\b(?:combustivel|gasolina|uber|onibus|estacionamento)\b/u.test(name)?'Transporte':/\b(?:farmacia|medicamento|consulta|dentista)\b/u.test(name)?'Saúde':'Outros';
 return {cents,description,category,payment:methods[0]?.[1]??'Não informado',date:brazilDate(sentAtMs,/\bontem\b/u.test(n))};
}
