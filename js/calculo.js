// Contas e formatos usados pelo app. Valores sempre em centavos (números inteiros).

const fmtBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const brl = (c) => fmtBRL.format((Number(c) || 0) / 100).replace(/\u00a0/g, ' ');
export const numBR = (c) => (c ? (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
export const fmtPct = (p) => Number(p).toLocaleString('pt-BR', { maximumFractionDigits: 2 });

// "1.234,56" / "1234,56" / "1234.56" / "R$ 50" -> centavos
export function parseMoney(s) {
  s = String(s ?? '').trim().replace(/[^\d.,-]/g, '');
  if (!s || s.startsWith('-')) return 0;
  let n;
  if (s.includes(',')) n = parseFloat(s.replace(/\./g, '').replace(',', '.'));
  else if (/^\d+\.\d{1,2}$/.test(s)) n = parseFloat(s);
  else n = parseFloat(s.replace(/\./g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export function parsePct(s) {
  const v = parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v * 100) / 100 : null;
}

// Repasse = bruto x percentual, arredondado em centavos (metade sobe).
// Mesma conta da função calc_repasse no banco.
export function repasse(brutoCent, percentual) {
  const bp = Math.round(Number(percentual) * 100); // 23% -> 2300
  return Math.floor((brutoCent * bp + 5000) / 10000);
}

// ---------- meses (formato "2026-11"), sempre no horário de Brasília ----------
const pad = (n) => String(n).padStart(2, '0');

export function hojeBrasilia(agora = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(agora);
  const g = (t) => Number(p.find((x) => x.type === t).value);
  return { ano: g('year'), mes: g('month'), dia: g('day') };
}
export function shiftMes(m, d) {
  const [a, mm] = m.split('-').map(Number);
  const t = a * 12 + (mm - 1) + d;
  return Math.floor(t / 12) + '-' + pad((t % 12) + 1);
}
export function mesAtual(agora) {
  const h = hojeBrasilia(agora);
  return h.ano + '-' + pad(h.mes);
}
// Até o dia 5, o padrão é o mês anterior; depois, o mês atual.
export function mesPadrao(agora) {
  const h = hojeBrasilia(agora);
  const m = h.ano + '-' + pad(h.mes);
  return h.dia <= 5 ? shiftMes(m, -1) : m;
}
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const nomeMes = (m) => MESES[Number(m.slice(5, 7)) - 1];
export function mesLabel(m) {
  const n = nomeMes(m);
  return n.charAt(0).toUpperCase() + n.slice(1) + ' de ' + m.slice(0, 4);
}
// Dia de pagar: dia 1 do mês seguinte
export function diaPagamento(m) {
  const [a, mm] = shiftMes(m, 1).split('-');
  return '01/' + mm + '/' + a;
}

// Custo da pelúcia vigente no mês: o último cadastrado a partir de um mês <= m
export function custoDoMes(custos, m) {
  let best = null;
  for (const c of custos) if (c.vigente_desde <= m && (!best || c.vigente_desde > best.vigente_desde)) best = c;
  return best ? Number(best.custo_cent) : 1428;
}

// Linha de um cliente no mês. Se pago, usa os valores congelados.
export function linhaCliente(cliente, arrec, pelucias, custoUnit) {
  const din = Number(arrec?.dinheiro_cent || 0), pix = Number(arrec?.pix_cent || 0), car = Number(arrec?.cartao_cent || 0);
  const pago = !!arrec?.pago;
  const bruto = pago && arrec.bruto_pago_cent != null ? Number(arrec.bruto_pago_cent) : din + pix + car;
  const pct = pago && arrec.percentual_pago != null ? Number(arrec.percentual_pago) : Number(cliente.percentual);
  const rep = pago && arrec.repasse_pago_cent != null ? Number(arrec.repasse_pago_cent) : repasse(bruto, pct);
  const custo = pelucias * custoUnit;
  return { din, pix, car, bruto, pct, repasse: rep, pago, pagoEm: arrec?.pago_em || null, pelucias, custo, liquido: bruto - rep - custo };
}

export function totais(linhas) {
  const t = { bruto: 0, repasse: 0, pelucias: 0, custo: 0, liquido: 0, falta: 0, aPagar: 0, pagos: 0 };
  for (const l of linhas) {
    t.bruto += l.bruto; t.repasse += l.repasse; t.pelucias += l.pelucias; t.custo += l.custo; t.liquido += l.liquido;
    if (l.repasse > 0 || l.pago) t.aPagar++;
    if (l.pago) t.pagos++; else t.falta += l.repasse;
  }
  return t;
}

export function csv(linhas) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  // Ponto e vírgula: abre direto no Excel em português
  return '\ufeff' + linhas.map((l) => l.map(esc).join(';')).join('\r\n');
}

// ---------- WhatsApp ----------
export const soDigitos = (s) => String(s ?? '').replace(/\D/g, '');

// Número no formato que o WhatsApp entende: 55 + DDD + número
export function numeroWhatsApp(s) {
  let d = soDigitos(s);
  if (d.startsWith('0')) d = d.replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return d.length >= 12 ? d : '';
}

export function linkWhatsApp(numero, texto) {
  const n = numeroWhatsApp(numero);
  return 'https://wa.me/' + n + '?text=' + encodeURIComponent(texto);
}

// (11) 98765-4321
export function fmtTelefone(s) {
  let d = soDigitos(s);
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return String(s ?? '');
}

// Extrato do mês para o estabelecimento (sem custo de pelúcia nem líquido do dono)
export function extratoTexto(cliente, l, mes) {
  const pagoEm = l.pagoEm ? new Date(l.pagoEm).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '';
  const linhas = [
    `*LM machine · Repasse de ${nomeMes(mes)}/${mes.slice(0, 4)}*`,
    `Estabelecimento: ${cliente.nome}`,
    '',
    'Arrecadação da máquina no mês:',
    `• Dinheiro: ${brl(l.din)}`,
    `• Pix: ${brl(l.pix)}`,
    `• Cartão: ${brl(l.car)}`,
    `*Total arrecadado: ${brl(l.bruto)}*`,
    '',
    `Seu repasse (${fmtPct(l.pct)}% do total): *${brl(l.repasse)}*`,
  ];
  const chave = cliente.chave_pix ? ` para a chave ${cliente.chave_pix}` : '';
  linhas.push(l.pago ? `Pago via Pix${chave}${pagoEm ? ' em ' + pagoEm : ''}.` : `Pagamento via Pix${chave}.`);
  linhas.push('Segue o comprovante. Qualquer dúvida, estou à disposição!');
  return linhas.join('\n');
}

// ---------- Ranking ----------
// A máquina é configurada para soltar 1 pelúcia a cada R$ 50.
// Tolerância de 10% para cima ou para baixo (R$ 45 a R$ 55): fora disso, o app avisa.
export const META_POR_PELUCIA = 5000, FAIXA_MIN = 4500, FAIXA_MAX = 5500;

// Confere se as pelúcias colocadas batem com o faturamento.
// status: ok | demais (pelúcia demais pro dinheiro) | poucas | sem_pelucia | sem_valor | vazio
export function conferirPelucias(bruto, pelucias) {
  const esperado = Math.round(bruto / META_POR_PELUCIA);
  if (!bruto && !pelucias) return { status: 'vazio', esperado: 0, porPelucia: null, diferenca: 0 };
  if (!bruto) return { status: 'sem_valor', esperado: 0, porPelucia: null, diferenca: pelucias };
  if (!pelucias) return { status: 'sem_pelucia', esperado, porPelucia: null, diferenca: -esperado };
  const porPelucia = Math.round(bruto / pelucias);
  const status = porPelucia < FAIXA_MIN ? 'demais' : porPelucia > FAIXA_MAX ? 'poucas' : 'ok';
  return { status, esperado, porPelucia, diferenca: pelucias - esperado };
}

export const mesesAte = (mes, n) => Array.from({ length: n }, (_, i) => shiftMes(mes, i - n + 1));

// n = 1 (mês) ou 3 (trimestre). Compara com o período imediatamente anterior.
export function ranking({ clientes, arrecs, abasts, custos, mes, n }) {
  const atual = mesesAte(mes, n), anterior = mesesAte(shiftMes(mes, -n), n), hist = mesesAte(mes, 6);
  const arr = new Map(arrecs.map((a) => [a.cliente_id + '|' + a.mes, a]));
  const pel = new Map();
  for (const a of abasts) pel.set(a.cliente_id + '|' + a.mes, (pel.get(a.cliente_id + '|' + a.mes) || 0) + a.quantidade);
  const linha = (cl, m) => linhaCliente(cl, arr.get(cl.id + '|' + m), pel.get(cl.id + '|' + m) || 0, custoDoMes(custos, m));
  const soma = (cl, ms) => ms.reduce((t, m) => {
    const l = linha(cl, m);
    t.bruto += l.bruto; t.repasse += l.repasse; t.liquido += l.liquido; t.pelucias += l.pelucias; t.custo += l.custo;
    if (l.pelucias) t.brutoComPel += l.bruto;
    return t;
  }, { bruto: 0, repasse: 0, liquido: 0, pelucias: 0, custo: 0, brutoComPel: 0 });
  const out = [];
  for (const cl of clientes) {
    const cur = soma(cl, atual), prev = soma(cl, anterior);
    const serie = hist.map((m) => ({ mes: m, liquido: linha(cl, m).liquido }));
    if (!cl.ativo && !cur.bruto && !cur.pelucias) continue;
    if (!cur.bruto && !cur.pelucias && !prev.bruto && serie.every((s) => !s.liquido)) continue;
    // Tendência pelo faturamento (bruto): o custo das pelúcias oscila conforme a data do abastecimento.
    const variacao = prev.bruto > 0 ? (cur.bruto - prev.bruto) / prev.bruto : null;
    const variacaoLiq = prev.liquido > 0 ? (cur.liquido - prev.liquido) / prev.liquido : null;
    const porPelucia = cur.pelucias ? Math.round(cur.brutoComPel / cur.pelucias) : null;
    out.push({ key: cl.id, cl, cur, prev, variacao, variacaoLiq, serie, porPelucia,
      margem: cur.bruto ? cur.liquido / cur.bruto : null });
  }
  out.sort((a, b) => b.cur.liquido - a.cur.liquido || a.cl.nome.localeCompare(b.cl.nome, 'pt-BR'));
  out.forEach((r, i) => { r.pos = i + 1; });
  return { linhas: out, atual, anterior, hist };
}

// Repasse e líquido médios por mês se o percentual fosse outro
export function simularPercentual(r, n, novoPct) {
  const brutoMes = r.cur.bruto / n, custoMes = r.cur.custo / n;
  const rep = repasse(Math.round(brutoMes), novoPct);
  const liq = Math.round(brutoMes) - rep - Math.round(custoMes);
  return { repasse: rep, liquido: liq, diferenca: liq - Math.round(r.cur.liquido / n) };
}
