// Parser do "Relatório de Inadimplentes" (HTML gerado pelo sistema P1).
// Funciona no navegador (DOMParser nativo) e no Node (passando um DOMParser, ex.: jsdom).

export const DDD_PADRAO = '47';

const num = (s) => {
  const t = String(s || '').replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  const v = parseFloat(t);
  return Number.isFinite(v) ? v : null;
};
const iso = (br) => {
  const m = String(br).trim().match(/^(\d{2})\/(\d{2})\/(\d{2,4})$/);
  if (!m) return null;
  const y = m[3].length === 2 ? '20' + m[3] : m[3];
  return `${y}-${m[2]}-${m[1]}`;
};
const txt = (el) => (el.textContent || '').replace(/\u00a0/g, ' ').trim();

/** Lê o arquivo como ArrayBuffer e decodifica (o relatório vem em Windows-1252). */
export function decodificar(buffer) {
  return new TextDecoder('windows-1252').decode(buffer);
}

/**
 * Normaliza um número de telefone brasileiro.
 * Retorna { ddd, numero, tipo: 'celular'|'fixo', wa: '55DDDNUMERO' (apenas dígitos), exibicao } ou null.
 * Regras (premissas do projeto):
 *  - sem DDD  -> assume DDD_PADRAO (47)
 *  - 8 dígitos começando em 6-9 -> celular antigo sem o 9: acrescenta 9
 *  - 8 dígitos começando em 2-5 -> fixo
 */
export function normalizarTelefone(bruto, dddPadrao = DDD_PADRAO) {
  let d = String(bruto || '').replace(/\D/g, '');
  d = d.replace(/^0+/, '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
  let ddd = dddPadrao;
  if (d.length === 10 || d.length === 11) {
    ddd = d.slice(0, 2);
    d = d.slice(2);
  } else if (d.length !== 8 && d.length !== 9) {
    return null;
  }
  if (!/^[1-9]\d$/.test(ddd)) return null;
  let tipo;
  if (d.length === 9) {
    if (d[0] !== '9') return null;
    tipo = 'celular';
  } else if (/^[6-9]/.test(d)) {
    d = '9' + d;
    tipo = 'celular';
  } else if (/^[2-5]/.test(d)) {
    tipo = 'fixo';
  } else {
    return null;
  }
  const exibicao = tipo === 'celular'
    ? `(${ddd}) ${d.slice(0, 5)}-${d.slice(5)}`
    : `(${ddd}) ${d.slice(0, 4)}-${d.slice(4)}`;
  return { ddd, numero: d, tipo, wa: `55${ddd}${d}`, exibicao };
}

/**
 * Interpreta o campo "Fones Res./Cel./Com." (linhas separadas por <br>), que mistura números e anotações.
 * Retorna { telefones: [{...normalizado, rotulo}], obs: 'texto livre', invalidos: [...] }.
 */
export function interpretarFones(linhas, dddPadrao = DDD_PADRAO) {
  const telefones = [];
  const obs = [];
  const invalidos = [];
  const vistos = new Set();
  for (const linhaBruta of linhas) {
    const linha = linhaBruta.replace(/\u00a0/g, ' ').trim();
    if (!linha) continue;
    if (!/\d/.test(linha)) { obs.push(linha); continue; }
    // várias numerações na mesma linha, separadas por "/"
    const partes = linha.split('/');
    let achouAlgum = false;
    const sobras = [];
    for (const parte of partes) {
      const m = parte.match(/\d[\d\s\-.()]*/);
      if (!m) { sobras.push(parte.trim()); continue; }
      const rotulo = (parte.replace(m[0], ' ').replace(/\s+/g, ' ').trim()) || '';
      const n = normalizarTelefone(m[0], dddPadrao);
      if (n) {
        achouAlgum = true;
        if (!vistos.has(n.wa)) { vistos.add(n.wa); telefones.push({ ...n, rotulo }); }
      } else {
        invalidos.push(parte.trim());
      }
    }
    if (!achouAlgum && sobras.length) obs.push(sobras.join(' '));
  }
  return { telefones, obs: obs.join(' | '), invalidos };
}

/** Sugere situação inicial a partir da anotação do relatório (só usada na 1ª vez que o cliente aparece). */
export function sugerirSituacao(obs) {
  const o = (obs || '').toUpperCase();
  if (/FALEC/.test(o)) return 'Falecido';
  if (/SEM CONTATO/.test(o)) return 'Sem contato';
  return null;
}

/**
 * Faz o parse do HTML do relatório.
 * @param {string} html  conteúdo já decodificado
 * @param {typeof DOMParser} DP  DOMParser (padrão: o do navegador)
 */
export function parseRelatorio(html, DP = globalThis.DOMParser) {
  const doc = new DP().parseFromString(html, 'text/html');
  const corpo = doc.body ? txt(doc.body) : '';

  const empresa = (doc.querySelector('b') || { textContent: '' }).textContent.trim();
  const mEmi = corpo.match(/Data de Emiss.{1,2}o:\s*(\d{2}\/\d{2}\/\d{2,4})/);
  const dataEmissao = mEmi ? iso(mEmi[1]) : null;

  const tabela = doc.querySelector('table.p10c');
  if (!tabela) throw new Error('Não encontrei a tabela de inadimplentes. Este arquivo é mesmo o "Relatório de Inadimplentes"?');

  const clientes = [];
  let atual = null;
  const avisos = [];
  const ordemPorChave = new Map();

  for (const tr of tabela.querySelectorAll('tr')) {
    const tds = [...tr.children].filter((c) => c.tagName === 'TD');
    if (!tds.length) continue;
    const t = tds.map(txt);

    if (/Total do Cliente/i.test(t[0])) {
      const valores = t.filter((x) => /^[\d.]+,\d{2}$/.test(x));
      if (atual && valores.length >= 2) { atual.total_saldo = num(valores[0]); atual.total_corr = num(valores[1]); }
      continue;
    }

    let resto;
    if (tds.length >= 10 && /^\d+$/.test(t[0]) && /^\d+-/.test(t[1])) {
      const m = t[1].match(/^(\d+)-(.*)$/);
      const linhasFone = tds[3].innerHTML.split(/<br\s*\/?>/i).map((s) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' '));
      const f = interpretarFones(linhasFone);
      // números que não deu para normalizar não podem se perder: vão para a observação
      if (f.invalidos.length) f.obs = [f.obs, ...f.invalidos.map((i) => `Fone a conferir: ${i}`)].filter(Boolean).join(' | ');
      atual = {
        cod: m[1],
        nome: m[2].trim(),
        cpf: t[2] || null,
        telefones: f.telefones,
        fones_invalidos: f.invalidos,
        obs: f.obs || null,
        situacao_sugerida: sugerirSituacao(f.obs),
        parcelas: [],
      };
      clientes.push(atual);
      resto = t.slice(4);
    } else if (atual && tds.length >= 7 && tds[0].getAttribute('colspan') === '4') {
      resto = t.slice(1);
    } else {
      continue; // linhas separadoras
    }

    const [dtVenda, vencto, saldo, atraso, , corr] = resto;
    const chave = `${atual.cod}|${dtVenda}|${vencto}`;
    atual.parcelas.push({
      dt_venda: iso(dtVenda), vencto: iso(vencto), saldo: num(saldo), atraso: parseInt(atraso, 10), corr: num(corr), _chave: chave,
    });
  }

  // "ordem" desambigua parcelas com mesma venda+vencimento (ordenadas por saldo decrescente, depois pela corrigida)
  for (const c of clientes) {
    const grupos = new Map();
    for (const p of c.parcelas) {
      if (!grupos.has(p._chave)) grupos.set(p._chave, []);
      grupos.get(p._chave).push(p);
    }
    for (const g of grupos.values()) {
      g.sort((a, b) => b.saldo - a.saldo || b.corr - a.corr);
      g.forEach((p, i) => { p.ordem = i + 1; });
    }
    c.parcelas.forEach((p) => delete p._chave);
    if (c.total_saldo == null) avisos.push(`Cliente ${c.cod} sem "Total do Cliente".`);
  }

  // Rodapé
  const money = (re) => { const m = corpo.match(re); return m ? num(m[1]) : null; };
  const rodape = {
    total_geral: money(/Total Geral:\s*R\$\s*([\d.]+,\d{2})/),
    total_corrigido: money(/Total Corrigido:\s*R\$\s*([\d.]+,\d{2})/),
    total_periodo: money(/Total original do per.{1,3}odo:\s*R\$\s*([\d.]+,\d{2})/),
    pct_inadimplencia: money(/inadimpl.{1,3}ncia sobre total:\s*([\d.]+,\d{2})/i),
  };

  const soma = (f) => clientes.reduce((s, c) => s + c.parcelas.reduce((x, p) => x + f(p), 0), 0);
  const conferencia = {
    qtd_clientes: clientes.length,
    qtd_parcelas: clientes.reduce((s, c) => s + c.parcelas.length, 0),
    soma_saldo: Math.round(soma((p) => p.saldo) * 100) / 100,
    soma_corr: Math.round(soma((p) => p.corr) * 100) / 100,
  };
  conferencia.saldo_ok = rodape.total_geral != null && Math.abs(conferencia.soma_saldo - rodape.total_geral) < 0.05;
  // o sistema de origem arredonda a correção por cliente; tolera diferença pequena
  conferencia.corr_ok = rodape.total_corrigido != null && Math.abs(conferencia.soma_corr - rodape.total_corrigido) < 5;
  conferencia.clientes_total_divergente = clientes.filter((c) => c.total_saldo != null
    && Math.abs(c.parcelas.reduce((s, p) => s + p.saldo, 0) - c.total_saldo) > 0.05).length;
  if (!dataEmissao) avisos.push('Não consegui ler a data de emissão.');
  if (!conferencia.saldo_ok) avisos.push('A soma dos saldos NÃO bate com o "Total Geral" do rodapé.');

  return { empresa, data_emissao: dataEmissao, rodape, conferencia, avisos, clientes };
}
