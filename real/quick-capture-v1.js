/* Capture only makes an editable draft. Never writes to the ledger, stores audio or uploads files. */
'use strict';
const pfQuickCapture=(()=>{
 const fold=x=>String(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const zone='America/Sao_Paulo';
 const makeDate=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
 function dateISO(day){
  const m=String(day).match(/^(0[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])\/(20\d\d)$/);
  if(!m)return null;
  const iso=m[3]+'-'+m[2]+'-'+m[1],d=new Date(iso+'T00:00:00Z');
  return Number.isFinite(+d)&&d.toISOString().slice(0,10)===iso?iso:null;
 }
 const moneyPattern='(?:[0-9]{1,3}(?:\\.[0-9]{3})+|[0-9]{1,7}),[0-9]{2}';
 const moneyOnly=new RegExp('^(?:r\\$\\s*)?('+moneyPattern+')$','i');
 const totalLine=/^(?:valor\s+total(?:\s+(?:da\s+(?:nota|venda|compra)|do\s+documento|a\s+pagar|pago))?|total\s+(?:geral|a\s+pagar|da\s+(?:compra|venda|nota)|pago)|valor\s+(?:a\s+pagar|pago)|total)\s*(?::|=)?\s*/;
 const bad=/\b(?:extrato bancario|fatura (?:de|do) cartao|fatura ourocard|total da fatura|contracheque|bilhete de pagamento|resumo da fatura|boleto bancario|nota de devolucao|estorno|cancelamento)\b/;
 function receipt(lines,at=new Date()){
  if(!Array.isArray(lines))return null;
  const raw=lines.slice(0,250).map(x=>String(x).trim().replace(/\s+/g,' ').slice(0,220)).filter(Boolean);
  const rows=raw.map(fold);
  if(rows.slice(0,12).some(x=>bad.test(x)))return {unsupported:true};
  const amounts=new Set(),dates=new Map(),pay=new Set();
  let description='';
  for(let i=0;i<rows.length;i++){
   const row=rows[i],match=row.match(totalLine);
   if(match&&(!row[match[0].length]||!/[a-z]/.test(row[match[0].length])||row.slice(match[0].length).startsWith('r$'))){
    const remainder=row.slice(match[0].length).trim().replace(/^\(r\$\)\s*[:=]?\s*/,'');
    const n=(remainder||rows[i+1]||'').match(moneyOnly);
    if(n){const cents=Number(n[1].replace(/\./g,'').replace(',',''));if(cents>0&&cents<=100000000)amounts.add(cents);}
   }
   if(!description&&/^(?:estabelecimento|emitente|nome fantasia|loja)\s*:\s*/.test(row)){
    const candidate=raw[i].slice(raw[i].indexOf(':')+1).trim();
    if(/^[\p{L}][\p{L}\s'’&()\-]{1,55}$/u.test(candidate))description=candidate;
   }
   if(/^(?:data|emissao|emitido em|data de emissao|data da compra)(?:\s|:)/.test(row)){
    for(const m of row.matchAll(/\b\d{2}\/\d{2}\/20\d{2}\b/g)){
     const iso=dateISO(m[0]);if(iso&&iso<=makeDate.format(at))dates.set(iso,m[0]);
    }
   }
   const p=row.match(/^(?:(?:forma|meio)(?:\s+de)?\s+pagamento\s*[:=-]?\s*)?(?:cartao\s+(?:de\s+)?)?(pix|debito|credito|dinheiro)(?:\s*(?::|r\$|\d|$))/);
   if(p)pay.add({pix:'no Pix',debito:'no débito',credito:'no crédito',dinheiro:'em dinheiro'}[p[1]]);
  }
  const cents=amounts.size===1?[...amounts][0]:null,date=dates.size===1?[...dates.values()][0]:null;
  return {cents,date,description,payment:pay.size===1?[...pay][0]:''};
 }
 const scale=['zero','um','dois','tres','quatro','cinco','seis','sete','oito','nove','dez','onze','doze','treze','quatorze','quinze','dezesseis','dezessete','dezoito','dezenove'];
 const tens=['vinte','trinta','quarenta','cinquenta','sessenta','setenta','oitenta','noventa'];
 const hundreds=['cento','duzentos','trezentos','quatrocentos','quinhentos','seiscentos','setecentos','oitocentos','novecentos'];
 const words=[...scale,...tens,...hundreds,'cem','mil','catorze','uma','duas','duzentas','trezentas','quatrocentas','quinhentas','seiscentas','setecentas','oitocentas','novecentas'];
 function smallNumber(raw){
  if(/^\d{1,7}$/.test(raw))return Number(raw);
  const text=raw.replace(/\buma\b/g,'um').replace(/\bduas\b/g,'dois').replace(/\bcatorze\b/g,'quatorze').replace(/centas\b/g,'centos');
  if(text==='cem')return 100;
  const pieces=text.split(' e ');
  if(pieces.length>3)return null;
  const val=x=>scale.includes(x)?scale.indexOf(x):tens.includes(x)?(tens.indexOf(x)+2)*10:hundreds.includes(x)?(hundreds.indexOf(x)+1)*100:null;
  const vals=pieces.map(val);
  if(vals.some(v=>v===null))return null;
  const order=x=>x>=100?3:x>=20?2:1;
  if(vals.length>1&&(vals.slice(1).some((v,i)=>order(v)>=order(vals[i])||vals[i]===0||v===0)||vals[0]===100&&pieces[0]!=='cento'))return null;
  if(text==='cento')return null;
  return vals.reduce((a,b)=>a+b,0);
 }
 function spokenNumber(raw){
  const s=fold(raw.trim());
  if(/\bmil\b/.test(s)){
   const m=s.match(/^(.*?)\bmil\b(?:\s+(?:e\s+)?(.+))?$/),a=m?.[1].trim(),b=m?.[2];
   if(!m)return null;
   const hi=a?smallNumber(a):1,lo=b?smallNumber(b):0;
   return hi!==null&&hi>0&&hi<1000&&lo!==null&&lo<1000?hi*1000+lo:null;
  }
  return smallNumber(s);
 }
 const term='(?:'+words.join('|')+'|[0-9]{1,7})';
 const number='\\b'+term+'(?:\\s+(?:e\\s+)?'+term+')*';
 const voiceMoney=new RegExp('('+number+')\\s+rea(?:l|is)\\b(?:\\s+(?:e\\s+)?('+number+')\\s+centavos?\\b)?','iu');
 function normalizeVoice(raw){
  const text=String(raw).trim().replace(/\s+/g,' ').slice(0,150);
  if(!text)return '';
  if(/\d,\d{2}\s+rea(?:l|is)\b/i.test(text)&&!(/\bcentavos?\b/i.test(text)))
   return text.replace(/(\d,\d{2})\s+rea(?:l|is)\b/i,'$1');
  const match=text.match(voiceMoney);
  if(!match)return text;
  const trailing=text.slice(match.index+match[0].length);
  if(!match[2]&&(new RegExp('^\\s+(?:e\\s+)?'+term+'\\b','iu').test(trailing)||/\bcentavos?\b/i.test(trailing)))return text;
  if(/[,.]\s*$/.test(text.slice(0,match.index)))return text;
  const whole=spokenNumber(match[1]),cents=match[2]?spokenNumber(match[2]):0;
  if(whole===null||cents===null||cents>99||whole*100+cents<=0||whole*100+cents>100000000)return text;
  return text.slice(0,match.index)+whole+','+String(cents).padStart(2,'0')+trailing;
 }
 function mount({dialog,input,say,setDraft,readFile,reviewFile}){
  const $=id=>document.getElementById(id);
  const attach=$('pfQuickAttach'),menu=$('pfQuickAttachMenu'),mic=$('pfQuickMic'),panel=$('pfQuickVoicePanel');
  if(!attach||!menu||!mic||!panel)return;
  const start=$('pfQuickVoiceStart'),voiceNote=$('pfQuickVoiceNote');
  // Keep the Android renderer away from the browser speech service.
  // Keyboard dictation is managed by Android and enters text like typing.
  const android=/Android/i.test(navigator.userAgent)||navigator.userAgentData?.platform==='Android';
  const windows=/Windows/i.test(navigator.userAgent)||navigator.userAgentData?.platform==='Windows';
  const windowsHelp='Para ditar sem o navegador, clique no campo da mensagem e pressione Windows + H.';
  const help=()=>windows?windowsHelp:'Use o microfone do teclado ou digite.';
  const withDeadline=(work,ms)=>{
   let timer;
   return Promise.race([Promise.resolve().then(work),new Promise(resolve=>{timer=setTimeout(()=>resolve(undefined),ms);})]).finally(()=>clearTimeout(timer));
  };
  const Speech=android?null:(window.SpeechRecognition||window.webkitSpeechRecognition);
  const options={langs:['pt-BR'],processLocally:true};
  let job=0,reading=false,checking=false,active=null,watch=null,voiceMode='',localState='';
  const local=windows&&typeof pfVoiceLocal!=='undefined'&&pfVoiceLocal.supported()?pfVoiceLocal.create({
   dialog,say,
   onState(next){
    localState=next;setMic(next==='recording');
    if(next&&next!=='recording'){
     mic.setAttribute('aria-label','Cancelar ditado');mic.title='Cancelar ditado';
    }
   },
   onText(text,before){
    if(input.value!==before){say('A voz não substituiu o texto que você digitou.');return;}
    const result=normalizeVoice(text);
    if(result){setDraft(result,'voice');say('Texto transcrito. Confira o valor e a forma de pagamento antes de enviar.');}
   }
  }):null;
  function menuState(open){menu.hidden=!open;attach.setAttribute('aria-expanded',String(open));}
  function panelState(open){panel.hidden=!open;mic.setAttribute('aria-expanded',String(open));}
  function setMic(listening){
   mic.setAttribute('aria-pressed',String(listening));mic.setAttribute('aria-label',listening?'Parar ditado':'Ditar gasto');
   mic.title=listening?'Parar ditado':'Ditar gasto';
  }
  function stop(abort){
   clearTimeout(watch);watch=null;
   const last=active;
   if(abort){active=null;setMic(false);}
   if(last)try{
    if(abort)last.abort();
    else{
     last.stop();
     if(active===last)watch=setTimeout(()=>{if(active===last)stop(true);},2200);
    }
   }catch{if(active===last){active=null;setMic(false);}}
  }
  function cancel(){job++;reading=false;checking=false;menuState(false);panelState(false);stop(true);local?.cancel();}
  attach.addEventListener('click',()=>{if(reading||active||checking||localState)return;panelState(false);const open=menu.hidden;menuState(open);if(open)menu.querySelector('button').focus();});
  dialog.addEventListener('close',cancel);
  dialog.addEventListener('pointerdown',e=>{if(!menu.hidden&&!menu.contains(e.target)&&!attach.contains(e.target))menuState(false);});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&localState)local.cancel('Ditado pausado ao sair do app.');if(document.hidden&&active){stop(true);if(dialog.open)say('Ditado pausado ao sair do app. Toque no microfone para recomeçar.');}});
  dialog.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&(!menu.hidden||!panel.hidden||active||localState)){
    e.preventDefault();e.stopPropagation();stop(true);local?.cancel('Ditado cancelado.');menuState(false);panelState(false);input.focus();
   }
  });
  for(const [button,picker] of [['pfQuickFile','pfQuickFilePicker'],['pfQuickPhoto','pfQuickPhotoPicker'],['pfQuickCamera','pfQuickCameraPicker']]){
   const pick=$(picker);
   $(button).addEventListener('click',()=>{menuState(false);if(!reading&&!active&&!localState&&dialog.open)pick.click();});
   pick.addEventListener('change',async()=>{
    const file=pick.files?.[0];pick.value='';
    if(!file||reading||active||localState||!dialog.open||typeof readFile!=='function')return;
    const revision=++job,before=input.value;
    reading=true;say('Lendo o anexo neste aparelho…');
    try{
     const {lines,bank,notice,isPdf}=await readFile(file);
     if(revision!==job||!dialog.open)return;
     if(before!==input.value){say('O comprovante não substituiu o texto que você digitou.');return;}
     if(notice){say(notice);return;}
     if(bank){say('Confira os dados na revisão antes de importar.');reviewFile(bank,file);return;}
     const result=receipt(lines);
     if(!result||result.unsupported){say('Documento não reconhecido para lançamento. Para faturas, use o PDF original do Ourocard ou um CSV/OFX. Nada foi lançado.');return;}
     if(!result.cents){say(isPdf?'Não reconheci este PDF como fatura compatível nem encontrei um valor único de compra. Se for extrato ou fatura, tente o CSV ou OFX do banco. Nada foi lançado.':'Não achei um total único e claro. Digite o valor da compra no campo abaixo. Nada foi lançado.');return;}
     const amount=(result.cents/100).toFixed(2).replace('.',','),name=result.description||'Compra';
     const words=[amount,name,result.payment,result.date].filter(Boolean).join(' ');
     setDraft(words,'receipt');
     say(result.date?'Confira o valor e a compra no campo abaixo. Toque em enviar para lançar.':'Confira o valor e a descrição. Sem data clara na nota, a sugestão usa hoje. Corrija se precisar e toque em enviar.');
    }catch(e){
     if(revision===job&&dialog.open)say(e?.code==='PF_STATEMENT'?e.message:'Não consegui ler. Tente um PDF, CSV, OFX, JPEG ou PNG de até 10 MB, ou digite o gasto.');
    }finally{if(revision===job)reading=false;}
   });
  }
  function record(local){
   if(!Speech||active||reading||!dialog.open)return;
   const before=input.value;
   let recognizer;
   try{
    recognizer=new Speech();recognizer.lang='pt-BR';recognizer.continuous=false;recognizer.interimResults=false;recognizer.maxAlternatives=1;
    if(local){if(!('processLocally' in recognizer))throw Error();recognizer.processLocally=true;}
    active=recognizer;panelState(false);setMic(true);
    let result=false,error=false;
    recognizer.onresult=e=>{
     if(active!==recognizer||!dialog.open)return;
     const value=normalizeVoice(e.results?.[0]?.[0]?.transcript??'');if(!value)return;
     result=true;
     if(input.value!==before){say('A voz não substituiu o texto que você digitou.');return;}
     setDraft(value,'voice');say('Texto transcrito. Confira e toque em enviar para lançar.');
    };
    recognizer.onerror=e=>{
     if(active!==recognizer)return;
     error=true;
     const reason={
      'not-allowed':'Microfone bloqueado. Permita o acesso nas configurações do site.',
      'audio-capture':'O navegador não encontrou um microfone disponível.',
      'network':'O serviço de ditado do navegador não respondeu.',
      'no-speech':'Não captei uma frase.',
      'service-not-allowed':'O navegador bloqueou o serviço de ditado.'
     }[e.error]||'O ditado do navegador não ficou disponível.';
     stop(true);say(reason+' '+help());
    };
    recognizer.onend=()=>{
     if(active!==recognizer)return;
     active=null;setMic(false);clearTimeout(watch);watch=null;
     if(!result&&!error&&dialog.open)say('Não captei uma frase. Tente: oitenta e sete reais e quarenta centavos no mercado. '+help());
    };
    recognizer.start();
    say('Ouvindo em português… Toque no microfone de novo para parar.');
    watch=setTimeout(()=>{if(active===recognizer){stop(true);if(dialog.open)say('O tempo do ditado terminou. '+help());}},25000);
   }catch{active=null;setMic(false);say('O navegador não iniciou o ditado. '+help());}
  }
  async function chooseVoice(){
   if(checking||reading)return;
   if(local){menuState(false);panelState(false);void local.toggle(input.value);return;}
   if(active){stop(false);return;}
   if(android){
    menuState(false);panelState(false);input.focus();
    say('No Android, toque no microfone do teclado para ditar. Confira o texto e toque em enviar.');
    return;
   }
   if(!Speech){menuState(false);input.focus();say('Este navegador não oferece ditado no chat. '+help());return;}
   menuState(false);
   if(!panel.hidden){panelState(false);return;}
   const revision=++job;
   checking=true;
   let ready='';
   try{if(typeof Speech.available==='function')ready=await withDeadline(()=>Speech.available(options),1800);}catch{}
   if(job!==revision||!dialog.open)return;
   checking=false;
   if(ready==='available'){record(true);return;}
   voiceMode=(ready==='downloadable'||ready==='downloading')&&typeof Speech.install==='function'?'install':'fallback';
   voiceNote.textContent=voiceMode==='install'?'Baixe o pacote de português para ditar sem enviar o áudio ao serviço de reconhecimento.':'O reconhecimento deste navegador pode processar sua voz online. O Personal não guarda nem envia uma gravação.';
   if(windows)voiceNote.textContent+=' '+windowsHelp;
   start.textContent=voiceMode==='install'?'Ativar ditado local':'Iniciar ditado';
   panelState(true);start.focus();
  }
  mic.addEventListener('click',()=>void chooseVoice());
  start.addEventListener('click',async()=>{
   if(checking||reading||!dialog.open)return;
   if(voiceMode==='fallback'){record(false);return;}
   const revision=++job;
   checking=true;start.disabled=true;
   say('Preparando o ditado local em português…');
   try{
    const ok=await withDeadline(()=>Speech.install(options),25000);
    if(job!==revision||!dialog.open)return;
    checking=false;
    if(ok){panelState(false);say('Ditado local pronto. Toque no microfone para começar.');mic.focus();}
    else{voiceMode='fallback';voiceNote.textContent='O pacote local não ficou pronto. O navegador pode processar a voz online.'+(windows?' '+windowsHelp:'');start.textContent='Iniciar ditado';}
   }catch{
    if(job===revision&&dialog.open){checking=false;voiceMode='fallback';voiceNote.textContent='Ditado local indisponível. O navegador pode processar a voz online.'+(windows?' '+windowsHelp:'');start.textContent='Iniciar ditado';}
   }finally{start.disabled=false;}
  });
 }
 return {dateISO,receipt,normalizeVoice,mount};
})();
if(typeof module!=='undefined')module.exports=pfQuickCapture;
