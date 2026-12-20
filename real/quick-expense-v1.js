/* No network, external AI, transcript, or additional account. */
'use strict';
const pfQuickExpense=(()=>{
 const example='87,40 no mercado no Pix';
 const fail=()=>({error:'Não encontrei uma compra clara. Envie um gasto por vez, com valor e descrição. Ex.: '+example+'.'});
 const fold=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const zone='America/Sao_Paulo';
 const dayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
 const dateMs=x=>typeof x==='string'&&/^20\d\d-\d\d-\d\d$/.test(x)?Date.parse(x+'T00:00:00Z'):NaN;
 const oneDay=86400000;
 function parse(text,at=new Date()){
  if(typeof text!=='string'||text.length>150||/[<>\r\n\u0000-\u001f\u007f]/.test(text))return fail();
  let input=text.trim().replace(/\s+/g,' ').replace(/[.!]$/,'');
  let plain=fold(input);
  if(!input||/\d(?:,\d{2})?\s+rea(?:l|is)\b|\bcentavos?\b/.test(plain)||/\b(?:nao|recebi|entrada|estorno|reembolso|fatura|parcela(?:s|do)?|transferi|transferencia|ou|mais)\b|\d+\s*x\b|\b(?:pix|debito|credito|dinheiro)\b.*\b(?:pix|debito|credito|dinheiro)\b/.test(plain))return fail();
  let when=dayFmt.format(at);
  const relative=plain.match(/\b(hoje|ontem)\b/g)||[];
  const explicit=[...input.matchAll(/(?:^|\s)(\d{2}\/\d{2}\/20\d{2})(?=\s|$)/g)];
  if(relative.length+explicit.length>1)return fail();
  if(explicit.length){
   const iso=typeof pfQuickCapture!=='undefined'?pfQuickCapture.dateISO(explicit[0][1]):null;
   if(!iso||iso>when)return fail();
   when=iso;input=input.replace(explicit[0][0],' ').trim();plain=fold(input);
  }
  if(relative[0]==='ontem')when=new Date(dateMs(when)-oneDay).toISOString().slice(0,10);
  if(relative.length){input=input.replace(/\b(?:hoje|ontem)\b/gi,' ').trim();plain=fold(input);}
  let payment='Não informado';
  const payMatch=plain.match(/(?:\bno |\bna |\bem |\bpor )?\b(pix|debito|credito|dinheiro)\b$/);
  if(payMatch){
   payment={pix:'Pix',debito:'Débito',credito:'Crédito',dinheiro:'Dinheiro'}[payMatch[1]];
   input=input.slice(0,payMatch.index).replace(/\s*[,;]\s*$/,'').trim();
  }
  if(/\b(?:pix|debito|credito|dinheiro|cartao)\b/.test(fold(input)))return fail();
  const parts=[...input.matchAll(/(?:R\$\s*)?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{2}(?!\d))?/gi)];
  if(parts.length!==1)return fail();
  const [m]=parts,before=input.slice(0,m.index),after=input.slice(m.index+m[0].length);
  if(/[-+.,/]\s*$/.test(before)||/^\s*[-+,./]/.test(after)||/^[a-zà-ÿ]/i.test(after))return fail();
  const [units,dec='00']=m[0].replace(/^R\$\s*/i,'').replace(/\./g,'').split(',');
  const cents=Number(units)*100+Number(dec);
  if(!Number.isSafeInteger(cents)||cents<=0||cents>100000000)return fail();
  const description=(before+' '+after).replace(/^(?:\s*(?:gastei|paguei|comprei)\b[ ,]*)?/i,'').trim()
   .replace(/^(?:com|no|na|em|de|do|da|para)\s+/i,'').replace(/\s+/g,' ').trim();
  if(!/^[\p{L}][\p{L}\s'’&()\-]{1,89}$/u.test(description))return fail();
  return {cents,date:when,payment,description:description[0].toLocaleUpperCase('pt-BR')+description.slice(1)};
 }
 function conflict(candidate,other){
  if(candidate?.kind!=='purchase'||other?.kind!=='purchase'||candidate.countAsExpense===false||other.countAsExpense===false)return false;
  if((candidate.source==='Chat do Personal')===(other.source==='Chat do Personal'))return false;
  if(candidate.payment==='Dinheiro'||other.payment==='Dinheiro')return false;
  const a=dateMs(candidate.date),b=dateMs(other.date);
  return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=3*oneDay
   &&Math.round(Number(candidate.value)*100)===Math.round(Number(other.value)*100);
 }
 function mount({read,insert,undo,category,format,readFile,reviewFile}){
  const $=id=>document.getElementById(id);
  const dialog=$('pfQuickDialog'),launch=$('pfQuickLaunch'),form=$('pfQuickForm');
  if(!dialog||!launch||!form)return;
  const input=$('pfQuickText'),status=$('pfQuickReply'),submit=$('pfQuickSend'),undoButton=$('pfQuickUndo'),override=$('pfQuickOverride');
  const thread=$('pfQuickThread'),bubble=$('pfQuickSent'),sent=$('pfQuickSentText'),sentTime=$('pfQuickSentTime');
  let saving=false,confirmation=null,latest=null,captureKind=null;
  const end=()=>{if(thread)thread.scrollTop=thread.scrollHeight;};
  const say=s=>{status.textContent=s;end();};
  const showSent=value=>{
   if(!bubble||!sent||!sentTime)return;
   sent.textContent=value.trim();
   sentTime.textContent=new Intl.DateTimeFormat('pt-BR',{timeZone:zone,hour:'2-digit',minute:'2-digit'}).format(new Date());
   bubble.hidden=false;end();
  };
  launch.addEventListener('click',()=>{if(!dialog.open){dialog.showModal();input.focus();end();}});
  $('pfQuickClose').addEventListener('click',()=>dialog.close());
  const resetConflict=()=>{confirmation=null;override.hidden=true;};
  dialog.addEventListener('close',()=>{resetConflict();launch.focus();});
  input.addEventListener('input',()=>{if(!input.value.trim())captureKind=null;if(confirmation){resetConflict();say('');}});
  if(typeof pfQuickCapture!=='undefined')pfQuickCapture.mount({dialog,input,say,readFile,reviewFile,setDraft(value,kind){
   resetConflict();input.value=value;captureKind=kind;input.focus();
  }});
  function saveMessage(confirmed=false){
   if(saving||!input.value.trim())return;
   const value=input.value;
   let parsed=parse(value);
   // Android keyboard speech can spell the amount instead of using digits.
   if(parsed.error&&value.length<=150&&!/[<>\r\n\u0000-\u001f\u007f]/.test(value)&&typeof pfQuickCapture!=='undefined'){
    const normalized=pfQuickCapture.normalizeVoice(value);
    if(normalized!==value&&!/\b(?:real|reais|centavos?)\b/i.test(normalized))parsed=parse(normalized);
   }
   showSent(value);
   if(parsed.error){say(parsed.error);return;}
   const all=read(),row={id:crypto.randomUUID(),...parsed,value:parsed.cents/100,month:parsed.date.slice(0,7),
    source:'Chat do Personal',kind:'purchase',countAsExpense:true,category:category(parsed.description),createdAt:new Date().toISOString()};
   delete row.cents;
   const looksSameReceipt=x=>captureKind==='receipt'&&x.source==='Chat do Personal'&&x.countAsExpense!==false
    &&x.date===row.date&&Math.round(Number(x.value)*100)===Math.round(row.value*100)
    &&(row.description==='Compra'||fold(x.description||'')===fold(row.description));
   if(all.some(x=>conflict(row,x)||looksSameReceipt(x))&&!(confirmed&&confirmation?.value===value&&confirmation.snapshot===all)){
    confirmation={value,snapshot:all};override.hidden=false;
    say('Já existe um gasto de '+format(row.value)+' com data próxima. Se for uma compra diferente, confirme.');return;
   }
   saving=true;submit.disabled=true;
   try{
    insert(row);latest=row.id;input.value='';captureKind=null;resetConflict();undoButton.hidden=false;
    say('Salvo neste aparelho: '+format(row.value)+' · '+row.description+' · '+row.category+' · '+row.payment+'.');
   }catch(e){say(e.message||'Não foi possível salvar. Nenhum envio foi confirmado.');}
   finally{saving=false;submit.disabled=false;}
  }
  form.addEventListener('submit',e=>{e.preventDefault();saveMessage();});
  override.addEventListener('click',()=>saveMessage(true));
  undoButton.addEventListener('click',()=>{
   if(!latest||saving)return;
   try{undo(latest);latest=null;undoButton.hidden=true;say('Lançamento desfeito. Ele não entra mais no total.');}
   catch(e){say(e.message||'Não foi possível desfazer.');}
  });
 }
 return {parse,conflict,mount};
})();
if(typeof module!=='undefined')module.exports=pfQuickExpense;
