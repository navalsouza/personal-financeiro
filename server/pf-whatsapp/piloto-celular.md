# Teste controlado no celular

Estado: não publicado. O webhook oficial já verificou a conexão da Meta e respondeu com sucesso a um evento fictício. Esse resultado não certifica lançamento ou resposta no WhatsApp real.

## Antes de qualquer publicação
1. Revisar os requisitos do painel de publicação do app da Meta. O painel pede um URL público da política de privacidade. Confirmar um canal de contato que o responsável autorize a expor, revisar o texto e testar o URL antes de configurar o campo. A rota /privacidade do Worker é pública apenas no modo piloto com contato autorizado em PF_WA_PUBLIC_CONTACT. Antes de divulgar essa rota, aplique a migração piloto no banco de teste e verifique a tarefa diária de limpeza.
2. Confirmar se o número fornecido pela Meta pode permanecer como número de teste após a publicação. Não registrar número próprio de produção ou cartão para contornar uma limitação; interromper e registrar se a Meta exigir um deles.
3. Manter apenas os eventos necessários ao teste; o receptor ignora todos os campos diferentes de `messages` e não responde a usuários não autorizados. Validar conta e número de destino, e vincular só um telefone participante confirmado pelo dono. Guardar credenciais temporárias somente no cofre do ambiente de teste.
4. Habilitar `PF_WA_MODE=pilot` e `PF_WA_PILOT_UNTIL` em UTC, no máximo 24 horas no futuro. Usar o banco isolado e vazio de homologação. Manter `PF_WA_RECEIPTS=false` até ter um token restrito ao número de teste. Não alterar DNS, app ou banco de produção.
5. O acesso ao painel de teste precisa de uma conta Google autorizada e uma origem exclusiva. Sem isso, verificar apenas a contagem e o estado do recibo no banco de teste. Não alegar validação no Personal em dois aparelhos antes de observá-la nessa etapa.

## Execução
- Abrir a janela de teste somente depois da autorização de publicação e da confirmação do telefone.
- Do celular autorizado, enviar exatamente `TESTE 87,40 mercado no Pix.`. Verificar uma nova linha com valor fictício correto e uma única confirmação. A resposta de associação da Meta indica aceitação, não leitura; confirmar a chegada na conversa separadamente.
- A amostra opcional `TESTE mercado sem valor.` deve retornar “Não registrei”, sem despesa nova. Uma mensagem diferente das duas não deve gravar ou responder. Reentrega do mesmo evento mantém um só lançamento e um só recibo. Uma segunda compra deliberadamente enviada é outro evento.
- Encerrar a janela ao validar: desligar o recebedor e o envio, revogar credencial temporária quando cabível e retirar o telefone da lista de teste. Conferir a contagem de lançamentos sem divulgar detalhes. A limpeza diária remove da base ativa apenas linhas fictícias marcadas com pilot=1 que tenham mais de sete dias. Não executar em bancos existentes de produção.

### Confirmação no WhatsApp

O estado `sent` indica que a Meta aceitou a resposta e devolveu um identificador da mensagem, não que ela foi entregue ou lida. Uma gravação fica preservada mesmo se a resposta falhar. Não reenviar automaticamente uma resposta inconclusiva: o provedor pode tê-la aceitado antes de terminar a conexão.

No banco isolado de homologação, a migração `migrate-staging-receipt-diagnostics.sql` e a variável `PF_WA_PILOT_RECEIPT_DIAGNOSTICS=true` habilitam somente código HTTP, código/subcódigo numérico e classe da resposta. Não armazenam texto de erro, token, telefone nem identificador de mensagens recebidos da Meta. Não ativar na produção.
