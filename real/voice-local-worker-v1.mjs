const model='onnx-community/whisper-small';
const revision='36050c46d777d46dc4b5f43f6d90574fc38f8732';
const maxSamples=16_000*16;

let engine,busy=false;
self.onmessage=async ({data})=>{
 const {id,pcm}=data??{};
 if(busy||!Number.isSafeInteger(id)||id<1||!(pcm instanceof Float32Array)||pcm.length<4000||pcm.length>maxSamples)return;
 busy=true;
 try{
  if(!engine){
   self.postMessage({id,stage:'model'});
   const {env,pipeline}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js');
   env.allowLocalModels=false;
   env.useBrowserCache=true;
   env.backends.onnx.wasm.numThreads=1;
   env.backends.onnx.wasm.proxy=false;
   env.backends.onnx.wasm.wasmPaths='https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/';
   engine=await pipeline('automatic-speech-recognition',model,{revision,device:'wasm',dtype:'q8'});
  }
  self.postMessage({id,stage:'transcribe'});
  const result=await engine(pcm,{language:'portuguese',task:'transcribe',do_sample:false,max_new_tokens:70});
  self.postMessage({id,text:String(result?.text??'').trim().slice(0,250)});
 }catch{
  self.postMessage({id,failed:true});
 }finally{busy=false;}
};
