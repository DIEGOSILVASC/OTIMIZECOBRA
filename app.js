import { SUPABASE_URL, SUPABASE_ANON_KEY, MENSAGEM_PADRAO, INATIVIDADE_MIN, NOME_CLIENTE } from './config.js';
import { parseRelatorio, decodificar, normalizarTelefone } from './parser.js';
import {
  SITUACOES, SITUACOES_MANUAIS, FORMAS_PAGAMENTO, resumoPagamentos, CANAIS, FAIXAS, brl, dataBR, esc, envelhecimento, montarLinhas, montarAgenda, GRUPOS_AGENDA, comparar, previaImportacao,
  linkWhatsApp, montarMensagem, acimaDe5Anos, dataLocal, desempenho, periodo, diaLocal,
} from './logic.js';

const $app = document.getElementById('app');
const configurado = !SUPABASE_URL.startsWith('COLE_') && !SUPABASE_ANON_KEY.startsWith('COLE_');
const sb = configurado ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const S = {
  perfil: null, imps: [], clientes: [], parcelas: [], contatos: [], historico: [], pagamentos: [], linhas: [], ref: null,
  desemp: { tipo: '7', ...periodo('7') },
  aba: 'painel', filtro: { busca: '', situacao: '', faixa: '', spc: '', so: '', ativos: true, ord: 'saldo', dir: -1, mostrar: 50 },
  comp: { a: null, b: null, dados: null }, parsed: null, arquivo: null,
};
const podeEditar = () => S.perfil?.papel === 'cobranca';
const podeConfirmar = () => podeEditar();   // a conferência com o financeiro é por fora do sistema
const LOGO = 'assets/otimize-logo-negativo.svg';   // versão negativa oficial (só sobre fundo preto)
const aguardando = () => S.pagamentos.filter((p) => p.status === 'aguardando');
/** Itens da Agenda que pedem ação hoje: avisos de pagamento, promessas e retornos vencidos ou de hoje. */
const contAgenda = () => { const a = montarAgenda(S.linhas); return aguardando().length + a.urgentesPromessas + a.urgentesRetornos; };

function toast(msg, erro = false) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'on' + (erro ? ' erro-t' : '');
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = ''), erro ? 6000 : 2800);
}

/** Lê todas as linhas de uma tabela (o Supabase limita 1.000 por chamada). */
async function lerTudo(tabela, colunas = '*', ajustar = (q) => q) {
  const passo = 1000; let ini = 0; const tudo = [];
  for (;;) {
    const { data, error } = await ajustar(sb.from(tabela).select(colunas)).range(ini, ini + passo - 1);
    if (error) throw error;
    tudo.push(...data);
    if (data.length < passo) break;
    ini += passo;
  }
  return tudo;
}

/* ------------------------------------------------------------------ login */
function telaLogin(msg = '') {
  document.body.classList.add('tela-login');
  $app.innerHTML = `
  <main class="lg">
    <section class="lg-marca" aria-hidden="false">
      <img class="lg-logo" src="${LOGO}" alt="OTIMIZE Soluções e Treinamentos">
      <div class="lg-texto">
        <h1 class="lg-titulo">Otimize <b>Cobra</b></h1>
        <p class="lg-sub">Cobrança organizada: quem deve, quem foi contatado e o que foi combinado.</p>
        <ul class="lg-lista">
          <li>Histórico de contatos e retornos de cada cliente</li>
          <li>Comparativo mês a mês da inadimplência</li>
          <li>WhatsApp a um clique, direto da ficha</li>
        </ul>
      </div>
      <small class="lg-rodape">OTIMIZE Soluções e Treinamentos</small>
    </section>
    <section class="lg-painel">
      <form class="lg-form" id="f-login" novalidate>
        <img class="lg-logo-mobile" src="${LOGO}" alt="OTIMIZE Soluções e Treinamentos">
        <p class="lg-etiqueta">${esc(NOME_CLIENTE)}</p>
        <h2>Acesse sua conta</h2>
        <p class="lg-aviso">Acesso restrito à equipe autorizada. Os dados são sensíveis (LGPD).</p>
        <label for="em">E-mail</label>
        <input id="em" type="email" autocomplete="username" inputmode="email" autocapitalize="none" spellcheck="false" placeholder="seu@email.com.br" required>
        <label for="se">Senha</label>
        <div class="lg-senha"><input id="se" type="password" autocomplete="current-password" required>
          <button type="button" id="ver-senha" aria-label="Mostrar senha">Mostrar</button></div>
        <p class="erro lg-erro" id="erro-login" role="alert">${esc(msg)}</p>
        <button class="btn lg-entrar" id="b-entrar">Entrar</button>
        <p class="lg-ajuda">Problemas para entrar? <a href="${'https://wa.me/5547996099777?text=' + encodeURIComponent('Estou tentando acessar o Cobra (cobra.otimizesolucoes.com.br - ' + NOME_CLIENTE + ') e preciso de ajuda.')}" target="_blank" rel="noopener noreferrer">Fale com a OTIMIZE</a>.</p>
      </form>
    </section>
  </main>`;
  const em = document.getElementById('em'), se = document.getElementById('se'), er = document.getElementById('erro-login'), bt = document.getElementById('b-entrar');
  em.focus();
  document.getElementById('ver-senha').onclick = (e) => {
    const mostrar = se.type === 'password'; se.type = mostrar ? 'text' : 'password';
    e.target.textContent = mostrar ? 'Ocultar' : 'Mostrar'; e.target.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha');
  };
  document.getElementById('f-login').onsubmit = async (e) => {
    e.preventDefault();
    if (!em.value.trim() || !se.value) { er.textContent = 'Informe e-mail e senha.'; return; }
    bt.disabled = true; bt.textContent = 'Entrando…'; er.textContent = '';
    const { error } = await sb.auth.signInWithPassword({ email: em.value.trim(), password: se.value });
    if (error) { er.textContent = 'E-mail ou senha inválidos.'; bt.disabled = false; bt.textContent = 'Entrar'; se.select(); return; }
    iniciar();
  };
}

function telaConfigurar() {
  $app.innerHTML = `<div class="login"><h1>Falta configurar</h1><p>Abra <b>config.js</b> e preencha a URL e a anon key do seu projeto Supabase (veja o README).</p></div>`;
}

let timerInativo;
function vigiarInatividade() {
  const reset = () => { clearTimeout(timerInativo); timerInativo = setTimeout(sair, INATIVIDADE_MIN * 60000); };
  ['click', 'keydown', 'mousemove', 'touchstart'].forEach((ev) => document.addEventListener(ev, reset, { passive: true }));
  reset();
}
async function sair() {
  S.perfil = null; S.clientes = []; S.parcelas = []; S.contatos = []; S.linhas = []; S.pagamentos = []; S.historico = [];
  clearTimeout(timerInativo);
  await sb.auth.signOut();
  telaLogin('Você saiu.');
}

/* ------------------------------------------------------------------ carga */
async function iniciar() {
  document.body.classList.remove('tela-login');
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return telaLogin();
  const { data: perfil } = await sb.from('perfis').select('*').eq('id', session.user.id).maybeSingle();
  if (!perfil) return telaLogin('Seu usuário ainda não tem perfil de acesso. Fale com o administrador.');
  S.perfil = perfil;
  $app.innerHTML = '<main><p class="muted">Carregando dados…</p></main>';
  try { await carregar(); } catch (e) { console.error(e); return telaLogin('Erro ao carregar: ' + e.message); }
  vigiarInatividade();
  desenhar();
}

async function carregar() {
  const [imps, clientes, parcelas, contatos, historico, pagamentos] = await Promise.all([
    lerTudo('importacoes', '*', (q) => q.order('data_emissao', { ascending: false })),
    lerTudo('clientes', '*', (q) => q.order('cod')),
    lerTudo('parcelas', '*', (q) => q.eq('ativa', true).order('id')),
    lerTudo('contatos', '*', (q) => q.order('data_hora', { ascending: false }).order('id', { ascending: false })),
    lerTudo('historico_situacao', '*', (q) => q.order('data_hora', { ascending: false }).order('id', { ascending: false })),
    lerTudo('pagamentos', '*', (q) => q.order('informado_em', { ascending: false }).order('id', { ascending: false })),
  ]);
  Object.assign(S, { imps, clientes, parcelas, contatos, historico, pagamentos });
  S.ref = imps[0]?.data_emissao || new Date().toISOString().slice(0, 10);
  S.linhas = montarLinhas(clientes, parcelas, contatos, S.ref, pagamentos);
  S.cacheCmp = null;
  const comDetalhe = imps.filter((i) => i.detalhe);   // só os 2 últimos relatórios mantêm o detalhe
  if (comDetalhe.length > 1 && !comDetalhe.some((i) => i.id === S.comp.a) ) { S.comp.b = comDetalhe[0].id; S.comp.a = comDetalhe[1].id; }
}

/* ------------------------------------------------------------------ layout */
function desenhar() {
  const abas = [['painel', 'Painel'], ['agenda', 'Agenda'], ['desempenho', 'Desempenho'], ['clientes', 'Clientes'], ['comparativo', 'Comparativo']];
  if (podeEditar()) abas.push(['importar', 'Importar relatório']);
  $app.innerHTML = `
  <header class="topo">
    <div class="marca"><img src="${LOGO}" alt="OTIMIZE"><span class="prod">Cobra<small>${esc(NOME_CLIENTE)}</small></span></div>
    <nav>${abas.map(([id, rot]) => `<button data-aba="${id}" class="${S.aba === id ? 'ativo' : ''}">${rot}${id === 'agenda' && contAgenda() ? `<span class="cont">${contAgenda()}</span>` : ''}</button>`).join('')}</nav>
    <div class="usuario"><span class="nome">${esc(S.perfil.nome)}<span class="papel"> · ${podeEditar() ? 'acesso completo' : 'somente visualização'}</span></span>
      <button id="b-sair">Sair</button></div>
  </header>
  <main id="conteudo"></main><div id="modal-area"></div>`;
  document.querySelectorAll('nav [data-aba]').forEach((b) => (b.onclick = () => { S.aba = b.dataset.aba; desenhar(); }));
  document.getElementById('b-sair').onclick = sair;
  ({ painel: viewPainel, agenda: viewAgenda, desempenho: viewDesempenho, clientes: viewClientes, comparativo: viewComparativo, importar: viewImportar }[S.aba])();
}
const $c = () => document.getElementById('conteudo');
/** Opções do seletor manual de situação. "Pagamento informado", "Recebido parcial" e "Quitado" só nascem de lançamentos com valor:
 *  se o cliente já está numa delas, ela aparece travada, e as demais continuam disponíveis para reabrir o caso. */
function opcoesSituacao(atual) {
  const lista = SITUACOES_MANUAIS.includes(atual) ? SITUACOES_MANUAIS : [atual, ...SITUACOES_MANUAIS];
  return lista.map((s) => `<option ${atual === s ? 'selected' : ''} ${!SITUACOES_MANUAIS.includes(s) ? 'disabled' : ''}>${esc(s)}</option>`).join('');
}

function semDados() {
  $c().innerHTML = `<div class="card"><h2>Ainda não há dados</h2>
    <p>${podeEditar() ? 'Vá em <b>Importar relatório</b> e envie o arquivo mensal de inadimplentes.' : 'Aguarde a importação do primeiro relatório pela cobrança.'}</p></div>`;
}

/* ------------------------------------------------------------------ painel */
function delta(atual, anterior, fmt = brl) {
  if (anterior == null) return '';
  const d = atual - anterior;
  if (Math.abs(d) < 0.005) return '<span class="delta muted">igual ao mês anterior</span>';
  return `<span class="delta ${d > 0 ? 'pos' : 'neg'}">${d > 0 ? '▲ +' : '▼ −'}${fmt(Math.abs(d))} vs mês anterior</span>`;
}

function viewPainel() {
  const atual = S.imps[0];
  if (!atual) return semDados();
  const ant = S.imps[1];
  const ativos = S.linhas.filter((l) => l.ativo);
  const env = envelhecimento(S.parcelas);
  const maxEnv = Math.max(...env.map((f) => f.saldo), 1);
  const porSit = {};
  ativos.forEach((l) => { const x = (porSit[l.situacao] ||= { n: 0, saldo: 0 }); x.n++; x.saldo += l.saldo; });
  const recebidoTotal = Math.round(ativos.reduce((t, l) => t + (l.saldoRelatorio - l.saldo), 0) * 100) / 100;
  const saldoAtual = Math.round((+atual.total_saldo - recebidoTotal) * 100) / 100;
  const quitadosDesde = ativos.filter((l) => l.saldoRelatorio > 0 && l.saldo === 0).length;
  const qtdAtual = atual.qtd_clientes - quitadosDesde;
  const retornos = ativos.filter((l) => l.retornoPendente);
  const spcVelhas = ativos.filter((l) => l.spcVelha);
  const saldoVelho = ativos.reduce((s, l) => s + l.saldoVelho, 0);
  const emContato30 = new Set(S.contatos.filter((c) => Date.now() - new Date(c.data_hora) < 30 * 864e5).map((c) => c.cod)).size;

  $c().innerHTML = `
  <p class="muted">Relatório emitido em <b>${dataBR(atual.data_emissao)}</b> · importado por ${esc(atual.importado_por_nome || '—')}</p>
  <div class="grade">
    <div class="kpi"><small>Saldo em aberto</small><b>${brl(saldoAtual)}</b>${delta(saldoAtual, ant && +ant.total_saldo)}${recebidoTotal > 0 ? `<span class="delta muted">relatório ${brl(atual.total_saldo)} − recebido desde então ${brl(recebidoTotal)}</span>` : ''}</div>
    <div class="kpi"><small>Clientes inadimplentes</small><b>${qtdAtual}</b>${delta(qtdAtual, ant?.qtd_clientes, (n) => n)}${quitadosDesde > 0 ? `<span class="delta muted">${quitadosDesde} quitado(s) desde o relatório</span>` : ''}</div>
    <div class="kpi"><small>Parcelas em aberto</small><b>${atual.qtd_parcelas}</b>${delta(atual.qtd_parcelas, ant?.qtd_parcelas, (n) => n)}</div>
    <div class="kpi"><small>% do vencido em aberto</small><b>${atual.pct_inadimplencia != null ? String(atual.pct_inadimplencia).replace('.', ',') + '%' : '—'}</b><span class="delta muted">saldo do relatório ÷ total original vencido até ${dataBR(atual.data_emissao)}${atual.total_periodo != null ? ' (' + brl(atual.total_periodo) + ')' : ''}. Dado do relatório da loja.</span><span class="delta muted">valor corrigido: ${brl(atual.total_corrigido)}</span></div>
    <div class="kpi"><small>Contatados nos últimos 30 dias</small><b>${emContato30}</b><span class="delta muted">de ${ativos.length} clientes</span></div>
  </div>
  ${spcVelhas.length ? `<div class="aviso perigo"><b>Atenção:</b> ${spcVelhas.length} cliente(s) marcado(s) como negativados no SPC têm parcela vencida há 5 anos ou mais.
    O CDC (art. 43, §1º) limita a 5 anos o tempo de informação negativa. Confira com o jurídico. <a href="#" id="ver-spc">Ver clientes</a></div>` : ''}
  ${aguardando().length ? `<div class="aviso"><b>${aguardando().length}</b> pagamento(s) informado(s) aguardando conferência com o financeiro (${brl(aguardando().reduce((t, p) => t + Number(p.valor_informado || 0), 0))} informados). <a href="#" id="ver-conf">Abrir fila</a></div>` : ''}
  ${retornos.length ? `<div class="aviso"><b>${retornos.length}</b> cliente(s) com retorno agendado para hoje ou atrasado. <a href="#" id="ver-ret">Ver clientes</a></div>` : ''}
  <div class="cols">
    <div class="card"><h3>Saldo por tempo de atraso</h3>
      ${env.map((f, i) => `<div class="barra"><span class="rot">${f.rot}</span><span class="fio"><i class="${i === env.length - 1 ? 'v' : ''}" style="width:${(f.saldo / maxEnv * 100).toFixed(1)}%"></i></span>
        <span class="val">${brl(f.saldo)} <span class="muted">(${f.qtd})</span></span></div>`).join('')}
      <p class="muted" style="margin-bottom:0">Acima de 5 anos: <b>${brl(saldoVelho)}</b> (${atual.total_saldo > 0 ? (saldoVelho / atual.total_saldo * 100).toFixed(1).replace('.', ',') : 0}% do saldo). Esses clientes ficam destacados na lista.</p>
    </div>
    <div class="card"><h3>Clientes por situação</h3>
      <table><thead><tr><th>Situação</th><th class="n">Clientes</th><th class="n">Saldo</th></tr></thead><tbody>
      ${SITUACOES.filter((s) => porSit[s]).map((s) => `<tr><td><span class="tag" data-sit="${esc(s)}">${esc(s)}</span></td><td class="n">${porSit[s].n}</td><td class="n">${brl(porSit[s].saldo)}</td></tr>`).join('')}
      </tbody></table>
    </div>
  </div>`;
  const ir = (patch) => (e) => { e.preventDefault(); Object.assign(S.filtro, { busca: '', situacao: '', faixa: '', spc: '', so: '', ativos: true }, patch); S.aba = 'clientes'; desenhar(); };
  document.getElementById('ver-spc')?.addEventListener('click', ir({ so: 'spcvelha' }));
  document.getElementById('ver-ret')?.addEventListener('click', ir({ so: 'retorno' }));
  document.getElementById('ver-conf')?.addEventListener('click', (e) => { e.preventDefault(); S.aba = 'agenda'; S.agendaSub = 'conferir'; desenhar(); });
}

/* ------------------------------------------------------------------ desempenho (visão do gestor) */
function viewDesempenho() {
  if (!S.imps.length) return semDados();
  const D = S.desemp;
  const r = desempenho(S.contatos, S.historico, S.linhas, D.de, D.ate);
  const maxDia = Math.max(...r.porDia.map((x) => x.n), 1);
  const pg = resumoPagamentos(S.pagamentos, D.de, D.ate);
  const tipos = [['7', 'Últimos 7 dias'], ['30', 'Últimos 30 dias'], ['mes', 'Mês atual'], ['livre', 'Escolher datas']];
  const pct = (r.pctCarteira * 100).toFixed(0);
  const tabelaGrupo = (titulo, itens) => `<div class="card"><h3>${titulo}</h3>${itens.length ? `<table><thead><tr><th>${titulo.includes('responsável') ? 'Pessoa' : 'Canal'}</th><th class="n">Contatos</th><th class="n">Clientes</th></tr></thead><tbody>${itens.map((i) => `<tr><td>${esc(i.nome)}</td><td class="n">${i.contatos}</td><td class="n">${i.clientes}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nenhum contato no período.</p>'}</div>`;
  const paraOrdenado = Object.entries(r.mudancasPara).sort((a, b) => b[1].clientes - a[1].clientes);

  $c().innerHTML = `
  <div class="filtros">
    ${tipos.map(([id, rot]) => `<button class="btn ${D.tipo === id ? '' : 'sec'}" data-per="${id}">${rot}</button>`).join('')}
    ${D.tipo === 'livre' ? `<input type="date" id="d-de" value="${D.de}"> a <input type="date" id="d-ate" value="${D.ate}"> <button class="btn sec" id="d-ok">Aplicar</button>` : ''}
    <span class="muted">${dataBR(D.de)} a ${dataBR(D.ate)}</span>
  </div>
  <div class="grade">
    <div class="kpi"><small>Contatos registrados</small><b>${r.totalContatos}</b><span class="delta muted">${r.porDia.length ? (r.totalContatos / r.porDia.length).toFixed(1).replace('.', ',') + ' por dia' : ''}</span></div>
    <div class="kpi"><small>Clientes contatados</small><b>${r.clientesContatados}</b><span class="delta muted">${pct}% da carteira trabalhável (${r.baseTamanho})</span></div>
    <div class="kpi"><small>Promessas de pagamento</small><b>${r.promessas.qtd}</b><span class="delta muted">${r.promessas.valor ? brl(r.promessas.valor) + ' prometidos' : 'sem valor informado'}</span></div>
    <div class="kpi"><small>Pagamentos informados</small><b>${pg.informados.qtd}</b><span class="delta muted">${brl(pg.informados.valor)} informados pelos clientes</span></div>
  </div>
  <div class="card"><h3>Recebimentos confirmados</h3>
    <div class="grade" style="margin:0">
      <div class="kpi"><small>Total confirmado no período</small><b>${brl(pg.confirmados.valor)}</b><span class="delta muted">${pg.confirmados.qtd} recebimento(s)</span></div>
      <div class="kpi"><small>Quitaram</small><b>${pg.quitado.qtd}</b><span class="delta muted">${brl(pg.quitado.valor)}</span></div>
      <div class="kpi"><small>Pagaram parte</small><b>${pg.parcial.qtd}</b><span class="delta muted">${brl(pg.parcial.valor)}</span></div>
      <div class="kpi"><small>Informados e não confirmados</small><b>${pg.naoConfirmados.qtd}</b><span class="delta muted">${pg.naoConfirmados.qtd ? brl(pg.naoConfirmados.valor) + ' prometidos que não entraram' : 'nenhum no período'}</span></div>
      <div class="kpi"><small>Aguardando conferência agora</small><b>${pg.aguardando.qtd}</b><span class="delta muted">${pg.aguardando.qtd ? brl(pg.aguardando.valor) + (pg.aguardando.maisDe2Dias ? ` · ${pg.aguardando.maisDe2Dias} há 2+ dias (o mais antigo: ${pg.aguardando.maisAntigoDias} d)` : '') : 'fila vazia'}</span></div>
    </div>
    <p class="muted" style="margin-bottom:0">Só entra aqui o que foi conferido com o financeiro e confirmado com o valor que realmente entrou. O valor “informado” é só a palavra do cliente. Quem marca “Quitado” ou “Recebido parcial” direto na situação, sem registrar o valor, conta nos clientes, mas não entra neste total.</p>
  </div>
  <div class="card"><h3>Contatos por dia</h3>
    <div class="colunas" style="--n:${r.porDia.length}">${r.porDia.map((x) => `<div class="col" title="${dataBR(x.dia)}: ${x.n} contato(s)"><span class="num">${x.n || ''}</span><i style="height:${(x.n / maxDia * 100).toFixed(0)}%"></i><span class="dia">${r.porDia.length <= 16 ? x.dia.slice(8) + '/' + x.dia.slice(5, 7) : (x.dia.slice(8) === '01' || x.dia === r.porDia[0].dia ? x.dia.slice(8) + '/' + x.dia.slice(5, 7) : '')}</span></div>`).join('')}</div>
  </div>
  <div class="cols">${tabelaGrupo('Por responsável', r.porUsuario)}${tabelaGrupo('Por canal', r.porCanal)}</div>
  <div class="card"><h3>Movimentação de situação no período</h3>
    ${paraOrdenado.length ? `<table><thead><tr><th>Passaram a</th><th class="n">Clientes</th><th class="n">Saldo no relatório atual</th></tr></thead><tbody>${paraOrdenado.map(([p, v]) => `<tr><td><span class="tag" data-sit="${esc(p)}">${esc(p)}</span></td><td class="n">${v.clientes}</td><td class="n">${brl(v.saldo)}</td></tr>`).join('')}</tbody></table>
      <details style="margin-top:10px"><summary>Ver as ${r.mudancas.length} mudança(s), uma a uma</summary><div class="tabela-rolagem" style="max-height:320px;margin-top:8px"><table><thead><tr><th>Quando</th><th>Cliente</th><th>De</th><th>Para</th><th>Quem</th></tr></thead><tbody>
      ${r.mudancas.slice(0, 200).map((m) => `<tr class="clic" data-cod="${esc(m.cod)}"><td>${dataLocal(m.data_hora, true)}</td><td>${esc(m.cod)} · ${esc(m.nome)}</td><td>${esc(m.de || '—')}</td><td><span class="tag" data-sit="${esc(m.para)}">${esc(m.para)}</span></td><td>${esc(m.usuario_nome || '')}</td></tr>`).join('')}</tbody></table></div></details>`
      : '<p class="muted">Nenhuma mudança de situação registrada pela cobrança no período.</p>'}
    <p class="muted" style="margin-bottom:0">Conta só o que a cobrança alterou. O reinício automático de quem volta ao relatório não entra.</p>
  </div>
  <div class="card"><h3>Carteira ainda não trabalhada (hoje)</h3>
    <div class="grade" style="margin:0">
      <div class="kpi"><small>Nunca contatados</small><b>${r.carteira.nuncaContatados.qtd}</b><span class="delta muted">${brl(r.carteira.nuncaContatados.saldo)} · <a href="#" data-ir="semcontato">ver</a></span></div>
      <div class="kpi"><small>Sem contato há mais de 30 dias</small><b>${r.carteira.semContato30.qtd}</b><span class="delta muted">${brl(r.carteira.semContato30.saldo)} · <a href="#" data-ir="parado30">ver</a></span></div>
      <div class="kpi"><small>Retornos agendados vencidos</small><b>${r.carteira.retornosPendentes.qtd}</b><span class="delta muted">${brl(r.carteira.retornosPendentes.saldo)} · <a href="#" data-ir="retorno">ver</a></span></div>
    </div>
    <p class="muted" style="margin-bottom:0">Não inclui falecidos nem clientes que já saíram do relatório.</p>
  </div>
  <div class="card" id="res-rel"><h3>Resultado entre os dois últimos relatórios</h3><p class="muted">Carregando…</p></div>`;

  document.querySelectorAll('[data-per]').forEach((b) => (b.onclick = () => {
    const t = b.dataset.per; S.desemp = t === 'livre' ? { ...S.desemp, tipo: 'livre' } : { tipo: t, ...periodo(t) }; viewDesempenho();
  }));
  document.getElementById('d-ok')?.addEventListener('click', () => {
    const de = document.getElementById('d-de').value, ate = document.getElementById('d-ate').value;
    if (!de || !ate || de > ate) return toast('Informe um período válido (data inicial até data final).', true);
    S.desemp = { tipo: 'livre', de, ate }; viewDesempenho();
  });
  document.querySelectorAll('[data-ir]').forEach((a) => (a.onclick = (e) => {
    e.preventDefault(); Object.assign(S.filtro, { busca: '', situacao: '', faixa: '', spc: '', so: a.dataset.ir, ativos: true }); S.aba = 'clientes'; desenhar();
  }));
  document.querySelectorAll('#conteudo tr[data-cod]').forEach((tr) => (tr.onclick = () => fichaCliente(tr.dataset.cod)));
  resultadoEntreRelatorios();
}

async function resultadoEntreRelatorios() {
  const alvo = document.getElementById('res-rel');
  const [b, a] = S.imps;
  if (!b || !a || !b.detalhe || !a.detalhe) { alvo.innerHTML = '<h3>Resultado entre os dois últimos relatórios</h3><p class="muted">Disponível a partir do segundo relatório importado.</p>'; return; }
  try {
    if (!S.cacheCmp || S.cacheCmp.k !== `${a.id}-${b.id}`) {
      const [sa, sb2] = await Promise.all([
        lerTudo('snap_clientes', '*', (q) => q.eq('importacao_id', a.id)),
        lerTudo('snap_clientes', '*', (q) => q.eq('importacao_id', b.id)),
      ]);
      S.cacheCmp = { k: `${a.id}-${b.id}`, c: comparar(sa, sb2) };
    }
    const c = S.cacheCmp.c;
    const reduzido = Math.round(c.reduziram.reduce((s, x) => s + -x.delta, 0) * 100) / 100;
    if (!document.getElementById('res-rel')) return;
    alvo.innerHTML = `<h3>Resultado entre os relatórios de ${dataBR(a.data_emissao)} e ${dataBR(b.data_emissao)}</h3>
      <div class="grade" style="margin:0">
        <div class="kpi"><small>Saldo anterior → atual</small><b>${brl(c.totalB)}</b><span class="delta muted">antes: ${brl(c.totalA)}</span></div>
        <div class="kpi"><small>Pagamentos parciais (clientes que seguem devendo)</small><b>${brl(reduzido)}</b><span class="delta muted">${c.reduziram.length} cliente(s)</span></div>
        <div class="kpi"><small>Saíram do relatório (saldo que tinham)</small><b>${brl(c.saiu)}</b><span class="delta muted">${c.saidas.length} cliente(s)</span></div>
        <div class="kpi"><small>Novos devedores</small><b>${brl(c.entradas)}</b><span class="delta muted">${c.novos.length} cliente(s)</span></div>
      </div>
      <p class="muted" style="margin-bottom:0">“Saíram” inclui quem pagou, quem foi baixado ou renegociado no sistema da loja: o arquivo não informa o motivo. Detalhes na aba Comparativo.</p>`;
  } catch (e) { alvo.innerHTML = `<h3>Resultado entre os dois últimos relatórios</h3><p class="erro">Erro ao carregar: ${esc(e.message)}</p>`; }
}

/* ------------------------------------------------------------------ clientes */
function filtrar() {
  const f = S.filtro;
  const b = f.busca.trim().toLowerCase();
  const bd = b.replace(/\D/g, '');
  let r = S.linhas.filter((l) => {
    if (f.ativos && !l.ativo) return false;
    if (b && !(l.nome.toLowerCase().includes(b) || l.cod === b || (bd.length >= 4 && (l.cpf || '').replace(/\D/g, '').includes(bd)))) return false;
    if (f.situacao && l.situacao !== f.situacao) return false;
    if (f.faixa) { const fx = FAIXAS.find((x) => x.id === f.faixa); const i = FAIXAS.indexOf(fx); const min = i ? FAIXAS[i - 1].max : -1; if (!(l.maxAtraso > min && l.maxAtraso <= fx.max)) return false; }
    if (f.spc === 'sim' && !l.spc) return false;
    if (f.spc === 'nao' && l.spc) return false;
    if (f.so === 'velha' && !l.temVelha) return false;
    if (f.so === 'spcvelha' && !l.spcVelha) return false;
    if (f.so === 'retorno' && !l.retornoPendente) return false;
    if (f.so === 'parado30' && !l.parado30) return false;
    if (f.so === 'whats' && !l.celular) return false;
    if (f.so === 'semtel' && l.telefones.length) return false;
    if (f.so === 'semcontato' && l.qtdContatos) return false;
    return true;
  });
  const chave = { saldo: (l) => l.saldo, atraso: (l) => l.maxAtraso, nome: (l) => l.nome, cod: (l) => +l.cod, parcelas: (l) => l.qtdParcelas, ultimo: (l) => l.ultimoContato?.data_hora || '' }[f.ord];
  return r.sort((x, y) => (chave(x) > chave(y) ? 1 : chave(x) < chave(y) ? -1 : 0) * f.dir);
}

function viewClientes() {
  if (!S.imps.length) return semDados();
  const f = S.filtro;
  $c().innerHTML = `
  <div class="filtros">
    <input type="search" id="f-busca" placeholder="Buscar por nome, código ou CPF" value="${esc(f.busca)}">
    <select id="f-sit"><option value="">Todas as situações</option>${SITUACOES.map((s) => `<option ${f.situacao === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
    <select id="f-faixa"><option value="">Qualquer atraso</option>${FAIXAS.map((x) => `<option value="${x.id}" ${f.faixa === x.id ? 'selected' : ''}>${x.rot}</option>`).join('')}</select>
    <select id="f-spc"><option value="">SPC: todos</option><option value="sim" ${f.spc === 'sim' ? 'selected' : ''}>No SPC</option><option value="nao" ${f.spc === 'nao' ? 'selected' : ''}>Fora do SPC</option></select>
    <select id="f-so"><option value="">Sem filtro extra</option>
      ${[['velha', 'Com parcela +5 anos'], ['spcvelha', 'No SPC com +5 anos'], ['retorno', 'Retorno pendente'], ['parado30', 'Sem contato há +30 dias'], ['whats', 'Com WhatsApp'], ['semtel', 'Sem telefone'], ['semcontato', 'Nunca contatados']]
        .map(([v, r]) => `<option value="${v}" ${f.so === v ? 'selected' : ''}>${r}</option>`).join('')}</select>
    <label><input type="checkbox" id="f-ativos" ${f.ativos ? 'checked' : ''}> só quem está no último relatório</label>
  </div>
  <div id="lista"></div>`;
  const ligar = (id, chave, ev = 'change') => (document.getElementById(id)[`on${ev}`] = (e) => { S.filtro[chave] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; S.filtro.mostrar = 50; lista(); });
  ligar('f-busca', 'busca', 'input'); ligar('f-sit', 'situacao'); ligar('f-faixa', 'faixa'); ligar('f-spc', 'spc'); ligar('f-so', 'so'); ligar('f-ativos', 'ativos');
  lista();
}

function lista() {
  const rows = filtrar();
  const f = S.filtro;
  const total = rows.reduce((s, l) => s + l.saldo, 0);
  const modelo = localStorage.getItem('msg_modelo') || MENSAGEM_PADRAO;
  const seta = (k) => (f.ord === k ? (f.dir > 0 ? ' ▲' : ' ▼') : '');
  const th = (k, rot, cls = '') => `<th class="ord ${cls}" data-ord="${k}">${rot}${seta(k)}</th>`;
  document.getElementById('lista').innerHTML = `
  <p class="muted"><b>${rows.length}</b> cliente(s) · saldo <b>${brl(total)}</b></p>
  <div class="tabela-rolagem"><table><thead><tr>
    ${th('cod', 'Cód.')}${th('nome', 'Cliente')}${th('saldo', 'Saldo', 'n')}${th('parcelas', 'Parc.', 'n')}${th('atraso', 'Maior atraso', 'n')}
    <th>Situação</th><th>Alertas</th>${th('ultimo', 'Último contato')}<th>WhatsApp</th></tr></thead><tbody>
    ${rows.slice(0, f.mostrar).map((l) => `
    <tr class="clic ${l.spcVelha ? 'spcvelha' : l.temVelha ? 'velha' : ''} ${!l.ativo ? 'saiu' : ''}" data-cod="${esc(l.cod)}">
      <td>${esc(l.cod)}</td><td>${esc(l.nome)}${l.reincidente ? ' <span class="tag">reincidente</span>' : ''}</td>
      <td class="n">${brl(l.saldo)}</td><td class="n">${l.qtdParcelas}</td>
      <td class="n">${l.maxAtraso ? l.maxAtraso + ' d' : '—'}</td>
      <td><span class="tag" data-sit="${esc(l.situacao)}">${esc(l.situacao)}</span>${!l.ativo ? ' <span class="tag">saiu do relatório</span>' : ''}</td>
      <td>${l.spc ? '<span class="tag spc">SPC</span> ' : ''}${l.spcVelha ? '<span class="tag perigo" title="Negativado com parcela vencida há 5 anos ou mais">SPC +5 anos</span> ' : l.temVelha ? `<span class="tag velha" title="Parcelas vencidas há 5 anos ou mais: ${brl(l.saldoVelho)}">${l.todasVelhas ? 'tudo +5 anos' : '+5 anos'}</span> ` : ''}${l.retornoPendente ? '<span class="tag velha">retorno</span>' : ''}</td>
      <td>${l.ultimoContato ? dataLocal(l.ultimoContato.data_hora) : '<span class="muted">nunca</span>'}</td>
      <td>${l.celular ? `<a class="btn wa peq" target="_blank" rel="noopener noreferrer" data-wa href="${linkWhatsApp(l.celular.wa, montarMensagem(modelo, l.nome, l.saldo))}">WhatsApp</a>` : '<span class="muted">—</span>'}</td>
    </tr>`).join('')}
  </tbody></table></div>
  ${rows.length > f.mostrar ? `<p><button class="btn sec" id="mais">Mostrar mais (${rows.length - f.mostrar} restantes)</button></p>` : ''}`;
  document.querySelectorAll('#lista [data-ord]').forEach((h) => (h.onclick = () => {
    const k = h.dataset.ord; S.filtro.dir = S.filtro.ord === k ? -S.filtro.dir : (k === 'nome' || k === 'cod' ? 1 : -1); S.filtro.ord = k; lista();
  }));
  document.querySelectorAll('#lista tr[data-cod]').forEach((tr) => (tr.onclick = (e) => { if (e.target.closest('[data-wa]')) return; fichaCliente(tr.dataset.cod); }));
  document.getElementById('mais')?.addEventListener('click', () => { S.filtro.mostrar += 100; lista(); });
}

/* ------------------------------------------------------------------ ficha do cliente */
async function fichaCliente(cod) {
  const l = S.linhas.find((x) => x.cod === cod);
  if (!l) return;
  const ed = podeEditar();
  const modeloSalvo = localStorage.getItem('msg_modelo') || MENSAGEM_PADRAO;
  const contatos = S.contatos.filter((c) => c.cod === cod);
  const hojeISO = new Date().toISOString().slice(0, 10);
  const area = document.getElementById('modal-area');
  const dis = ed ? '' : 'disabled';
  area.innerHTML = `
  <div class="fundo-modal" id="fundo"><div class="modal">
    <button class="btn sec peq fechar" id="x">Fechar ✕</button>
    <h2>${esc(l.cod)} · ${esc(l.nome)} ${l.spc ? '<span class="tag spc">SPC</span>' : ''} ${l.reincidente ? '<span class="tag">reincidente</span>' : ''}</h2>
    <p class="muted">CPF: ${esc(l.cpf || 'não informado')} · Saldo atual <b>${brl(l.saldo)}</b>${l.recebidoDesde > 0 ? ` <small>(relatório ${brl(l.saldoRelatorio)} − recebido ${brl(l.recebidoDesde)})</small>` : ''} · Corrigido ${brl(l.corrigido)} · ${l.qtdParcelas} parcela(s) · maior atraso ${l.maxAtraso} dias</p>
    ${l.spcVelha ? '<div class="aviso perigo">Cliente negativado no SPC com parcela vencida há 5 anos ou mais. Verifique a regularidade da inscrição (CDC, art. 43, §1º).</div>' : ''}
    ${l.temVelha ? `<div class="aviso">Possui <b>${brl(l.saldoVelho)}</b> em parcelas vencidas há 5 anos ou mais (possível prescrição). Confirme com o jurídico antes de cobrar essas parcelas.</div>` : ''}
    ${!l.ativo ? '<div class="aviso">Este cliente não consta no último relatório (pagou ou foi baixado). O histórico foi mantido.</div>' : ''}
    ${l.obs_relatorio ? `<div class="aviso">Anotação do relatório: <b>${esc(l.obs_relatorio)}</b></div>` : ''}

    <div class="cols">
      <div>
        <div class="card"><h3>Telefones</h3>
          ${l.telefones.length ? l.telefones.map((t) => `<div class="linha-tel">
            <b>${esc(t.exibicao)}</b> <span class="tag">${t.tipo === 'celular' ? 'celular' : 'fixo'}</span>
            ${t.rotulo ? `<span class="muted">${esc(t.rotulo)}</span>` : ''}<span class="muted">${t.origem === 'manual' ? '(cadastrado por nós)' : ''}</span>
            <a class="btn wa peq" target="_blank" rel="noopener noreferrer" data-wa-tel="${esc(t.wa)}" href="#">Abrir WhatsApp</a></div>`).join('') : '<p class="muted">Nenhum telefone válido no relatório.</p>'}
          ${ed ? `<div class="linha-tel" style="margin-top:10px"><input id="novo-tel" placeholder="Novo telefone (com ou sem DDD)" style="flex:1"><button class="btn sec peq" id="add-tel">Adicionar</button></div>` : ''}
          <details style="margin-top:10px"><summary>Mensagem do WhatsApp</summary>
            <textarea id="msg" ${''}>${esc(modeloSalvo)}</textarea>
            <p class="muted">Use {nome} e {valor}. O modelo fica salvo neste navegador. Prévia: <i id="msg-previa"></i></p></details>
        </div>
        <div class="card"><h3>Situação</h3>
          <div class="campo"><label>Situação da cobrança</label><select id="sit" ${dis}>${opcoesSituacao(l.situacao)}</select></div>
          <div class="campo"><label><input type="checkbox" id="spc" ${l.spc ? 'checked' : ''} ${dis}> Cliente negativado no SPC</label></div>
          <div class="campo"><label>Data da inclusão no SPC</label><input type="date" id="spc-data" value="${l.spc_data || ''}" ${dis}></div>
          <div class="campo"><label>Observações</label><textarea id="obs" ${dis}>${esc(l.obs || '')}</textarea></div>
          ${ed ? '<button class="btn" id="salvar">Salvar situação</button>' : ''}
        </div>
      </div>
      <div>
        ${ed ? `<div class="card"><h3>Registrar contato</h3>
          <div class="cols" style="gap:8px"><div class="campo"><label>Canal</label><select id="ct-canal">${CANAIS.map((c) => `<option>${c}</option>`).join('')}</select></div>
          <div class="campo"><label>Situação após o contato</label><select id="ct-sit">${l.situacao === 'Não contatado' ? '<option value="">Selecione…</option>' : '<option value="">(manter: ' + esc(l.situacao) + ')</option>'}${SITUACOES_MANUAIS.filter((s) => s !== 'Não contatado').map((s) => `<option>${esc(s)}</option>`).join('')}</select></div></div>
          <div class="campo"><label>O que aconteceu</label><textarea id="ct-res" placeholder="Ex.: atendeu, pediu para ligar na sexta; número não existe; prometeu pagar R$ 100 dia 20"></textarea></div>
          <div class="cols" style="gap:8px"><div class="campo"><label>Promessa: data</label><input type="date" id="ct-pdata"></div>
          <div class="campo"><label>Promessa: valor (R$)</label><input id="ct-pval" inputmode="decimal" placeholder="0,00"></div></div>
          <div class="campo"><label>Próximo contato em</label><input type="date" id="ct-prox"></div>
          <button class="btn" id="reg">Registrar contato</button></div>` : ''}
        ${cardPagamento(l)}
        <div class="card"><h3>Histórico de contatos (${contatos.length})</h3>
          ${contatos.length ? contatos.map((c) => `<div class="hist"><b>${dataLocal(c.data_hora, true)}</b> · ${esc(c.canal)} · ${esc(c.usuario_nome || '')}
            ${c.situacao_apos ? ` → <span class="tag" data-sit="${esc(c.situacao_apos)}">${esc(c.situacao_apos)}</span>` : ''}<br>${esc(c.resultado)}
            ${c.promessa_data || c.promessa_valor ? `<br><small>Promessa: ${c.promessa_valor ? brl(c.promessa_valor) : ''} ${c.promessa_data ? 'em ' + dataBR(c.promessa_data) : ''}</small>` : ''}
            ${c.proximo_contato ? `<br><small>Próximo contato: ${dataBR(c.proximo_contato)}${c.proximo_contato <= hojeISO && c === contatos[0] ? ' (pendente)' : ''}</small>` : ''}</div>`).join('') : '<p class="muted">Nenhum contato registrado.</p>'}
        </div>
      </div>
    </div>
    <div class="card"><h3>Parcelas em aberto</h3><div class="tabela-rolagem" style="max-height:300px"><table><thead><tr>
      <th>Venda</th><th>Vencimento</th><th class="n">Atraso</th><th class="n">Saldo</th><th class="n">Saldo inicial</th><th class="n">Corrigido</th><th></th></tr></thead><tbody>
      ${l.parcelas.map((p) => { const v = acimaDe5Anos(p.vencto, S.ref); const pago = +p.saldo_inicial - +p.saldo; return `<tr class="${v ? 'velha' : ''}"><td>${dataBR(p.dt_venda)}</td><td>${dataBR(p.vencto)}</td>
        <td class="n">${p.atraso} d</td><td class="n">${brl(p.saldo)}</td><td class="n">${brl(p.saldo_inicial)}</td><td class="n">${brl(p.corrigido)}</td>
        <td>${v ? '<span class="tag velha">+5 anos</span> ' : ''}${pago > 0.005 ? `<span class="tag novo">pagou ${brl(pago)}</span>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="7" class="muted">Sem parcelas ativas.</td></tr>'}
    </tbody></table></div></div>
  </div></div>`;

  const fechar = () => (area.innerHTML = '');
  document.getElementById('x').onclick = fechar;
  document.getElementById('fundo').onclick = (e) => { if (e.target.id === 'fundo') fechar(); };
  const msgEl = document.getElementById('msg');
  const mensagem = () => montarMensagem(msgEl.value, l.nome, l.saldo);
  const previa = () => (document.getElementById('msg-previa').textContent = mensagem());
  msgEl.oninput = () => { localStorage.setItem('msg_modelo', msgEl.value); previa(); }; previa();
  area.querySelectorAll('[data-wa-tel]').forEach((a) => {
    a.onclick = () => { a.href = linkWhatsApp(a.dataset.waTel, mensagem()); };   // monta o link no clique, com o texto atual
  });
  ligarPagamento(l, () => recarregarEAbrir(cod));
  if (!ed) return;

  document.getElementById('add-tel').onclick = async () => {
    const n = normalizarTelefone(document.getElementById('novo-tel').value);
    if (!n) return toast('Telefone inválido. Use 8 ou 9 dígitos (com ou sem DDD).', true);
    const extra = [...(l.tel_extra || []), { ...n, rotulo: 'cadastrado manualmente' }];
    const { error } = await sb.from('clientes').update({ tel_extra: extra, atualizado_em: new Date().toISOString() }).eq('cod', cod);
    if (error) return toast('Erro ao salvar: ' + error.message, true);
    toast('Telefone adicionado.'); await recarregarEAbrir(cod);
  };
  document.getElementById('salvar').onclick = async () => {
    const spc = document.getElementById('spc').checked;
    const { error } = await sb.from('clientes').update({
      situacao: document.getElementById('sit').value, spc, spc_data: spc ? (document.getElementById('spc-data').value || null) : null,
      obs: document.getElementById('obs').value.trim() || null, atualizado_em: new Date().toISOString(),
    }).eq('cod', cod);
    if (error) return toast('Erro ao salvar: ' + error.message, true);
    toast('Situação salva.'); await recarregarEAbrir(cod);
  };
  document.getElementById('reg').onclick = async () => {
    const res = document.getElementById('ct-res').value.trim();
    if (!res) return toast('Descreva o que aconteceu no contato.', true);
    const val = document.getElementById('ct-pval').value.replace(/\./g, '').replace(',', '.');
    const sitApos = document.getElementById('ct-sit').value || null;
    const atual = S.linhas.find((x) => x.cod === cod)?.situacao;
    if (!sitApos && atual === 'Não contatado') return toast('Ao registrar um contato, escolha a nova situação: o cliente não pode continuar como “Não contatado”.', true);
    const { error } = await sb.from('contatos').insert({
      cod, canal: document.getElementById('ct-canal').value, resultado: res, situacao_apos: sitApos,
      promessa_data: document.getElementById('ct-pdata').value || null, promessa_valor: val ? Number(val) : null,
      proximo_contato: document.getElementById('ct-prox').value || null, usuario_nome: S.perfil.nome,
    });
    if (error) return toast('Erro ao registrar: ' + error.message, true);
    if (sitApos) await sb.from('clientes').update({ situacao: sitApos, atualizado_em: new Date().toISOString() }).eq('cod', cod);
    toast('Contato registrado.'); await recarregarEAbrir(cod);
  };
}
/** Popup de confirmação (sim/não). Devolve true se a pessoa confirmou. */
function confirmarPopup(titulo, html, rotuloSim = 'Confirmar') {
  return new Promise((resolve) => {
    const div = document.createElement('div');
    div.className = 'fundo-modal'; div.id = 'fundo-confirma'; div.style.zIndex = 40;
    div.innerHTML = `<div class="modal" style="width:min(460px,100%);margin-top:90px"><h3>${esc(titulo)}</h3><p>${html}</p>
      <button class="btn" id="cf-sim">${esc(rotuloSim)}</button> <button class="btn sec" id="cf-nao">Voltar</button></div>`;
    document.body.appendChild(div);
    const fim = (r) => { div.remove(); resolve(r); };
    div.querySelector('#cf-sim').onclick = () => fim(true);
    div.querySelector('#cf-nao').onclick = () => fim(false);
  });
}
const RESULTADO_ROT = { 'Recebido parcial': 'parcial', Quitado: 'total' };
async function recarregarEAbrir(cod) {
  await carregar();
  const rolagem = document.querySelector('.fundo-modal')?.scrollTop || 0;
  desenhar();   // refaz cabeçalho (contador de "A conferir") e a aba atual
  await fichaCliente(cod);
  const m = document.querySelector('.fundo-modal'); if (m) m.scrollTop = rolagem;
}

/* ------------------------------------------------------------------ confirmação de recebimento */
const num = (txt) => { const t = String(txt || '').trim().replace(/\./g, '').replace(',', '.'); return t === '' ? null : Number(t); };
const STATUS_ROT = { aguardando: 'Aguardando confirmação', confirmado: 'Confirmado', nao_confirmado: 'Não confirmado', cancelado: 'Cancelado', estornado: 'Estornado' };

function linhaPagamento(p) {
  const idade = Math.floor((Date.now() - new Date(p.informado_em)) / 864e5);
  return `<b>${p.valor_informado != null ? brl(p.valor_informado) : 'valor não informado'}</b> · ${esc(p.forma)}${p.data_prevista ? ' · previsto para ' + dataBR(p.data_prevista) : ''}<br>
    <small class="muted">informado por ${esc(p.informado_por_nome || '—')} em ${dataLocal(p.informado_em, true)}${p.status === 'aguardando' ? ` (${idade === 0 ? 'hoje' : 'há ' + idade + ' d'})` : ''}</small>${p.obs ? `<br>${esc(p.obs)}` : ''}`;
}

function formConfirmacao(p) {
  return `<div class="campo-conf" data-pid="${p.id}">
    <div class="pag-linha">
      <div class="campo"><label>Resultado (conferido no extrato)</label><select data-f="res"><option value="Recebido parcial">Recebimento parcial</option><option value="Quitado">Recebimento total (quita a dívida)</option></select></div>
      <div class="campo"><label>Valor recebido (R$)</label><input data-f="val" inputmode="decimal" placeholder="0,00" value="${p.valor_informado != null ? String(p.valor_informado).replace('.', ',') : ''}"></div>
      <div class="campo"><label>Data do recebimento</label><input type="date" data-f="data" value="${new Date().toISOString().slice(0, 10)}"></div>
      <div class="campo"><label>Observação</label><input data-f="obs" placeholder="Ex.: Pix de 14h no extrato"></div>
    </div>
    <button class="btn peq" data-acao="confirmar">Confirmar recebimento</button>
    <button class="btn sec peq" data-acao="negar">Não caiu / não confirmado</button>
  </div>`;
}

function cardPagamento(l) {
  const todos = S.pagamentos.filter((p) => p.cod === l.cod);
  const ag = todos.find((p) => p.status === 'aguardando');
  let corpo = '';
  if (ag) {
    corpo += `<div class="aviso">Aguardando conferência com o financeiro:<br>${linhaPagamento(ag)}</div>`;
    if (podeConfirmar()) corpo += formConfirmacao(ag);
    else corpo += '<p class="muted">A cobrança confirma depois de conferir com o financeiro. A situação muda sozinha quando for confirmado.</p>';
    if (podeEditar()) corpo += `<p><button class="btn sec peq" data-cancela="${ag.id}">Cancelar este aviso</button></p>`;
  } else if (podeEditar() && l.ativo && l.situacao !== 'Falecido') {
    corpo += `<h4 style="margin:0 0 6px">Lançar recebimento</h4>
    <p class="muted" style="margin-top:0">O dinheiro já foi conferido com o financeiro? Lance aqui o valor que entrou.</p>
    <div class="cols" style="gap:8px"><div class="campo"><label>Valor recebido (R$)</label><input id="rc-val" inputmode="decimal" placeholder="0,00"></div>
    <div class="campo"><label>Tipo</label><select id="rc-tipo"><option value="Recebido parcial">Parcial</option><option value="Quitado">Total (quita a dívida)</option></select></div></div>
    <div class="cols" style="gap:8px"><div class="campo"><label>Data do recebimento</label><input type="date" id="rc-data" value="${new Date().toISOString().slice(0, 10)}"></div>
    <div class="campo"><label>Forma</label><select id="rc-forma">${FORMAS_PAGAMENTO.map((f) => `<option>${f}</option>`).join('')}</select></div></div>
    <div class="campo"><label>Observação</label><input id="rc-obs"></div>
    <button class="btn" id="rc-lancar">Lançar recebimento</button>
    <hr style="margin:14px 0"><h4 style="margin:0 0 6px">Ainda não conferiu?</h4>
    <p class="muted" style="margin-top:0">O cliente disse que vai pagar ou mandou comprovante? Registre aqui. Fica “Pagamento informado” até você conferir com o financeiro e confirmar aqui.</p>
    <div class="cols" style="gap:8px"><div class="campo"><label>Valor informado (R$)</label><input id="pg-val" inputmode="decimal" placeholder="0,00"></div>
    <div class="campo"><label>Forma</label><select id="pg-forma">${FORMAS_PAGAMENTO.map((f) => `<option>${f}</option>`).join('')}</select></div></div>
    <div class="cols" style="gap:8px"><div class="campo"><label>Data prevista</label><input type="date" id="pg-data"></div>
    <div class="campo"><label>Observação</label><input id="pg-obs" placeholder="Ex.: mandou comprovante no WhatsApp"></div></div>
    <button class="btn" id="pg-informar">Informar pagamento</button>`;
  } else if (!todos.length) corpo += '<p class="muted">Nenhum pagamento informado.</p>';
  const anteriores = todos.filter((p) => p.status !== 'aguardando');
  if (anteriores.length) {
    corpo += `<details style="margin-top:10px"><summary>Histórico de pagamentos (${anteriores.length})</summary>${anteriores.map((p) => `<div class="hist">${linhaPagamento(p)}<br>
      <span class="tag ${p.status === 'confirmado' ? 'novo' : ''}">${STATUS_ROT[p.status]}</span>
      ${p.status === 'confirmado' ? `<b>${brl(p.valor_confirmado)}</b> recebidos em ${dataBR(p.data_recebimento)} (${esc(p.resultado)}) · confirmado por ${esc(p.confirmado_por_nome || '—')}` : p.confirmado_por_nome ? `por ${esc(p.confirmado_por_nome)}` : ''}${p.status === 'estornado' ? `<br><small>estornado por ${esc(p.estornado_por_nome || '—')} em ${dataLocal(p.estornado_em, true)}${p.obs_estorno ? ' · ' + esc(p.obs_estorno) : ''}</small>` : ''}${p.status === 'confirmado' && podeConfirmar() ? `<br><button class="btn sec peq" data-estorna="${p.id}" data-valor="${p.valor_confirmado}">Estornar recebimento</button>` : ''}${p.obs_confirmacao ? `<br><small>${esc(p.obs_confirmacao)}</small>` : ''}</div>`).join('')}</details>`;
  }
  return `<div class="card ${ag ? 'pend' : ''}"><h3>Confirmação de recebimento</h3>${corpo}</div>`;
}

/** Liga os botões do card de pagamento (ficha) e o formulário de confirmação. */
function ligarPagamento(l, depois) {
  const raiz = document.getElementById('modal-area');
  ligarAcoesPagamento(raiz, depois);
  document.getElementById('rc-lancar')?.addEventListener('click', async () => {
    const v = num(document.getElementById('rc-val').value);
    if (!(v > 0)) return toast('Informe o valor recebido (ex.: 150,00).', true);
    const tipo = document.getElementById('rc-tipo').value;
    const ok = await confirmarPopup('Confirmar recebimento', `Deseja confirmar o recebimento ${RESULTADO_ROT[tipo]} de <b>${brl(v)}</b>, da cliente <b>${esc(l.nome)}</b>?`);
    if (!ok) return;
    const { error } = await sb.rpc('registrar_recebimento', { p_cod: l.cod, p_resultado: tipo, p_valor: v,
      p_data: document.getElementById('rc-data').value || null, p_forma: document.getElementById('rc-forma').value, p_obs: document.getElementById('rc-obs').value.trim() });
    if (error) return toast('Erro: ' + error.message, true);
    toast('Recebimento lançado.'); depois();
  });
  document.getElementById('pg-informar')?.addEventListener('click', async () => {
    const v = num(document.getElementById('pg-val').value);
    if (v != null && !(v > 0)) return toast('Informe um valor válido (ex.: 150,00).', true);
    const { error } = await sb.rpc('informar_pagamento', { p_cod: l.cod, p_valor: v, p_data: document.getElementById('pg-data').value || null, p_forma: document.getElementById('pg-forma').value, p_obs: document.getElementById('pg-obs').value.trim() });
    if (error) return toast('Erro: ' + error.message, true);
    toast('Pagamento informado. Confirme aqui quando o financeiro conferir (aba Agenda > A conferir).'); depois();
  });
}
function ligarAcoesPagamento(raiz, depois) {
  raiz.querySelectorAll('[data-cancela]').forEach((b) => (b.onclick = async () => {
    const { error } = await sb.rpc('cancelar_pagamento', { p_id: +b.dataset.cancela });
    if (error) return toast('Erro: ' + error.message, true);
    toast('Aviso cancelado. A situação anterior foi restaurada.'); depois();
  }));
  raiz.querySelectorAll('[data-estorna]').forEach((b) => (b.onclick = async () => {
    const pg = S.pagamentos.find((p) => p.id === +b.dataset.estorna);
    const nome = S.clientes.find((c) => c.cod === pg?.cod)?.nome || '';
    if (!(await confirmarPopup('Estornar recebimento', `Deseja estornar o recebimento de <b>${brl(+b.dataset.valor)}</b>, da cliente <b>${esc(nome)}</b>? Ele sai dos totais e a situação é recalculada.`, 'Estornar'))) return;
    const { error } = await sb.rpc('estornar_recebimento', { p_id: +b.dataset.estorna, p_obs: null });
    if (error) return toast('Erro: ' + error.message, true);
    toast('Recebimento estornado.'); depois();
  }));
  raiz.querySelectorAll('.campo-conf').forEach((bloco) => {
    const id = +bloco.dataset.pid;
    const f = (k) => bloco.querySelector(`[data-f="${k}"]`).value;
    bloco.querySelector('[data-acao="confirmar"]').onclick = async () => {
      const v = num(f('val'));
      if (!(v > 0)) return toast('Informe o valor que você viu no extrato.', true);
      const nome = S.clientes.find((c) => c.cod === (S.pagamentos.find((p) => p.id === id) || {}).cod)?.nome || '';
      if (!(await confirmarPopup('Confirmar recebimento', `Deseja confirmar o recebimento ${RESULTADO_ROT[f('res')]} de <b>${brl(v)}</b>, da cliente <b>${esc(nome)}</b>?`))) return;
      const { error } = await sb.rpc('confirmar_pagamento', { p_id: id, p_confirmado: true, p_resultado: f('res'), p_valor: v, p_data: f('data') || null, p_obs: f('obs').trim() });
      if (error) return toast('Erro: ' + error.message, true);
      toast('Recebimento confirmado.'); depois();
    };
    bloco.querySelector('[data-acao="negar"]').onclick = async () => {
      const { error } = await sb.rpc('confirmar_pagamento', { p_id: id, p_confirmado: false, p_resultado: null, p_valor: null, p_data: null, p_obs: f('obs').trim() });
      if (error) return toast('Erro: ' + error.message, true);
      toast('Marcado como não confirmado. A situação anterior foi restaurada.'); depois();
    };
  });
}

function listaAgenda(itens, vazio, comValor) {
  if (!itens.length) return `<p class="muted">${vazio}</p>`;
  const modelo = localStorage.getItem('msg_modelo') || MENSAGEM_PADRAO;
  return GRUPOS_AGENDA.map(([g, rot]) => {
    const xs = itens.filter((x) => x.grupo === g); if (!xs.length) return '';
    return `<h4 style="margin:14px 0 6px">${rot} <span class="muted">(${xs.length})</span></h4>
    <div class="tabela-rolagem"><table><thead><tr><th>Data</th><th>Cliente</th>${comValor ? '<th class="n">Prometido</th>' : ''}<th class="n">Saldo atual</th><th>Último contato</th><th></th></tr></thead><tbody>
    ${xs.map((x) => `<tr class="clic ${g === 'atrasado' ? 'velha' : ''}" data-ficha="${esc(x.cod)}"><td>${dataBR(x.data)}<br><small class="muted">${x.dias === 0 ? 'hoje' : x.dias < 0 ? `há ${-x.dias} dia(s)` : `em ${x.dias} dia(s)`}</small></td>
      <td><b>${esc(x.cod)} · ${esc(x.nome)}</b><br><span class="tag" data-sit="${esc(x.situacao)}">${esc(x.situacao)}</span></td>
      ${comValor ? `<td class="n">${x.valor ? brl(x.valor) : '—'}</td>` : ''}<td class="n">${brl(x.saldo)}</td>
      <td><small>${esc(String(x.nota).slice(0, 90))}</small></td>
      <td>${x.celular ? `<a class="btn wa peq" target="_blank" rel="noopener noreferrer" data-wa href="${linkWhatsApp(x.celular.wa, montarMensagem(modelo, x.nome, x.saldo))}">WhatsApp</a>` : ''}</td></tr>`).join('')}
    </tbody></table></div>`;
  }).join('');
}

function viewAgenda() {
  if (!S.imps.length) return semDados();
  const ag = montarAgenda(S.linhas);
  const sub = S.agendaSub || 'conferir';
  const nConf = aguardando().length + ag.promessas.length, nRet = ag.retornos.length;
  const cab = `<div class="subabas"><button data-sub="conferir" class="${sub === 'conferir' ? 'ativo' : ''}">A conferir (${nConf})</button>
    <button data-sub="retornos" class="${sub === 'retornos' ? 'ativo' : ''}">Retornos agendados (${nRet})</button></div>`;
  if (sub === 'retornos') {
    $c().innerHTML = `${cab}<div class="card"><h2>Retornos agendados (${nRet})</h2>
      <p class="muted">Próximo contato combinado no último registro de cada cliente. Tocar na linha abre a ficha para registrar o contato.</p>
      ${listaAgenda(ag.retornos, 'Nenhum retorno agendado. Ao registrar um contato, preencha “Próximo contato”.', false)}</div>`;
    ligarAgenda(); return;
  }
  viewConferir(cab, ag);
}

function ligarAgenda() {
  document.querySelectorAll('#conteudo [data-sub]').forEach((b) => (b.onclick = () => { S.agendaSub = b.dataset.sub; desenhar(); }));
  document.querySelectorAll('#conteudo [data-ficha]').forEach((el) => (el.onclick = (e) => { if (e.target.closest('a[data-wa]')) return; e.preventDefault(); fichaCliente(el.dataset.ficha); }));
}

function viewConferir(cab, ag) {
  const fila = aguardando().slice().sort((a, b) => (a.informado_em > b.informado_em ? 1 : -1));
  const nomeDe = (cod) => S.clientes.find((c) => c.cod === cod)?.nome || cod;
  const saldoDe = (cod) => S.linhas.find((x) => x.cod === cod)?.saldo || 0;
  const tratados = S.pagamentos.filter((p) => p.status !== 'aguardando').slice(0, 30);
  $c().innerHTML = `${cab}
  <div class="card"><h2>Pagamentos informados, aguardando conferência (${fila.length})</h2>
    <p class="muted">${podeConfirmar() ? 'Confira cada pagamento com o financeiro e confirme com o valor que realmente entrou.' : 'Pagamentos que a cobrança informou e que ainda aguardam conferência com o financeiro. Você acompanha; quem confirma é a cobrança.'}</p>
    ${fila.length ? fila.map((p) => `<div class="card" style="margin-bottom:10px">
      <div class="pag-linha" style="grid-template-columns:1.2fr 2fr">
        <div><a href="#" data-ficha="${esc(p.cod)}"><b>${esc(p.cod)} · ${esc(nomeDe(p.cod))}</b></a><br><small class="muted">dívida em aberto: ${brl(saldoDe(p.cod))}</small></div>
        <div>${linhaPagamento(p)}</div>
      </div>
      ${podeConfirmar() ? `<div style="margin-top:10px">${formConfirmacao(p)}</div>` : ''}
    </div>`).join('') : '<p>Nada aguardando conferência.</p>'}
  </div>
  <div class="card"><h2>Promessas de pagamento (${ag.promessas.length})</h2>
    <p class="muted">Data e valor prometidos no último contato de cada cliente. Quando a data chegar, confira se o dinheiro entrou e lance o recebimento na ficha do cliente. Se não entrou, registre um novo contato.</p>
    ${listaAgenda(ag.promessas, 'Nenhuma promessa de pagamento em aberto. Ao registrar um contato, preencha “Promessa de pagamento”.', true)}</div>
  <div class="card"><h3>Tratados recentemente</h3>
    ${tratados.length ? `<div class="tabela-rolagem" style="max-height:340px"><table><thead><tr><th>Data</th><th>Cliente</th><th>Informado</th><th>Status</th><th class="n">Valor confirmado</th><th>Recebido em</th><th>Confirmado por</th></tr></thead><tbody>
    ${tratados.map((p) => `<tr class="clic" data-ficha="${esc(p.cod)}"><td>${dataLocal(p.confirmado_em || p.estornado_em || p.informado_em, true)}</td><td>${esc(p.cod)} · ${esc(nomeDe(p.cod))}</td><td>${p.valor_informado != null ? brl(p.valor_informado) : '—'} · ${esc(p.forma)}</td>
      <td>${STATUS_ROT[p.status]}${p.resultado ? ' (' + esc(p.resultado) + ')' : ''}</td><td class="n">${p.valor_confirmado != null ? brl(p.valor_confirmado) : '—'}</td><td>${p.data_recebimento ? dataBR(p.data_recebimento) : '—'}</td><td>${esc(p.confirmado_por_nome || '—')}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">Nenhum ainda.</p>'}</div>`;
  const recarregar = async () => { await carregar(); desenhar(); };
  ligarAcoesPagamento($c(), recarregar);
  ligarAgenda();
}

/* ------------------------------------------------------------------ comparativo */
async function viewComparativo() {
  const comDetalhe = S.imps.filter((i) => i.detalhe);
  if (comDetalhe.length < 2) {
    $c().innerHTML = `<div class="card"><h2>Comparativo mensal</h2><p>${S.imps.length ? 'Importe o relatório do mês seguinte para comparar com o anterior.' : 'Ainda não há importações.'}</p></div>${tabelaEvolucao()}`;
    return;
  }
  const opt = (sel) => comDetalhe.map((i) => `<option value="${i.id}" ${i.id === sel ? 'selected' : ''}>${dataBR(i.data_emissao)}</option>`).join('');
  $c().innerHTML = `
  <div class="filtros"><b>Comparar</b><select id="c-a">${opt(S.comp.a)}</select> <b>com</b> <select id="c-b">${opt(S.comp.b)}</select></div>
  <div id="comp-corpo"><p class="muted">Calculando…</p></div>${tabelaEvolucao()}`;
  const rodar = async () => {
    S.comp.a = +document.getElementById('c-a').value; S.comp.b = +document.getElementById('c-b').value;
    const [sa, sb2] = await Promise.all([
      lerTudo('snap_clientes', '*', (q) => q.eq('importacao_id', S.comp.a)),
      lerTudo('snap_clientes', '*', (q) => q.eq('importacao_id', S.comp.b)),
    ]);
    desenharComparativo(comparar(sa, sb2));
  };
  document.getElementById('c-a').onchange = rodar; document.getElementById('c-b').onchange = rodar;
  rodar().catch((e) => toast('Erro: ' + e.message, true));
}
function tabelaEvolucao() {
  if (!S.imps.length) return '';
  return `<div class="card"><h3>Evolução mês a mês</h3><div class="tabela-rolagem"><table><thead><tr><th>Relatório de</th><th class="n">Clientes</th><th class="n">Parcelas</th><th class="n">Saldo</th><th class="n">Corrigido</th><th class="n">Entraram</th><th class="n">Saíram</th><th>Importado por</th><th>Detalhe por cliente</th></tr></thead><tbody>
  ${S.imps.map((i) => `<tr><td>${dataBR(i.data_emissao)}</td><td class="n">${i.qtd_clientes}</td><td class="n">${i.qtd_parcelas}</td><td class="n">${brl(i.total_saldo)}</td><td class="n">${brl(i.total_corrigido)}</td><td class="n">${i.novos}</td><td class="n">${i.saidas}</td><td>${esc(i.importado_por_nome || '')}</td><td>${i.detalhe ? 'mantido' : '<span class="muted">apagado (só os totais)</span>'}</td></tr>`).join('')}
  </tbody></table></div><p class="muted" style="margin-bottom:0">Para não acumular dados pessoais sem necessidade, ao importar um relatório o detalhe por cliente dos relatórios anteriores ao imediatamente anterior é apagado. Ficam só os totais do mês.</p></div>`;
}
function desenharComparativo(c) {
  const nome = (cod) => esc(S.clientes.find((x) => x.cod === cod)?.nome || cod);
  const sit = (cod) => { const k = S.clientes.find((x) => x.cod === cod); return k ? `<span class="tag" data-sit="${esc(k.situacao)}">${esc(k.situacao)}</span>` : ''; };
  const lista = (titulo, itens, cols, vazio) => `<div class="card"><h3>${titulo} (${itens.length})</h3>${itens.length ? `<div class="tabela-rolagem" style="max-height:340px"><table><thead><tr>${cols.map((x) => `<th class="${x.n ? 'n' : ''}">${x.t}</th>`).join('')}</tr></thead><tbody>${itens.map((i) => `<tr class="clic" data-cod="${esc(i.cod)}">${cols.map((x) => `<td class="${x.n ? 'n' : ''}">${x.v(i)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<p class="muted">${vazio}</p>`}</div>`;
  const sinal = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + brl(Math.abs(v));
  document.getElementById('comp-corpo').innerHTML = `
  <div class="grade">
    <div class="kpi"><small>Saldo anterior</small><b>${brl(c.totalA)}</b></div>
    <div class="kpi"><small>Saldo atual</small><b>${brl(c.totalB)}</b><span class="delta ${c.delta > 0 ? 'pos' : 'neg'}">${sinal(c.delta)}</span></div>
    <div class="kpi"><small>Novos devedores</small><b>${c.novos.length}</b><span class="delta pos">+${brl(c.entradas)}</span></div>
    <div class="kpi"><small>Saíram do relatório</small><b>${c.saidas.length}</b><span class="delta neg">−${brl(c.saiu)}</span></div>
    <div class="kpi"><small>Variação de quem ficou</small><b>${sinal(c.variacaoMantidos)}</b><span class="delta muted">${c.reduziram.length} reduziram · ${c.aumentaram.length} aumentaram · ${c.iguais} iguais</span></div>
  </div>
  <p class="muted">Conferência: ${brl(c.totalA)} + ${brl(c.entradas)} (novos) − ${brl(c.saiu)} (saídas) ${c.variacaoMantidos < 0 ? '−' : '+'} ${brl(Math.abs(c.variacaoMantidos))} (variação) = ${brl(c.totalB)} ${c.fecha ? '✔' : '<b>(não fecha: avise o suporte)</b>'}.
  “Saíram” inclui quem pagou, quem foi baixado/renegociado no sistema da loja ou removido do relatório; o motivo não vem no arquivo.</p>
  ${lista('Novos devedores', c.novos, [{ t: 'Cód.', v: (i) => esc(i.cod) }, { t: 'Cliente', v: (i) => nome(i.cod) }, { t: 'Parc.', n: 1, v: (i) => i.qtd }, { t: 'Saldo', n: 1, v: (i) => brl(i.saldo) }], 'Nenhum cliente novo.')}
  ${lista('Saíram do relatório', c.saidas, [{ t: 'Cód.', v: (i) => esc(i.cod) }, { t: 'Cliente', v: (i) => nome(i.cod) }, { t: 'Situação registrada', v: (i) => sit(i.cod) }, { t: 'Saldo que tinham', n: 1, v: (i) => brl(i.saldo) }], 'Ninguém saiu.')}
  ${lista('Reduziram a dívida (pagamento parcial)', c.reduziram, [{ t: 'Cód.', v: (i) => esc(i.cod) }, { t: 'Cliente', v: (i) => nome(i.cod) }, { t: 'Antes', n: 1, v: (i) => brl(i.antes) }, { t: 'Agora', n: 1, v: (i) => brl(i.depois) }, { t: 'Diferença', n: 1, v: (i) => sinal(i.delta) }], 'Ninguém reduziu.')}
  ${lista('Aumentaram a dívida (novas parcelas vencidas)', c.aumentaram, [{ t: 'Cód.', v: (i) => esc(i.cod) }, { t: 'Cliente', v: (i) => nome(i.cod) }, { t: 'Antes', n: 1, v: (i) => brl(i.antes) }, { t: 'Agora', n: 1, v: (i) => brl(i.depois) }, { t: 'Diferença', n: 1, v: (i) => sinal(i.delta) }], 'Ninguém aumentou.')}`;
  document.querySelectorAll('#comp-corpo tr[data-cod]').forEach((tr) => (tr.onclick = () => fichaCliente(tr.dataset.cod)));
}

/* ------------------------------------------------------------------ importar */
function viewImportar() {
  const ultima = S.imps[0];
  $c().innerHTML = `
  <div class="card"><h2>Importar relatório mensal</h2>
    <p>Envie o arquivo <b>Inadimplentes (.htm)</b> gerado pelo sistema da loja. O arquivo é lido aqui no seu navegador; só os dados tratados vão para o banco.
    ${ultima ? `Última importação: relatório de <b>${dataBR(ultima.data_emissao)}</b>.` : 'Esta será a primeira importação.'}</p>
    <div class="zona-arq"><input type="file" id="arq" accept=".htm,.html"></div></div>
  <div id="previa"></div>`;
  document.getElementById('arq').onchange = async (e) => {
    const arq = e.target.files[0]; if (!arq) return;
    const prev = document.getElementById('previa');
    try {
      const parsed = parseRelatorio(decodificar(await arq.arrayBuffer()));
      S.parsed = parsed; S.arquivo = arq.name;
      prev.innerHTML = renderPrevia(parsed);
      document.getElementById('confirmar')?.addEventListener('click', confirmarImportacao);
    } catch (err) { console.error(err); prev.innerHTML = `<div class="aviso perigo">${esc(err.message)}</div>`; }
  };
}
function renderPrevia(p) {
  const c = p.conferencia, r = p.rodape, ult = S.imps[0];
  const pv = previaImportacao(p, S.clientes);
  const chk = (ok, txt) => `<div class="chk ${ok ? 'ok' : 'no'}"><span class="ic">${ok ? '✔' : '✖'}</span><span>${txt}</span></div>`;
  const ordemOk = !ult || p.data_emissao > ult.data_emissao;
  const bloqueia = !c.saldo_ok || !p.data_emissao || !ordemOk;
  return `<div class="card"><h3>Conferência do arquivo — ${esc(p.empresa)} · emitido em ${dataBR(p.data_emissao)}</h3>
    ${chk(c.saldo_ok, `Soma dos saldos (${brl(c.soma_saldo)}) ${c.saldo_ok ? 'bate com' : '<b>NÃO bate com</b>'} o “Total Geral” do rodapé (${brl(r.total_geral)}).`)}
    ${chk(c.corr_ok, `Soma do valor corrigido (${brl(c.soma_corr)}) × rodapé (${brl(r.total_corrigido)}); pequenas diferenças de centavos são arredondamento do sistema.`)}
    ${chk(!!p.data_emissao, `Data de emissão: ${dataBR(p.data_emissao) || 'não encontrada'}`)}
    ${chk(ordemOk, ordemOk ? 'Data posterior à última importação.' : `<b>Já existe importação de ${dataBR(ult.data_emissao)} ou mais recente.</b> Importe em ordem cronológica.`)}
    ${p.avisos.filter((a) => !/Total Geral|data de emissão/i.test(a)).map((a) => chk(false, esc(a))).join('')}
    <div class="grade" style="margin-top:12px">
      <div class="kpi"><small>Clientes no arquivo</small><b>${c.qtd_clientes}</b></div>
      <div class="kpi"><small>Parcelas</small><b>${c.qtd_parcelas}</b></div>
      <div class="kpi"><small>Saldo</small><b>${brl(c.soma_saldo)}</b>${ult ? delta(c.soma_saldo, +ult.total_saldo) : ''}</div>
      <div class="kpi"><small>Com WhatsApp (celular)</small><b>${p.clientes.filter((x) => x.telefones.some((t) => t.tipo === 'celular')).length}</b><span class="delta muted">${p.clientes.filter((x) => !x.telefones.length).length} sem telefone</span></div>
    </div>
    <h3>O que vai acontecer</h3>
    <ul><li><b>${pv.novos.length}</b> cliente(s) novo(s) no cadastro</li>
    <li><b>${pv.saem.length}</b> cliente(s) que estavam ativos e <b>não vieram</b> neste relatório (ficam marcados como “saiu do relatório”, com o histórico preservado)</li>
    <li><b>${pv.voltam.length}</b> cliente(s) que tinham saído e <b>voltaram</b> (viram “reincidente” e a situação recomeça em “Não contatado”)</li>
    <li>Situação, SPC, observações, telefones cadastrados por nós e histórico de contatos <b>não são alterados</b> nos demais clientes.</li>
    ${S.imps.length >= 2 ? `<li><b>Limpeza:</b> o detalhe por cliente e por parcela do relatório de <b>${dataBR(S.imps[1].data_emissao)}</b> será <b>apagado</b> (fica só a linha de totais do mês). Seguem disponíveis para comparação o relatório atual (${dataBR(S.imps[0].data_emissao)}) e o que você está importando agora. Não dá para desfazer.</li>` : '<li>Os dois últimos relatórios ficam guardados com detalhe para o comparativo; os mais antigos têm o detalhe apagado automaticamente.</li>'}</ul>
    <button class="btn" id="confirmar" ${bloqueia ? 'disabled' : ''}>Confirmar importação</button>
    ${bloqueia ? '<span class="muted"> Corrija os itens marcados com ✖ para liberar.</span>' : ''}</div>`;
}
async function confirmarImportacao() {
  const p = S.parsed; if (!p) return;
  const btn = document.getElementById('confirmar'); btn.disabled = true; btn.textContent = 'Importando…';
  const payload = {
    data_emissao: p.data_emissao, arquivo: S.arquivo, total_geral: p.rodape.total_geral, total_corrigido: p.rodape.total_corrigido,
    total_periodo: p.rodape.total_periodo, pct_inadimplencia: p.rodape.pct_inadimplencia,
    clientes: p.clientes.map((c) => ({ cod: c.cod, nome: c.nome, cpf: c.cpf, telefones: c.telefones, obs: c.obs, situacao_sugerida: c.situacao_sugerida, parcelas: c.parcelas })),
  };
  const { data, error } = await sb.rpc('importar_relatorio', { p: payload });
  if (error) { btn.disabled = false; btn.textContent = 'Confirmar importação'; return toast('Erro na importação: ' + error.message, true); }
  S.parsed = null;
  toast(`Importado: ${data.clientes} clientes, ${data.parcelas} parcelas (${data.novos} novos, ${data.saidas} saíram).${data.detalhes_apagados ? ' Detalhe do relatório mais antigo apagado.' : ''}`);
  await carregar(); S.aba = 'painel'; desenhar();
}

/* ------------------------------------------------------------------ início */
if (!configurado) telaConfigurar();
else { sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT' && S.perfil) { S.perfil = null; telaLogin('Sessão expirada. Entre novamente.'); } }); iniciar(); }
