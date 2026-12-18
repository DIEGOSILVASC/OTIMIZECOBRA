// Preencha com os dados do SEU projeto Supabase (Project Settings > API).
// A chave publicável (sb_publishable_...) é pública por desenho: quem protege os dados é o login + as regras (RLS) do banco.
// NUNCA coloque aqui a "service_role key".
export const SUPABASE_URL = 'https://wqmlwezgjmlqvccnvkxm.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_MwyDk1gaqV9bOeek1TT7yg_FKFQTikE';

// Nome da empresa atendida. Para usar o Otimize Cobra em outro cliente, troque aqui (e crie outro projeto Supabase para ele).
export const NOME_CLIENTE = 'Tina Modas';

// Mensagem padrão do WhatsApp. Variáveis: {nome} (primeiro nome), {valor} (saldo em aberto).
// Cada usuário pode editar a sua dentro da ficha do cliente (fica salva no navegador).
export const MENSAGEM_PADRAO =
  'Olá, {nome}! Tudo bem? Aqui é da ' + NOME_CLIENTE + '. Estamos entrando em contato sobre pendências em aberto no seu cadastro, ' +
  'no valor de {valor}. Podemos conversar para encontrar a melhor forma de regularizar?';

// Minutos de inatividade até sair sozinho (os dados são sensíveis).
export const INATIVIDADE_MIN = 30;
