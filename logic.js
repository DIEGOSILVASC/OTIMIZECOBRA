// Lógica pura (sem DOM, sem rede) — testável em Node.

export const SITUACOES = ['Não contatado', 'Em contato', 'Promessa de pagamento', 'Pagamento informado', 'Recebido parcial',
  'Quitado', 'Em cobrança', 'Disse que não vai pagar', 'Sem contato', 'Falecido'];
/** Situações que a cobrança escolhe à mão. As outras três nascem do fluxo de confirmação de recebimento. */
/** Situações que só nascem de um recebimento lançado (com valor) ou do aviso de pagamento: não aparecem no seletor manual. */
export const SITUACOES_RECEBIMENTO = ['Recebido parcial', 'Quitado'];
export const SITUACOES_MANUAIS = SITUACOES.filter((s) => s !== 'Pagamento informado' && !SITUACOES_RECEBIMENTO.includes(s));
export const FORMAS_PAGAMENTO = ['Pix', 'Dinheiro', 'Cartão', 'Boleto', 'Transferência', 'Outro'];
export const CANAIS = ['WhatsApp', 'Ligação', 'SMS', 'Presencial', 'Carta', 'Outro'];

export const FAIXAS = [
  { id: 'f1', rot: 'Até 30 dias', max: 30 },
  { id: 'f2', rot: '31 a 90 dias', max: 90 },
  { id: 'f3', rot: '91 a 180 dias', max: 180 },
  { id: 'f4', rot: '181 a 365 dias', max: 365 },
  { id: 'f5', rot: '1 a 3 anos', max: 1095 },
  { id: 'f6', rot: '3 a 5 anos', max: 1825 },
  { id: 'f7', rot: 'Mais de 5 anos', max: Infinity },
];
export const faixaDe = (atraso) => FAIXAS.find((f) => atraso <= f.max);

const nf = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const brl = (n) => nf.format(Number(n) || 0);
export const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
/** Data (e opcionalmente hora) de um timestamp, no fuso do navegador. */
export const dataLocal = (ts, comHora = false) => (ts ? new Date(ts).toLocaleString('pt-BR', comHora ? { dateStyle: 'short', timeStyle: 'short' } : { dateStyle: 'short' }) : '');
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** A parcela venceu há 5 anos ou mais na data de referência? (contagem a partir do vencimento) */
export function acimaDe5Anos(venctoISO, refISO) {
  const v = new Date(venctoISO + 'T00:00:00Z');
  v.setUTCFullYear(v.getUTCFullYear() + 5);
  return v <= new Date(refISO + 'T00:00:00Z');
}

/** Une telefones do relatório e os cadastrados à mão, sem repetir. */
export function telefonesDoCliente(c) {
  const vistos = new Set();
  const out = [];
  for (const [lista, origem] of [[c.tel_relatorio, 'relatório'], [c.tel_extra, 'manual']]) {
    for (const t of lista || []) {
      if (!t || !t.wa || vistos.has(t.wa)) continue;
      vistos.add(t.wa);
      out.push({ ...t, origem });
    }
  }
  // celulares primeiro (têm WhatsApp)
  return out.sort((a, b) => (a.tipo === 'celular' ? 0 : 1) - (b.tipo === 'celular' ? 0 : 1));
}

export const primeiroNome = (nome) => {
  const p = String(nome || '').trim().split(/\s+/)[0] || '';
  return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
};
export const montarMensagem = (modelo, nome, valor) =>
  modelo.replaceAll('{nome}', primeiroNome(nome)).replaceAll('{valor}', brl(valor));

/** Abre o WhatsApp Web direto na conversa (wa = só dígitos, com 55). */
export const linkWhatsApp = (wa, texto = '') =>
  `https://web.whatsapp.com/send?phone=${encodeURIComponent(wa)}${texto ? '&text=' + encodeURIComponent(texto) : ''}`;

/**
 * Junta clientes + parcelas ativas + contatos em linhas prontas para a tela.
 * contatos deve vir ordenado do mais novo para o mais antigo.
 */
export function montarLinhas(clientes, parcelas, contatos, refISO, pagamentos = []) {
  const porCod = new Map();
  for (const p of parcelas) {
    if (!p.ativa) continue;
    if (!porCod.has(p.cod)) porCod.set(p.cod, []);
    porCod.get(p.cod).push(p);
  }
  const ultimo = new Map();
  const qtdContatos = new Map();
  for (const ct of contatos) {
    if (!ultimo.has(ct.cod)) ultimo.set(ct.cod, ct);
    qtdContatos.set(ct.cod, (qtdContatos.get(ct.cod) || 0) + 1);
  }
  // Recebimentos confirmados DEPOIS da data de emissão do relatório vigente abatem o saldo.
  // (O que entrou até a emissão já está refletido no próprio relatório; o próximo relatório absorve o resto.)
  const recebido = new Map(); const ultReceb = new Map();
  for (const pg of pagamentos) {
    if (pg.status !== 'confirmado') continue;
    if (pg.data_recebimento && pg.data_recebimento > refISO) recebido.set(pg.cod, (recebido.get(pg.cod) || 0) + Number(pg.valor_confirmado || 0));
    if (!ultReceb.has(pg.cod) || pg.confirmado_em > ultReceb.get(pg.cod)) ultReceb.set(pg.cod, pg.confirmado_em);
  }
  const hoje = new Date().toISOString().slice(0, 10);
  return clientes.map((c) => {
    const ps = porCod.get(c.cod) || [];
    const saldoRelatorio = ps.reduce((s, p) => s + Number(p.saldo), 0);
    const recebidoDesde = Math.round((recebido.get(c.cod) || 0) * 100) / 100;
    const saldo = Math.max(0, Math.round((saldoRelatorio - recebidoDesde) * 100) / 100);
    const corrigido = ps.reduce((s, p) => s + Number(p.corrigido), 0);
    const maxAtraso = ps.reduce((m, p) => Math.max(m, p.atraso), 0);
    const velhas = ps.filter((p) => acimaDe5Anos(p.vencto, refISO));
    const saldoVelho = velhas.reduce((s, p) => s + Number(p.saldo), 0);
    const ult = ultimo.get(c.cod) || null;
    const proximo = ult?.proximo_contato || null;
    const tels = telefonesDoCliente(c);
    return {
      ...c, parcelas: ps, saldo, saldoRelatorio, recebidoDesde, ultimoRecebimentoEm: ultReceb.get(c.cod) || null, corrigido, maxAtraso, qtdParcelas: ps.length,
      temVelha: velhas.length > 0, todasVelhas: ps.length > 0 && velhas.length === ps.length, saldoVelho,
      spcVelha: !!c.spc && velhas.length > 0,
      ultimoContato: ult, qtdContatos: qtdContatos.get(c.cod) || 0,
      retornoPendente: !!c.ativo && c.situacao !== 'Falecido' && !!proximo && proximo <= hoje,
      parado30: !!c.ativo && c.situacao !== 'Falecido' && !!ult && Date.now() - new Date(ult.data_hora) > 30 * 864e5 && !(proximo && proximo <= hoje),
      telefones: tels, celular: tels.find((t) => t.tipo === 'celular') || null,
    };
  });
}

/** Painel: totais por faixa de atraso (sobre parcelas ativas). */
export function envelhecimento(parcelas) {
  const r = FAIXAS.map((f) => ({ ...f, qtd: 0, saldo: 0 }));
  for (const p of parcelas) {
    if (!p.ativa) continue;
    const f = r.find((x) => p.atraso <= x.max);
    f.qtd += 1; f.saldo += Number(p.saldo);
  }
  return r;
}

/**
 * Comparativo entre duas importações (A = anterior, B = atual), a partir de snap_clientes.
 * Decomposição que fecha: totalB - totalA = entradas - saidas + variacaoMantidos
 */
export function comparar(snapA, snapB) {
  const A = new Map(snapA.map((s) => [s.cod, s]));
  const B = new Map(snapB.map((s) => [s.cod, s]));
  const novos = [], saidas = [], aumentaram = [], reduziram = [], iguais = [];
  for (const [cod, b] of B) {
    const a = A.get(cod);
    if (!a) { novos.push({ cod, saldo: +b.saldo, qtd: b.qtd_parcelas }); continue; }
    const d = Math.round((b.saldo - a.saldo) * 100) / 100;
    const item = { cod, antes: +a.saldo, depois: +b.saldo, delta: d };
    if (d > 0.005) aumentaram.push(item); else if (d < -0.005) reduziram.push(item); else iguais.push(item);
  }
  for (const [cod, a] of A) if (!B.has(cod)) saidas.push({ cod, saldo: +a.saldo, qtd: a.qtd_parcelas });
  const soma = (l, f) => Math.round(l.reduce((s, x) => s + f(x), 0) * 100) / 100;
  const totalA = soma(snapA, (s) => +s.saldo), totalB = soma(snapB, (s) => +s.saldo);
  const entradas = soma(novos, (x) => x.saldo), saiu = soma(saidas, (x) => x.saldo);
  const variacaoMantidos = soma([...aumentaram, ...reduziram], (x) => x.delta);
  return {
    totalA, totalB, delta: Math.round((totalB - totalA) * 100) / 100,
    entradas, saiu, variacaoMantidos,
    fecha: Math.abs((totalB - totalA) - (entradas - saiu + variacaoMantidos)) < 0.02,
    novos: novos.sort((x, y) => y.saldo - x.saldo),
    saidas: saidas.sort((x, y) => y.saldo - x.saldo),
    aumentaram: aumentaram.sort((x, y) => y.delta - x.delta),
    reduziram: reduziram.sort((x, y) => x.delta - y.delta),
    iguais: iguais.length,
  };
}

/** O que a importação vai mudar, vista ANTES de gravar. */
export function previaImportacao(parsed, clientesBanco) {
  const noBanco = new Map(clientesBanco.map((c) => [c.cod, c]));
  const noRelatorio = new Set(parsed.clientes.map((c) => c.cod));
  const novos = parsed.clientes.filter((c) => !noBanco.has(c.cod));
  const voltam = parsed.clientes.filter((c) => noBanco.has(c.cod) && !noBanco.get(c.cod).ativo);
  const saem = clientesBanco.filter((c) => c.ativo && !noRelatorio.has(c.cod));
  return { novos, voltam, saem };
}

/* ---------------------------------------------------------------- desempenho (visão do gestor) */

/** Dia (AAAA-MM-DD) de um timestamp, no fuso do navegador. */
export const diaLocal = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Períodos prontos: '7' e '30' (últimos N dias, contando hoje) e 'mes' (do dia 1 até hoje). */
export function periodo(tipo, hoje = new Date()) {
  const fim = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate(), 12);
  const ini = new Date(fim);
  if (tipo === 'mes') ini.setDate(1); else ini.setDate(ini.getDate() - (Number(tipo) - 1));
  return { de: diaLocal(ini), ate: diaLocal(fim) };
}

export function listaDias(de, ate) {
  const out = [];
  const d = new Date(de + 'T12:00:00');
  const fim = new Date(ate + 'T12:00:00');
  while (d <= fim && out.length < 400) { out.push(diaLocal(d)); d.setDate(d.getDate() + 1); }
  return out;
}

/**
 * Indicadores de trabalho da cobrança no período [de, ate] (datas AAAA-MM-DD, inclusive).
 * linhas = resultado de montarLinhas (situação e saldo ATUAIS); a parte "carteira" não depende do período.
 * Mudanças de situação feitas pela importação (origem 'importacao') não contam como trabalho.
 */
export function desempenho(contatos, historico, linhas, de, ate) {
  const dentro = (ts) => { const d = diaLocal(ts); return d >= de && d <= ate; };
  const cts = contatos.filter((c) => dentro(c.data_hora));
  const porCod = new Map(linhas.map((l) => [l.cod, l]));
  const base = linhas.filter((l) => l.ativo && l.situacao !== 'Falecido');   // carteira trabalhável
  const contatados = new Set(cts.map((c) => c.cod));
  const contatadosNaBase = base.filter((l) => contatados.has(l.cod)).length;

  const porDiaMap = new Map(listaDias(de, ate).map((d) => [d, 0]));
  for (const c of cts) { const d = diaLocal(c.data_hora); if (porDiaMap.has(d)) porDiaMap.set(d, porDiaMap.get(d) + 1); }

  const agrupar = (chave) => {
    const m = new Map();
    for (const c of cts) {
      const k = chave(c) || '—';
      if (!m.has(k)) m.set(k, { nome: k, contatos: 0, clientes: new Set() });
      const g = m.get(k); g.contatos += 1; g.clientes.add(c.cod);
    }
    return [...m.values()].map((g) => ({ nome: g.nome, contatos: g.contatos, clientes: g.clientes.size })).sort((a, b) => b.contatos - a.contatos);
  };

  const comPromessa = cts.filter((c) => c.promessa_data || c.promessa_valor);
  const manuais = historico.filter((h) => h.origem === 'manual' && dentro(h.data_hora));
  const paraMap = new Map();
  for (const h of manuais) {
    if (!paraMap.has(h.para)) paraMap.set(h.para, new Set());
    paraMap.get(h.para).add(h.cod);
  }
  const mudancasPara = {};
  for (const [para, cods] of paraMap) {
    mudancasPara[para] = { clientes: cods.size, saldo: Math.round([...cods].reduce((s, c) => s + (porCod.get(c)?.saldo || 0), 0) * 100) / 100 };
  }

  const nunca = base.filter((l) => l.qtdContatos === 0);
  const parados = base.filter((l) => l.parado30);
  const soma = (l) => Math.round(l.reduce((s, x) => s + x.saldo, 0) * 100) / 100;

  return {
    de, ate,
    totalContatos: cts.length,
    clientesContatados: contatados.size,
    pctCarteira: base.length ? contatadosNaBase / base.length : 0,
    baseTamanho: base.length,
    porDia: [...porDiaMap].map(([dia, n]) => ({ dia, n })),
    porUsuario: agrupar((c) => c.usuario_nome),
    porCanal: agrupar((c) => c.canal),
    promessas: { qtd: comPromessa.length, valor: Math.round(comPromessa.reduce((s, c) => s + Number(c.promessa_valor || 0), 0) * 100) / 100 },
    mudancasPara,
    mudancas: manuais.map((h) => ({ ...h, nome: porCod.get(h.cod)?.nome || h.cod, saldo: porCod.get(h.cod)?.saldo || 0 }))
      .sort((a, b) => (a.data_hora < b.data_hora ? 1 : -1)),
    carteira: {
      nuncaContatados: { qtd: nunca.length, saldo: soma(nunca) },
      semContato30: { qtd: parados.length, saldo: soma(parados) },
      retornosPendentes: { qtd: base.filter((l) => l.retornoPendente).length, saldo: soma(base.filter((l) => l.retornoPendente)) },
    },
  };
}

/** Resumo dos pagamentos no período (para o Desempenho e para a fila "A confirmar"). */
export function resumoPagamentos(pagamentos, de, ate, agora = Date.now()) {
  const dentro = (ts) => { if (!ts) return false; const d = diaLocal(ts); return d >= de && d <= ate; };
  const r2 = (n) => Math.round(n * 100) / 100;
  const informados = pagamentos.filter((p) => dentro(p.informado_em));
  const confirmados = pagamentos.filter((p) => p.status === 'confirmado' && dentro(p.confirmado_em));
  const naoConf = pagamentos.filter((p) => p.status === 'nao_confirmado' && dentro(p.confirmado_em));
  const aguardando = pagamentos.filter((p) => p.status === 'aguardando');
  const soma = (l, k) => r2(l.reduce((s, p) => s + Number(p[k] || 0), 0));
  const por = (res) => { const l = confirmados.filter((p) => p.resultado === res); return { qtd: l.length, valor: soma(l, 'valor_confirmado') }; };
  const dias = (p) => Math.floor((agora - new Date(p.informado_em).getTime()) / 864e5);
  return {
    informados: { qtd: informados.length, valor: soma(informados, 'valor_informado') },
    confirmados: { qtd: confirmados.length, valor: soma(confirmados, 'valor_confirmado') },
    parcial: por('Recebido parcial'), quitado: por('Quitado'),
    naoConfirmados: { qtd: naoConf.length, valor: soma(naoConf, 'valor_informado') },
    aguardando: { qtd: aguardando.length, valor: soma(aguardando, 'valor_informado'), maisDe2Dias: aguardando.filter((p) => dias(p) >= 2).length,
                  maisAntigoDias: aguardando.length ? Math.max(...aguardando.map(dias)) : 0 },
  };
}

/* ------------------------------------------------------------------ agenda */
const somaDiasISO = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const GRUPOS_AGENDA = [['atrasado', 'Atrasados'], ['hoje', 'Hoje'], ['semana', 'Próximos 7 dias'], ['depois', 'Mais adiante']];

/**
 * Agenda da cobrança, a partir do ÚLTIMO contato de cada cliente:
 *  - promessas: promessa de pagamento (data e valor) que ainda não foi seguida de um recebimento confirmado;
 *  - retornos: "próximo contato" combinado.
 * Clientes quitados, falecidos ou que saíram do relatório não entram.
 */
export function montarAgenda(linhas, hoje = new Date().toISOString().slice(0, 10)) {
  const grupo = (d) => (d < hoje ? 'atrasado' : d === hoje ? 'hoje' : d <= somaDiasISO(hoje, 7) ? 'semana' : 'depois');
  const diasAte = (d) => Math.round((new Date(d + 'T12:00:00Z') - new Date(hoje + 'T12:00:00Z')) / 864e5);
  const promessas = [], retornos = [];
  for (const l of linhas) {
    if (!l.ativo || l.situacao === 'Falecido' || l.situacao === 'Quitado') continue;
    const u = l.ultimoContato; if (!u) continue;
    const base = { cod: l.cod, nome: l.nome, saldo: l.saldo, situacao: l.situacao, nota: u.obs || u.resultado || '', celular: l.celular };
    if (u.promessa_data && !(l.ultimoRecebimentoEm && l.ultimoRecebimentoEm >= u.data_hora))
      promessas.push({ ...base, data: u.promessa_data, valor: u.promessa_valor, grupo: grupo(u.promessa_data), dias: diasAte(u.promessa_data) });
    if (u.proximo_contato) retornos.push({ ...base, data: u.proximo_contato, grupo: grupo(u.proximo_contato), dias: diasAte(u.proximo_contato) });
  }
  const ord = (a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.nome.localeCompare(b.nome));
  promessas.sort(ord); retornos.sort(ord);
  const urgentes = (xs) => xs.filter((x) => x.grupo === 'atrasado' || x.grupo === 'hoje').length;
  return { promessas, retornos, urgentesPromessas: urgentes(promessas), urgentesRetornos: urgentes(retornos) };
}
