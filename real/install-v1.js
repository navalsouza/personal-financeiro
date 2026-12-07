(()=>{
 if(location.origin!=='https://personal-financeiro.pages.dev'||!location.pathname.startsWith('/real/'))return;
 const button=document.getElementById('pfInstall'),status=document.getElementById('pfInstallStatus');
 let promptEvent=null;
 const installed=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 const update=()=>{if(installed()){button.hidden=true;status.textContent='Aplicativo aberto em modo instalado.'}else{button.hidden=false;status.textContent=promptEvent?'Instalação disponível neste navegador.':'Para instalar, use o menu do navegador ou o botão de instalação.'}};
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();promptEvent=e;update()});
 window.addEventListener('appinstalled',()=>{promptEvent=null;button.hidden=true;status.textContent='Instalação concluída.'});
 button.addEventListener('click',async()=>{
  if(!promptEvent){alert('No Chrome: abra o menu de três pontos e escolha Instalar aplicativo ou Adicionar à tela inicial. No iPhone/iPad, abra no Safari, toque em Compartilhar e Adicionar à Tela de Início. Se estiver em um navegador dentro de outro aplicativo, abra diretamente no Chrome ou Safari.');return}
  const p=promptEvent;promptEvent=null;
  try{await p.prompt();const result=await p.userChoice;if(result.outcome==='accepted'){button.hidden=true;status.textContent='Instalação solicitada.'}else update()}catch{update()}
 });
 update();
 if('serviceWorker'in navigator){
  navigator.serviceWorker.register('/real/sw.js',{scope:'/real/'}).catch(()=>{status.textContent='Instalação offline não disponível. Você ainda pode usar o site conectado.'});
 }
})();