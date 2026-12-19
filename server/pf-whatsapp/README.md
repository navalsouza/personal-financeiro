# WhatsApp → Personal Financeiro: fase de homologação
Esta mudança não habilita o canal. O painel fica escondido com `PF_WA_ENDPOINT=''` e o Worker só aceita tráfego com `PF_WA_ENABLED=true`. Use D1 novo, perfil de teste, dados fictícios e origem/credencial Google exclusivas da homologação. Não ligue este código ao D1 de resumos nem ao Drive.

## Fluxo isolado
- Vinculação administrativa individual: `PF_WA_SENDER` (remetente autorizado), `META_WABA_ID` e `META_PHONE_NUMBER_ID` (conta/número destinatário), `PF_GOOGLE_SUB` e `PF_GOOGLE_AUD` (dono do Personal). Não vincular por nome ou e-mail. Usar um número dedicado da plataforma oficial, nunca exportar conversas. Se a Meta entregar identificador de usuário sem telefone ao perfil configurado, guardar a integração desativada até adaptar e validar o vínculo.
- A assinatura é verificada no corpo bruto antes de ler o texto. A chave de deduplicação deriva do ID, não do conteúdo. O D1 retém o gasto estruturado e o mínimo de metadados; não retém corpo original, token, número do remetente nem anexos. A consulta do mês é só leitura e não serve a Central, Barraca ou Estoque.
- A resposta do WhatsApp é opcional na configuração. “Registrado” só é emitido depois da gravação; falha incerta no envio não desfaz a gravação e não dispara um segundo recibo automático. A marca de entrega local não é prova de leitura ou de entrega no celular. A tabela identifica respostas não confirmadas sem registrar dados de mensagens em logs. Não configurar redirecionamento de token nem serviços de terceiros. Mantenha verificação de acesso e de origem.
- O app consulta ao voltar à tela, ao reconectar e de minuto em minuto enquanto aberto. A autenticação segue a sessão Google que já existe no Personal, não fica no armazenamento do navegador e pode pedir nova autorização quando expira. O painel mostra o mês civil de Brasília. Os gastos são exibidos separados do saldo e do extrato. Na revisão de extrato, compras de mesmo valor e com até três dias corridos de diferença ficam desmarcadas e mostram as possíveis correspondências, mesmo com nome diferente ou na virada do mês. Dinheiro, tarifas, estornos e parcelas não são conciliados como se fossem a compra original. Até seis meses relevantes e 100 entradas por mês são consultados; ausência, falha ou truncamento não é tratado como evidência de que não há coincidências. O extrato fica no navegador (a consulta envia somente a competência). Nenhum lançamento é apagado, vinculado ou somado automaticamente por essa regra.

## Validação e próximos passos
```sh
npm ci --prefix server/pf-whatsapp
node tests/whatsapp-intake.test.mjs
npm install --no-save --package-lock=false playwright@1.56.1
npx playwright install chromium
node tests/whatsapp-browser.test.mjs
```
Os testes usam SQLite isolado, uma réplica de autenticação e uma réplica de resposta da Meta. Em homologação conectada, preparar a conta de teste da Meta, um destinatário fictício autorizado e os segredos `META_VERIFY_TOKEN`, `META_APP_SECRET`, `META_ACCESS_TOKEN`, `PF_GOOGLE_SUB` e `PF_WA_SENDER` no provedor, nunca no GitHub ou no navegador. Confirmar a versão ativa da Graph API no painel Meta para `META_GRAPH_VERSION`. Habilitar apenas essa origem e credencial Google de teste. O Personal publicado tem trava de origem e caminho: um build de homologação deve usar hostname/credencial próprios e ajustar somente nesse build a trava do aplicativo, a política de conexão (CSP), `PF_WA_ENDPOINT` e o OAuth, sem copiar armazenamento ou vincular Drive real. Verificar com os apps fechados e repetir com rede interrompida. Nenhum segredo ou infraestrutura é criado por este PR.

Antes de produção: validar entrega/recebimento real, definir correção/estorno auditável, exportação e retenção, concluir conciliação com extratos antigos e novos (incluindo descrições diferentes, datas de compensação e compras reais iguais), e só então ligar os totais combinados. O banco histórico e o formato existente de backups não mudam nesta fase.

Referências oficiais: [Plataforma WhatsApp Business](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/), [validação de Webhooks](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/).

A etapa com celular tem um [roteiro de piloto](piloto-celular.md) e um [rascunho de aviso de privacidade](privacidade-piloto-rascunho.md). Não publicar o aviso incompleto ou o app Meta com acesso ao simulador de terceiros. O modo piloto é opt-in e aceita somente os dois textos de teste durante a janela configurada.

### Compilação isolada da interface

`PF_STAGE_GOOGLE_CLIENT_ID=<ID exclusivo de teste> node scripts/build-whatsapp-homologacao.mjs <pasta vazia>`

O resultado é destinado somente a `https://pf-wa-app-homologacao.pages.dev/real/`. O Worker de teste deve aceitar unicamente essa origem, um cliente Google exclusivo do teste e o identificador Google verificado do titular. O cliente usa login por identidade, sem Drive. A página de teste usa chave local e cache de instalação independentes e não inicia integração com a Central ou com serviços financeiros reais. Não publique um build com um ID fictício ou do app de produção. O build inclui apenas recursos estáticos, nunca uma amostra do banco nem credenciais de servidor.

O teste `node tests/whatsapp-homologacao-browser.test.mjs` usa esse build com uma identidade de teste e banco SQLite descartável. Ele verifica uma compra única nas visualizações móvel e desktop (sem recarregar), retorno da rede, rejeição da sessão sem manter despesas na tela e preservação do armazenamento. Opcionalmente, `PF_WA_TEST_RECORD` recebe os campos estruturados de uma única amostra fictícia já conferida no banco isolado. O teste nunca consulta serviços de produção nem publica a amostra.

O painel privado do ChatGPT pode consultar a base de homologação, sem usar OAuth Google nem o Drive, por meio de `/v1/pilot-private-view`. O canal fica fechado sem a variável `PF_WA_SITE_KEY_SHA256` no Worker de teste. O painel hospedado deve ter acesso apenas do proprietário e guardar a chave somente em um segredo de servidor. A ponte nunca serve pedidos do navegador, alterações, entradas não marcadas como piloto, outros bancos ou registros fictícios com mais de sete dias.
