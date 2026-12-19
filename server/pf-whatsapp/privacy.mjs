// A notice for the isolated WhatsApp pilot only. The authorized public contact is runtime config.
const emailPattern=/^[A-Z0-9._+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+$/i;
const escape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function privacyNotice(req,env){
 const headers={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer',
  'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'x-robots-tag':'noindex, noarchive','content-type':'text/html;charset=utf-8'};
 const input=env.PF_WA_PUBLIC_CONTACT;
 if(env.PF_WA_MODE!=='pilot'||typeof input!=='string'||input.length>160||!emailPattern.test(input))return new Response('Not Found',{status:404,headers});
 if(!['GET','HEAD'].includes(req.method))return new Response(null,{status:405,headers:{...headers,allow:'GET, HEAD'}});
 const email=escape(input);
 return new Response(req.method==='HEAD'?null:`<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Política de privacidade | Personal Financeiro Teste</title>
<style>body{font:1rem/1.65 system-ui,sans-serif;color:#182232;background:#f6f8fb;margin:0}main{max-width:43rem;margin:2rem auto;padding:1.4rem;background:#fff;border-radius:14px}h1,h2{line-height:1.25}p{overflow-wrap:anywhere}a{color:#124c9a}:focus-visible{outline:2px solid #124c9a}</style></head><body><main>
<h1>Política de privacidade</h1><p><strong>Personal Financeiro Teste · Piloto fechado do WhatsApp</strong></p>
<p>Este ambiente testa se uma mensagem fictícia enviada ao número de teste pode virar um lançamento de exemplo e receber uma confirmação. Não use este canal para compras reais, comprovantes, dados bancários ou senhas.</p>
<h2>O que usamos</h2>
<p>Usamos o número do participante autorizado para identificar as mensagens do teste e responder. A base de homologação guarda apenas dados estruturados das amostras aceitas: valor e descrição fictícios, data, categoria, meio de pagamento, situação do recibo e uma referência para impedir duplicidade. A base não guarda o texto integral da conversa, o número do participante junto ao lançamento nem anexos. Não acessamos outros chats, grupos ou contatos.</p>
<h2>Onde esses dados passam</h2>
<p>As mensagens são entregues pela plataforma WhatsApp Business da Meta. O receptor e a base isolada do teste são hospedados na Cloudflare. Se o painel restrito de homologação estiver disponível, a identificação Google serve para limitar quem pode consultá-lo. O teste não acessa seu Drive de produção e não envia gastos para a Central Financeira, a Barraca ou o Controle de Estoque.</p>
<h2>Prazo e exclusão</h2>
<p>Os registros fictícios ficam no banco de teste para conferência. A limpeza diária apaga registros de teste com mais de sete dias da base ativa. Cópias gerenciadas pelo provedor e mensagens na Meta ou no seu aparelho seguem seus próprios controles. Para parar de participar ou pedir acesso, correção ou exclusão dos dados que mantemos, escreva para <a href="mailto:${email}">${email}</a>. Não envie senhas ou dados bancários.</p>
</main></body></html>`,{headers});
}
