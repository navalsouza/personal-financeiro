# Aviso de privacidade: Personal Financeiro Teste

**Rascunho para revisão. Não publicar sem definir o contato do responsável e confirmar as condições de retenção e exclusão. Não descreve o Personal Financeiro em produção.**

## O que este teste faz

O Personal Financeiro Teste verifica se uma mensagem fictícia enviada a um número de teste do WhatsApp vira um lançamento de teste e se o aplicativo consegue confirmar o recebimento. O número do teste não é um canal para registrar compras reais. Não envie extratos, comprovantes, dados bancários, documentos, senhas ou informações de outras pessoas.

## Quais informações são usadas

O teste usa o telefone autorizado para identificar o participante e responder pelo WhatsApp. Para as mensagens de exemplo aceitas, o ambiente de teste armazena o valor e a descrição fictícios, a data, a categoria, o meio de pagamento e o estado do recebimento. Um identificador derivado da mensagem impede que uma reentrega conte como nova compra. O servidor não grava o texto integral das conversas nem anexos. Ele só recebe informações encaminhadas pela plataforma sobre a interação com o número de teste; não acessa suas demais conversas, contatos ou grupos.

As mensagens passam pela plataforma WhatsApp Business da Meta. O receptor e a base separada de teste são hospedados na Cloudflare. Se a tela do Personal de homologação for usada, a conta Google serve para verificar quem pode consultá-la; isso não conecta nem altera seu Google Drive de produção. Os dados de teste não são enviados à Barraca, ao Estoque ou à Central Financeira.

## Contato, retenção e pedidos de exclusão

Antes de publicar este aviso, inserir o **contato público autorizado do responsável pelo teste** e o **prazo de retenção acordado**, incluindo como o responsável verifica um pedido, fecha o teste, elimina cópias sob seu controle e responde ao participante. Mensagens mantidas no WhatsApp seguem as configurações e os serviços da Meta.
