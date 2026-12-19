# personal-financeiro
Aplicativo de gestão financeira pessoal

### Lançar gasto por frase
Em /real/, toque em **Lançar gasto** e escreva, por exemplo, `87,40 no mercado no Pix`. O recurso entende um gasto por vez, permite indicar “ontem”, e usa a categoria conhecida do estabelecimento quando disponível. Não usa serviço externo para interpretar a frase. Guarda somente o lançamento estruturado e usa a sincronização do Google Drive já configurada no aplicativo. Coincidências de valor e data com outra origem pedem revisão; **Desfazer último** mantém o registro para histórico, mas o retira do total.

No chat, o clipe abre PDF, imagem JPEG/PNG ou câmera para digitalizar o comprovante. A leitura é feita no aparelho; o arquivo não é anexado ao histórico nem enviado ao Drive. Confira a sugestão antes de enviar. O microfone transcreve em português quando o navegador oferece suporte; o processamento local tem preferência. Sem suporte, use o ditado do teclado. Quando a alternativa online está disponível, o navegador só é acionado depois de você escolher iniciar.

### Ditado do chat no Windows
O microfone do chat usa a permissão de captura do navegador e transcreve no PC, sem Web Speech ou conta externa. O primeiro uso baixa os arquivos do modelo multilíngue Whisper Small (cerca de 270 MB incluindo o motor). Só esses arquivos públicos ficam no cache; o áudio da gravação fica em memória e não é enviado. Clique novamente no microfone para terminar a frase. Confira o rascunho e toque em enviar para registrar o gasto. O fluxo de transcrição do Android não foi alterado nesta versão.
