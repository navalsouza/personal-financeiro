'use strict';
const pfVoiceLocal=(()=>{
 const workerURL='/real/voice-local-worker-v1.mjs',hertz=16_000,seconds=14;
 const Audio=globalThis.AudioContext??globalThis.webkitAudioContext;
 const Offline=globalThis.OfflineAudioContext??globalThis.webkitOfflineAudioContext;
 const supported=()=>!!(Audio&&Offline&&globalThis.Worker&&globalThis.MediaRecorder&&navigator.mediaDevices?.getUserMedia);
 const fallback='Você ainda pode digitar ou ditar com Windows + H.';
 function create({dialog,say,onText,onState}){
  let session=null,worker=null,serial=0;
  const current=s=>session===s&&dialog.open&&!document.hidden;
  function release(s){
   clearTimeout(s.timer);
   s.stream?.getTracks().forEach(track=>track.stop());
   s.stream=null;
   if(s.audio){void s.audio.close().catch(()=>{});s.audio=null;}
  }
  function end(s,message,resetWorker=false){
   if(s!==session)return;
   session=null;
   if(s.recorder?.state==='recording')try{s.recorder.stop();}catch{}
   release(s);s.chunks.length=0;
   if(resetWorker){worker?.terminate();worker=null;}
   onState('');
   if(message&&dialog.open)say(message);
  }
  function cancel(message){
   if(session)end(session,message,true);
   else if(worker){worker.terminate();worker=null;}
  }
  function fail(s,reason){end(s,reason+' '+fallback,true);}
  async function prepare(s){
   if(!current(s)||s.phase!=='reading')return;
   clearTimeout(s.timer);
   s.stream?.getTracks().forEach(track=>track.stop());s.stream=null;
   const blob=new Blob(s.chunks,{type:s.recorder.mimeType});s.chunks.length=0;
   if(!blob.size||blob.size>3_000_000){fail(s,'Não recebi áudio utilizável.');return;}
   try{
    s.timer=setTimeout(()=>fail(s,'Não consegui preparar o áudio.'),8000);
    const bytes=await blob.arrayBuffer();
    if(!current(s))return;
    const decoded=await s.audio.decodeAudioData(bytes);
    if(!current(s))return;
    if(decoded.duration<.25||decoded.duration>seconds+2)throw Error();
    const length=Math.ceil(decoded.duration*hertz);
    const target=new Offline(1,length,hertz),source=target.createBufferSource();
    source.buffer=decoded;source.connect(target.destination);source.start();
    const pcm=(await target.startRendering()).getChannelData(0);
    if(!current(s))return;
    let sum=0;
    for(const sample of pcm)sum+=sample*sample;
    if(!Number.isFinite(sum)||Math.sqrt(sum/pcm.length)<.0015){fail(s,'Não ouvi fala. Confira se o microfone está ligado.');return;}
    release(s);
    if(!worker){
     worker=new Worker(workerURL,{type:'module',name:'personal-voz-local'});
     worker.onmessage=({data})=>{
      const now=session;if(!now||!current(now)||data?.id!==now.id)return;
      if(data.stage==='model'){say('Preparando o reconhecimento local. Na primeira vez, o Personal baixa o modelo de voz (cerca de 270 MB). O áudio não sai do PC.');return;}
      if(data.stage==='transcribe'){say('Transcrevendo neste computador…');return;}
      if(data.failed){fail(now,'Não consegui carregar ou executar o reconhecimento local.');return;}
      const result=typeof data.text==='string'?data.text.trim():'';
      end(now);
      if(result)onText(result,now.before);
      else say('Não consegui transcrever essa frase. Tente falar um gasto de cada vez.');
     };
     worker.onerror=e=>{
      e.preventDefault();
      if(session)fail(session,'O reconhecimento local não iniciou.');
      else{worker?.terminate();worker=null;}
     };
    }
    s.timer=setTimeout(()=>fail(s,'O reconhecimento demorou demais.'),180_000);
    say('Preparando a transcrição local…');
    worker.postMessage({id:s.id,pcm},[pcm.buffer]);
   }catch{if(current(s))fail(s,'Não consegui processar o áudio do microfone.');}
  }
  function stop(s){
   if(!current(s)||s.phase!=='recording')return;
   clearTimeout(s.timer);s.phase='reading';onState('reading');
   say('Preparando o áudio para transcrever…');
   try{s.recorder.stop();s.timer=setTimeout(()=>fail(s,'O microfone não encerrou a captura.'),3000);}
   catch{fail(s,'O microfone parou antes de concluir.');}
  }
  async function toggle(before){
   if(session){
    if(session.phase==='recording')stop(session);
    else cancel('Ditado cancelado.');
    return;
   }
   if(!supported()||!dialog.open)return;
   const s={id:++serial,phase:'permission',before,chunks:[],size:0};
   session=s;onState('permission');say('Permita o microfone para ditar neste computador.');
   try{
    s.timer=setTimeout(()=>{if(current(s))fail(s,'O microfone não respondeu.');},30_000);
    const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false});
    if(!current(s)){stream.getTracks().forEach(t=>t.stop());return;}
    clearTimeout(s.timer);s.stream=stream;
    s.audio=new Audio();
    s.recorder=new MediaRecorder(stream);
    s.recorder.ondataavailable=e=>{
     if(!current(s)||!e.data?.size)return;
     s.size+=e.data.size;
     if(s.size>3_000_000){fail(s,'A captura excedeu o limite de áudio.');return;}
     s.chunks.push(e.data);
    };
    s.recorder.onstop=()=>void prepare(s);
    s.recorder.onerror=()=>{if(current(s))fail(s,'A gravação do microfone falhou.');};
    s.recorder.start(250);s.phase='recording';onState('recording');
    say('Ouvindo… Fale o gasto e clique no microfone de novo quando terminar.');
    s.timer=setTimeout(()=>stop(s),seconds*1000);
   }catch(e){
    if(!current(s))return;
    const reason=e?.name==='NotAllowedError'?'A permissão do microfone foi negada. Libere o acesso nas configurações deste site.'
     :e?.name==='NotFoundError'?'Não encontrei um microfone no computador.':'Não consegui abrir o microfone.';
    fail(s,reason);
   }
  }
  return {toggle,cancel};
 }
 return {supported,create};
})();
