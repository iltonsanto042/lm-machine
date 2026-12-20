// LM machine · app principal
import { SUPABASE_URL, SUPABASE_CHAVE, DOMINIO_FUNCIONARIOS } from './config.js';
import {
  brl, numBR, fmtPct, parseMoney, parsePct, repasse, shiftMes, mesAtual, mesPadrao,
  mesLabel, nomeMes, diaPagamento, hojeBrasilia, custoDoMes, linhaCliente, totais, csv,
  extratoTexto, linkWhatsApp, numeroWhatsApp, fmtTelefone,
  ranking, simularPercentual, FAIXA_MIN, FAIXA_MAX, conferirPelucias,
} from './calculo.js';

/* ================= utilidades de tela ================= */
const $ = (id) => document.getElementById(id);
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(kid));
  return e;
}
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
function setNotice(msg) { $('notice').textContent = msg || ''; $('notice').hidden = !msg; }
function erroAmigavel(e) {
  const m = String(e?.message || e || '');
  if (/fetch|network|Failed to/i.test(m)) return 'Sem conexão. Confira a internet e tente de novo.';
  if (/já foi pago/.test(m)) return m;
  return 'Algo deu errado: ' + m;
}
async function copiar(texto, msg) {
  try { await navigator.clipboard.writeText(texto); toast(msg || 'Copiado'); }
  catch { window.prompt('Copie o texto abaixo:', texto); }
}
function abrirFoto(src) { $('lbimg').src = src; $('lightbox').hidden = false; }
$('lbclose').addEventListener('click', () => { $('lightbox').hidden = true; $('lbimg').removeAttribute('src'); });
$('lightbox').addEventListener('click', (e) => { if (e.target === $('lightbox')) $('lbclose').click(); });
const fmtDataHora = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');
function baixar(nome, conteudo, tipo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = h('a', { href: url, download: nome });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Lista que atualiza só o que mudou (não perde o que está sendo digitado)
function sync(container, items, make) {
  const refs = container._refs || (container._refs = new Map());
  const seen = new Set();
  let prev = null;
  for (const item of items) {
    let r = refs.get(item.key);
    if (!r) { r = make(item.key); refs.set(item.key, r); }
    r.update(item);
    seen.add(item.key);
    const want = prev ? prev.nextSibling : container.firstChild;
    if (r.el !== want) container.insertBefore(r.el, want);
    prev = r.el;
  }
  for (const [k, r] of refs) if (!seen.has(k)) { r.el.remove(); refs.delete(k); }
}

/* ================= Supabase ================= */
const configurado = !SUPABASE_URL.includes('COLE-AQUI') && !SUPABASE_CHAVE.includes('COLE-AQUI');
const sb = configurado ? window.supabase.createClient(SUPABASE_URL, SUPABASE_CHAVE) : null;

const params = new URLSearchParams(location.search);
const state = {
  user: null, perfil: null,
  mes: /^\d{4}-\d{2}$/.test(params.get('mes') || '') ? params.get('mes') : mesPadrao(),
  tab: ['arrec', 'pagar', 'resumo', 'ranking', 'clientes', 'contatos', 'ajustes'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'arrec',
  clientes: [], arrec: new Map(), abast: [], custos: [], pendentesHoje: null,
  locais: [], meusEnvios: [], sel: null, fotos: [], urls: new Map(),
  rkN: 1, hist: null,
};
if (params.has('mes')) history.replaceState(null, '', location.pathname + location.hash);
const ehDono = () => state.perfil?.papel === 'dono';

/* ================= login ================= */
function mostrar(qual) {
  $('boot').hidden = true;
  $('login').hidden = qual !== 'login';
  $('app').hidden = qual !== 'app';
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  let u = $('loginUser').value.trim();
  if (!u.includes('@')) u = u.toLowerCase() + '@' + DOMINIO_FUNCIONARIOS;
  const btn = $('loginBtn');
  btn.disabled = true; btn.textContent = 'Entrando…';
  const { error } = await sb.auth.signInWithPassword({ email: u, password: $('loginPass').value });
  btn.disabled = false; btn.textContent = 'Entrar';
  if (error) {
    $('loginNotice').textContent = /invalid/i.test(error.message) ? 'Usuário ou senha incorretos.' : erroAmigavel(error);
    $('loginNotice').hidden = false;
    return;
  }
  $('loginPass').value = '';
  $('loginNotice').hidden = true;
});

async function sair() {
  await sb.auth.signOut();
  location.reload();
}
$('logout').addEventListener('click', sair);
$('logoutTop').addEventListener('click', sair);

async function iniciarSessao(session) {
  if (!session) { state.user = null; state.perfil = null; mostrar('login'); return; }
  if (state.user?.id === session.user.id && state.perfil) return;
  state.user = session.user;
  const { data, error } = await sb.from('perfis').select('papel, nome').eq('id', session.user.id).maybeSingle();
  if (error) { mostrar('login'); $('loginNotice').textContent = erroAmigavel(error); $('loginNotice').hidden = false; return; }
  if (!data) {
    await sb.auth.signOut();
    mostrar('login');
    $('loginNotice').textContent = 'Este acesso não está liberado. Fale com o dono.';
    $('loginNotice').hidden = false;
    return;
  }
  state.perfil = data;
  mostrar('app');
  if (ehDono()) { await carregarDono(); verificarAvisoDia1(); }
  else { state.tab = 'abastecer'; await carregarFuncionario(); }
  render();
}

/* ================= dados do dono ================= */
async function carregarDono() {
  try {
    const [c, a, ab, cu] = await Promise.all([
      sb.from('clientes').select('*').order('nome'),
      sb.from('arrecadacoes').select('*').eq('mes', state.mes),
      sb.from('abastecimentos').select('*').eq('mes', state.mes).order('criado_em', { ascending: false }),
      sb.from('custos_pelucia').select('*'),
    ]);
    for (const r of [c, a, ab, cu]) if (r.error) throw r.error;
    state.clientes = c.data;
    state.arrec = new Map(a.data.map((x) => [x.cliente_id, x]));
    state.abast = ab.data;
    state.custos = cu.data;
    setNotice('');
  } catch (e) {
    setNotice(erroAmigavel(e));
  }
}

function linhasDoMes() {
  const cu = custoDoMes(state.custos, state.mes);
  const pel = new Map();
  for (const a of state.abast) pel.set(a.cliente_id, (pel.get(a.cliente_id) || 0) + a.quantidade);
  const out = [];
  for (const cl of state.clientes) {
    const ar = state.arrec.get(cl.id);
    const l = linhaCliente(cl, ar, pel.get(cl.id) || 0, cu);
    if (cl.ativo || l.bruto > 0 || l.pago || l.pelucias > 0) out.push({ key: cl.id, cl, c: l });
  }
  return out.sort((a, b) => porNome(a.cl, b.cl));
}

/* ================= render ================= */
let raf = 0;
function render() {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; desenhar(); });
}
function desenhar() {
  const dono = ehDono();
  const tab = dono ? state.tab : 'abastecer';
  $('pageTitle').textContent = dono ? 'LM machine' : 'Abastecimento';
  $('pageSub').textContent = dono ? 'Olá! Feche o mês e pague os clientes no dia 1.' : 'Olá, ' + (state.perfil?.nome || '') + '! Registre as pelúcias colocadas.';
  $('ownerBlock').hidden = !dono;
  $('logoutTop').hidden = dono;
  for (const t of ['arrec', 'pagar', 'resumo', 'ranking', 'clientes', 'contatos', 'ajustes', 'abastecer']) $('panel-' + t).hidden = tab !== t;
  $('backBtn').hidden = !(dono && tab === 'abastecer');
  if (dono) desenharDono(tab);
  if (tab === 'abastecer') desenharAbastecer();
}

function desenharDono(tab) {
  const rows = linhasDoMes();
  const t = totais(rows.map((r) => r.c));
  const cu = custoDoMes(state.custos, state.mes);

  $('monthLabel').textContent = mesLabel(state.mes);
  const venceu = state.mes < shiftMes(mesAtual(), -1) || (state.mes === shiftMes(mesAtual(), -1) && hojeBrasilia().dia > 1);
  const atrasado = venceu && t.falta > 0;
  $('payLine').textContent = (atrasado ? 'Venceu em ' : 'Pagar em ') + diaPagamento(state.mes);
  $('payLine').className = atrasado ? 'overdue' : '';
  $('tFalta').textContent = brl(t.falta);
  $('tBruto').textContent = brl(t.bruto);
  $('tRepasse').textContent = brl(t.repasse);
  $('tPelLbl').textContent = 'Pelúcias · ' + t.pelucias + ' un';
  $('tPel').textContent = brl(t.custo);
  $('tLiq').textContent = brl(t.liquido);
  $('tLiqBox').classList.toggle('neg', t.liquido < 0);
  $('bar').style.width = (t.aPagar ? Math.round((t.pagos / t.aPagar) * 100) : 0) + '%';
  $('progressText').textContent = t.aPagar ? `${t.pagos} de ${t.aPagar} ${t.aPagar === 1 ? 'cliente pago' : 'clientes pagos'}` : 'Nenhum repasse lançado neste mês.';

  const selTab = tab === 'abastecer' ? 'resumo' : tab;
  document.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === selTab)));

  if (tab === 'arrec') {
    sync($('arrecList'), rows, cardArrecadacao);
    $('arrecEmpty').hidden = rows.length > 0;
  } else if (tab === 'pagar') {
    const lista = rows.filter((r) => r.c.repasse > 0 || r.c.pago)
      .sort((a, b) => (a.c.pago !== b.c.pago ? (a.c.pago ? 1 : -1) : porNome(a.cl, b.cl)));
    sync($('pagarList'), lista, cardPagar);
    $('pagarEmpty').hidden = lista.length > 0;
  } else if (tab === 'resumo') {
    $('plQtd').textContent = t.pelucias + (t.pelucias === 1 ? ' pelúcia' : ' pelúcias');
    $('plCusto').textContent = brl(t.custo);
    if (document.activeElement !== $('custoUnit')) $('custoUnit').value = numBR(cu);
    $('custoHint').textContent = `Ao mudar, o novo valor vale a partir de ${nomeMes(state.mes)} de ${state.mes.slice(0, 4)} e para os meses seguintes.`;
    const box = $('resumoList');
    box.replaceChildren(...rows.filter((r) => r.c.bruto || r.c.pelucias).map(({ cl, c }) => h('article', { class: 'card' },
      h('div', { class: 'card-head' }, h('h3', { text: cl.nome }), h('span', { class: 'pct', text: fmtPct(c.pct) + '%' })),
      h('div', { class: 'grid2' },
        h('div', null, h('span', { class: 'lbl', text: 'Bruto' }), h('span', { class: 'num', text: brl(c.bruto) })),
        h('div', null, h('span', { class: 'lbl', text: 'Repasse' }), h('span', { class: 'num', text: brl(c.repasse) })),
        h('div', null, h('span', { class: 'lbl', text: 'Pelúcias · ' + c.pelucias + ' un' }), h('span', { class: 'num', text: brl(c.custo) })),
        h('div', { class: 'liq' + (c.liquido < 0 ? ' neg' : '') }, h('span', { class: 'lbl', text: 'Líquido' }), h('span', { class: 'num', text: brl(c.liquido) }))),
      blocoConferencia(c.bruto, c.pelucias))));
    if (!box.children.length) box.append(h('div', { class: 'empty' }, h('p', { text: 'Sem valores neste mês ainda.' })));
    sync($('logListOwner'), state.abast.map((a) => ({ ...a, key: a.id })), cardEnvio(true));
    $('logEmptyOwner').hidden = state.abast.length > 0;
  } else if (tab === 'clientes') {
    const todos = [...state.clientes].sort((a, b) => (a.ativo !== b.ativo ? (a.ativo ? -1 : 1) : porNome(a, b)));
    sync($('clientesList'), todos.map((c) => ({ ...c, key: c.id })), cardCliente);
  } else if (tab === 'ranking') {
    desenharRanking();
  } else if (tab === 'contatos') {
    const q = $('contatoBusca').value.trim().toLocaleLowerCase('pt-BR');
    const lista = [...state.clientes]
      .filter((c) => !q || (c.nome + ' ' + (c.contato_nome || '')).toLocaleLowerCase('pt-BR').includes(q))
      .sort((a, b) => (a.ativo !== b.ativo ? (a.ativo ? -1 : 1) : porNome(a, b)));
    sync($('contatosList'), lista.map((c) => ({ ...c, key: c.id })), cardContato);
    $('contatosEmpty').hidden = state.clientes.length > 0;
  }
}

/* ---------- Conferência das pelúcias (máquina configurada para R$ 50) ---------- */
function blocoConferencia(bruto, pelucias) {
  const k = conferirPelucias(bruto, pelucias);
  if (k.status === 'vazio') return null;
  const un = (n) => n + (n === 1 ? ' pelúcia' : ' pelúcias');
  const msgs = {
    ok: ['ok', '✓ Configuração certa', `Saiu 1 pelúcia a cada ${brl(k.porPelucia)}. Bate com os R$ 50.`],
    demais: ['alerta', '⚠ Pelúcia demais', `Saiu 1 pelúcia a cada ${brl(k.porPelucia)}, abaixo dos R$ 50. Colocaram ${un(Math.abs(k.diferenca))} a mais que o esperado. Confira a configuração da máquina.`],
    poucas: ['aviso', '⚠ Pelúcia de menos', `Saiu 1 pelúcia a cada ${brl(k.porPelucia)}, acima dos R$ 50. Colocaram ${un(Math.abs(k.diferenca))} a menos que o esperado. A garra pode estar fraca, ou ainda falta registrar abastecimento.`],
    sem_pelucia: ['aviso', 'Sem abastecimento', 'Nenhum abastecimento registrado neste mês para este local.'],
    sem_valor: ['aviso', 'Falta o faturamento', 'Tem abastecimento, mas o faturamento ainda não foi lançado na aba Arrecadar.'],
  }[k.status];
  return h('div', { class: 'confere ' + msgs[0] },
    h('div', { class: 'confere-head' }, h('span', { class: 'lbl', text: 'Conferência da máquina' }), h('strong', { text: msgs[1] })),
    h('div', { class: 'grid3' },
      h('div', null, h('span', { class: 'lbl', text: 'Esperado' }), h('span', { class: 'num', text: bruto ? k.esperado + ' un' : '—' })),
      h('div', null, h('span', { class: 'lbl', text: 'Colocaram' }), h('span', { class: 'num', text: pelucias + ' un' })),
      h('div', null, h('span', { class: 'lbl', text: '1 a cada' }), h('span', { class: 'num', text: k.porPelucia ? brl(k.porPelucia) : '—' }))),
    h('p', { class: 'hint', text: msgs[2] }));
}

/* ---------- Arrecadação ---------- */
const CAMPOS = [['dinheiro_cent', 'din', 'Dinheiro'], ['pix_cent', 'pix', 'Pix'], ['cartao_cent', 'car', 'Cartão']];
function cardArrecadacao(cid) {
  let last = null;
  const nome = h('h3'), pct = h('span', { class: 'pct' }), chip = h('span', { class: 'chip' });
  const inputs = {};
  const campos = CAMPOS.map(([k, , rot]) => {
    const id = `ar-${cid}-${k}`;
    inputs[k] = h('input', { id, class: 'm', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00' });
    return h('div', { class: 'field' }, h('label', { for: id, text: rot }), inputs[k]);
  });
  const brutoEl = h('span', { class: 'num' }), repLbl = h('span', { class: 'lbl' }), repEl = h('span', { class: 'big2' });
  const el = h('article', { class: 'card' },
    h('div', { class: 'card-head' }, nome, pct, chip),
    h('div', { class: 'fields' }, campos),
    h('div', { class: 'sum' },
      h('div', null, h('span', { class: 'lbl', text: 'Total arrecadado' }), brutoEl),
      h('div', { class: 'right' }, repLbl, repEl)));
  const valores = () => Object.fromEntries(CAMPOS.map(([k]) => [k, parseMoney(inputs[k].value)]));
  function previa() {
    if (!last) return;
    const v = valores();
    const b = v.dinheiro_cent + v.pix_cent + v.cartao_cent;
    brutoEl.textContent = brl(b);
    repEl.textContent = brl(repasse(b, last.cl.percentual));
  }
  for (const [k] of CAMPOS) {
    const inp = inputs[k];
    inp.addEventListener('input', previa);
    inp.addEventListener('focus', () => inp.select());
    inp.addEventListener('change', async () => {
      inp.value = numBR(parseMoney(inp.value));
      const row = { cliente_id: cid, mes: state.mes, ...valores(), origem: 'manual' };
      const { data, error } = await sb.from('arrecadacoes').upsert(row, { onConflict: 'cliente_id,mes' }).select().single();
      if (error) { toast(erroAmigavel(error)); return; }
      state.arrec.set(cid, data);
      toast('Salvo');
      render();
    });
  }
  return {
    el,
    update(it) {
      last = it;
      nome.textContent = it.cl.nome;
      pct.textContent = fmtPct(it.c.pct) + '%';
      for (const [k, short] of CAMPOS) {
        if (document.activeElement !== inputs[k]) inputs[k].value = numBR(it.c[short]);
        inputs[k].disabled = it.c.pago;
      }
      brutoEl.textContent = brl(it.c.bruto);
      repLbl.textContent = `Repasse (${fmtPct(it.c.pct)}%)`;
      repEl.textContent = brl(it.c.repasse);
      if (it.c.pago) { chip.className = 'chip done'; chip.textContent = 'Pago'; }
      else if (it.c.bruto > 0) { chip.className = 'chip pending'; chip.textContent = 'A pagar'; }
      else { chip.className = 'chip idle'; chip.textContent = 'Sem lançamento'; }
    },
  };
}

/* ---------- Pagar ---------- */
function cardPagar(cid) {
  let last = null, ocupado = false;
  const nome = h('h3'), chip = h('span', { class: 'chip' });
  const valor = h('div', { class: 'amount' }), base = h('p', { class: 'basis' });
  const pix = h('span', { class: 'pixkey' });
  const copyPix = h('button', { class: 'btn sm primary', type: 'button', text: 'Copiar Pix' });
  const copyVal = h('button', { class: 'btn', type: 'button', text: 'Copiar valor' });
  const pagoBtn = h('button', { class: 'btn', type: 'button' });
  const waBtn = h('a', { class: 'btn wa', target: '_blank', rel: 'noopener', text: 'Enviar extrato no WhatsApp' });
  const waPara = h('p', { class: 'hint' });
  const el = h('article', { class: 'card' },
    h('div', { class: 'card-head' }, nome, chip), valor, base,
    h('div', { class: 'pixrow' }, pix, copyPix),
    h('div', { class: 'actions' }, pagoBtn, copyVal),
    h('div', { class: 'actions' }, waBtn), waPara);
  copyPix.addEventListener('click', () => last?.cl.chave_pix && copiar(last.cl.chave_pix, 'Chave Pix copiada'));
  copyVal.addEventListener('click', () => last && copiar(numBR(last.c.repasse), 'Valor copiado'));
  pagoBtn.addEventListener('click', async () => {
    if (!last || ocupado) return;
    if (last.c.pago && !confirm(`Desfazer o pagamento de ${last.cl.nome}?`)) return;
    ocupado = true; pagoBtn.disabled = true;
    const fn = last.c.pago ? 'desfazer_pagamento' : 'marcar_pago';
    const { error } = await sb.rpc(fn, { p_cliente: cid, p_mes: state.mes });
    if (error) toast(erroAmigavel(error));
    else {
      const { data } = await sb.from('arrecadacoes').select('*').eq('cliente_id', cid).eq('mes', state.mes).maybeSingle();
      if (data) state.arrec.set(cid, data);
      toast(fn === 'marcar_pago' ? 'Marcado como pago' : 'Pagamento desfeito');
    }
    ocupado = false; pagoBtn.disabled = false;
    render();
  });
  return {
    el,
    update(it) {
      last = it;
      nome.textContent = it.cl.nome;
      valor.textContent = brl(it.c.repasse);
      base.textContent = `${fmtPct(it.c.pct)}% de ${brl(it.c.bruto)}`;
      const temPix = !!it.cl.chave_pix;
      pix.textContent = temPix ? it.cl.chave_pix : 'Sem chave Pix. Cadastre na aba Clientes.';
      pix.className = temPix ? 'pixkey' : 'pixkey none';
      copyPix.hidden = !temPix;
      waBtn.href = linkWhatsApp(it.cl.whatsapp, extratoTexto(it.cl, it.c, state.mes));
      waPara.textContent = numeroWhatsApp(it.cl.whatsapp)
        ? 'Vai para: ' + fmtTelefone(it.cl.whatsapp) + (it.cl.contato_nome ? ' (' + it.cl.contato_nome + ')' : '') + '. Depois mande o comprovante na mesma conversa.'
        : 'Sem WhatsApp cadastrado: você escolhe o contato. Cadastre na aba Contatos.';
      if (it.c.pago) {
        chip.className = 'chip done';
        chip.textContent = 'Pago' + (it.c.pagoEm ? ' em ' + new Date(it.c.pagoEm).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '');
        pagoBtn.className = 'btn'; pagoBtn.textContent = 'Desfazer pagamento';
      } else {
        chip.className = 'chip pending'; chip.textContent = 'A pagar';
        pagoBtn.className = 'btn primary'; pagoBtn.textContent = 'Marcar como pago';
      }
    },
  };
}

/* ---------- Envios (abastecimentos) com fotos ---------- */
async function urlsAssinadas(paths) {
  const faltam = paths.filter((p) => !state.urls.has(p));
  if (faltam.length) {
    const { data } = await sb.storage.from('fotos').createSignedUrls(faltam, 60 * 60 * 6);
    for (const d of data || []) if (d.signedUrl) state.urls.set(d.path, d.signedUrl);
  }
  return paths.map((p) => state.urls.get(p)).filter(Boolean);
}
function cardEnvio(dono) {
  return (id) => {
    let last = null;
    const nome = h('h3'), qtd = h('span', { class: 'chip done' });
    const meta = h('p', { class: 'logmeta' }), obs = h('p', { class: 'basis' }), thumbs = h('div', { class: 'thumbs' });
    const del = dono ? h('button', { class: 'btn sm danger', type: 'button', text: 'Excluir' }) : null;
    const el = h('article', { class: 'card' }, h('div', { class: 'card-head' }, nome, qtd), meta, obs, thumbs, del && h('div', { class: 'actions' }, del));
    del?.addEventListener('click', async () => {
      if (!last || !confirm(`Excluir este abastecimento de ${last.quantidade} pelúcias em ${last.cliente_nome}?`)) return;
      const { error } = await sb.from('abastecimentos').delete().eq('id', id);
      if (error) { toast(erroAmigavel(error)); return; }
      if (last.fotos.length) await sb.storage.from('fotos').remove(last.fotos);
      state.abast = state.abast.filter((a) => a.id !== id);
      toast('Abastecimento excluído');
      render();
    });
    return {
      el,
      update(a) {
        last = a;
        nome.textContent = a.cliente_nome || 'Local';
        qtd.textContent = a.quantidade + (a.quantidade === 1 ? ' pelúcia' : ' pelúcias');
        meta.textContent = fmtDataHora(a.criado_em) + (dono && a.funcionario_nome ? ' · ' + a.funcionario_nome : '');
        obs.textContent = a.observacao; obs.hidden = !a.observacao;
        const sig = a.fotos.join(',');
        if (thumbs._sig !== sig) {
          thumbs._sig = sig;
          thumbs.replaceChildren();
          urlsAssinadas(a.fotos).then((urls) => thumbs.replaceChildren(...urls.map((u) =>
            h('button', { class: 'thumb', type: 'button', 'aria-label': 'Ver foto', onclick: () => abrirFoto(u) },
              h('img', { src: u, alt: 'Foto da máquina', loading: 'lazy' })))));
        }
      },
    };
  };
}

/* ---------- Ranking ---------- */
async function linhasPaginadas(montar) {
  const out = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await montar().range(de, de + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}
async function carregarHistorico() {
  const de = shiftMes(state.mes, -5), ate = state.mes;
  try {
    const [arrecs, abasts] = await Promise.all([
      linhasPaginadas(() => sb.from('arrecadacoes').select('*').gte('mes', de).lte('mes', ate).order('mes')),
      linhasPaginadas(() => sb.from('abastecimentos').select('cliente_id, mes, quantidade').gte('mes', de).lte('mes', ate).order('mes')),
    ]);
    state.hist = { de, ate, arrecs, abasts };
  } catch (e) { toast(erroAmigavel(e)); }
  render();
}
document.querySelectorAll('.segbtn').forEach((b) => b.addEventListener('click', () => { state.rkN = Number(b.dataset.periodo); render(); }));

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const mesCurto = (m) => MESES_CURTOS[Number(m.slice(5, 7)) - 1];
const nomePeriodo = (ms) => (ms.length === 1 ? mesLabel(ms[0]) : `${mesCurto(ms[0])}–${mesCurto(ms.at(-1))}/${ms.at(-1).slice(0, 4)}`);
const pctTxt = (v) => (v > 0 ? '+' : '') + Math.round(v * 100) + '%';

function chipTendencia(r) {
  if (r.variacao == null) return h('span', { class: 'chip idle', text: 'sem comparação' });
  if (Math.abs(r.variacao) < 0.03) return h('span', { class: 'chip idle', text: '→ estável', title: 'Faturamento estável' });
  return r.variacao > 0
    ? h('span', { class: 'chip up', text: '↑ ' + pctTxt(r.variacao), title: 'Faturamento subiu' })
    : h('span', { class: 'chip down', text: '↓ ' + pctTxt(r.variacao), title: 'Faturamento caiu' });
}

function sparkline(r) {
  const max = Math.max(1, ...r.serie.map((s) => Math.abs(s.liquido)));
  const barras = r.serie.map((s, i) => {
    const alt = Math.max(2, Math.round((Math.abs(s.liquido) / max) * 60));
    const cur = i === r.serie.length - 1;
    return h('i', {
      class: (cur ? 'cur' : '') + (s.liquido < 0 ? ' neg' : ''), style: `height:${alt}px`,
      title: `${mesLabel(s.mes)}: ${brl(s.liquido)}`, 'aria-label': `${mesLabel(s.mes)}: ${brl(s.liquido)}`, role: 'img',
    });
  });
  return h('div', null,
    h('span', { class: 'lbl', text: 'Seu líquido nos últimos 6 meses' }),
    h('div', { class: 'spark' }, barras),
    h('div', { class: 'sparklbl' }, r.serie.map((s, i) => h('span', { class: i === r.serie.length - 1 ? 'cur' : '', text: mesCurto(s.mes) }))));
}

function cardRanking(r, n) {
  const medalha = ['🥇', '🥈', '🥉'][r.pos - 1];
  const dicas = [];
  if (r.variacao != null && r.variacao <= -0.15) {
    dicas.push(h('p', { class: 'dica alerta', text: `O faturamento caiu ${Math.round(-r.variacao * 100)}% em relação ao período anterior. Vale visitar o local, conferir a máquina ou rever o percentual.` }));
  }
  if (r.porPelucia != null && r.porPelucia < FAIXA_MIN) {
    dicas.push(h('p', { class: 'dica alerta', text: `Está saindo 1 pelúcia a cada ${brl(r.porPelucia)}, abaixo dos R$ 50. Pelúcia demais para o dinheiro: confira a configuração da máquina.` }));
  } else if (r.porPelucia != null && r.porPelucia > FAIXA_MAX) {
    dicas.push(h('p', { class: 'dica', text: `Está saindo 1 pelúcia a cada ${brl(r.porPelucia)}, acima dos R$ 50. Pelúcia de menos: garra fraca pode desanimar quem joga.` }));
  }
  const simIn = h('input', { type: 'text', class: 'm', inputmode: 'decimal', value: fmtPct(r.cl.percentual), 'aria-label': 'Simular percentual' });
  const simOut = h('p', { class: 'hint' });
  const simular = () => {
    const p = parsePct(simIn.value);
    if (p == null || !r.cur.bruto) { simOut.textContent = r.cur.bruto ? 'Digite um percentual entre 0 e 100.' : 'Sem arrecadação no período para simular.'; return; }
    const s = simularPercentual(r, n, p);
    const dif = s.diferenca === 0 ? 'igual ao atual' : (s.diferenca > 0 ? 'você ganha ' : 'você perde ') + brl(Math.abs(s.diferenca)) + ' por mês';
    simOut.textContent = `Com ${fmtPct(p)}%: repasse de ${brl(s.repasse)} e seu líquido de ${brl(s.liquido)} por mês (${dif}).`;
  };
  simIn.addEventListener('input', simular);
  simular();
  return h('article', { class: 'card' },
    h('div', { class: 'card-head' },
      h('span', { class: medalha ? 'medal' : 'pos', text: medalha || r.pos + 'º' }),
      h('h3', { text: r.cl.nome }), chipTendencia(r)),
    h('div', { class: 'grid2' },
      h('div', { class: 'liq' + (r.cur.liquido < 0 ? ' neg' : '') }, h('span', { class: 'lbl', text: 'Seu líquido' }), h('span', { class: 'num', text: brl(r.cur.liquido) })),
      h('div', null, h('span', { class: 'lbl', text: 'Líquido anterior' }), h('span', { class: 'num', text: brl(r.prev.liquido) })),
      h('div', null, h('span', { class: 'lbl', text: 'Faturamento (bruto)' }), h('span', { class: 'num', text: brl(r.cur.bruto) })),
      h('div', null, h('span', { class: 'lbl', text: 'Faturamento anterior' }), h('span', { class: 'num', text: brl(r.prev.bruto) })),
      h('div', null, h('span', { class: 'lbl', text: `Repasse (${fmtPct(r.cl.percentual)}%)` }), h('span', { class: 'num', text: brl(r.cur.repasse) })),
      h('div', null, h('span', { class: 'lbl', text: 'Margem' }), h('span', { class: 'num', text: r.margem == null ? '–' : Math.round(r.margem * 100) + '% do bruto' })),
      h('div', null, h('span', { class: 'lbl', text: 'Pelúcias' }), h('span', { class: 'num', text: r.cur.pelucias + ' un' + (r.porPelucia ? ' · 1 a cada ' + brl(r.porPelucia) : '') }))),
    sparkline(r),
    dicas,
    h('div', null,
      h('span', { class: 'lbl', text: 'Simular novo percentual' }),
      h('div', { class: 'sim' }, simIn, simOut)));
}

function desenharRanking() {
  document.querySelectorAll('.segbtn').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.periodo) === state.rkN)));
  const H = state.hist;
  if (!H || H.ate !== state.mes) { $('rkHint').textContent = 'Carregando…'; $('rkList').replaceChildren(); $('rkTotal').hidden = true; return; }
  const n = state.rkN;
  const rk = ranking({ clientes: state.clientes, arrecs: H.arrecs, abasts: H.abasts, custos: state.custos, mes: state.mes, n });
  $('rkHint').textContent = `${nomePeriodo(rk.atual)} comparado com ${nomePeriodo(rk.anterior)}. Ordem: seu líquido (depois do repasse e das pelúcias). Setas: faturamento subindo ou caindo.`;
  const tc = rk.linhas.reduce((t, r) => t + r.cur.liquido, 0), tp = rk.linhas.reduce((t, r) => t + r.prev.liquido, 0);
  const bc = rk.linhas.reduce((t, r) => t + r.cur.bruto, 0), bp = rk.linhas.reduce((t, r) => t + r.prev.bruto, 0);
  const v = bp > 0 ? (bc - bp) / bp : null;
  $('rkTotal').hidden = false;
  $('rkTotal').replaceChildren(
    h('div', { class: 'sum flat' },
      h('div', null, h('span', { class: 'lbl', text: 'Seu líquido no período' }), h('span', { class: 'big2', text: brl(tc) })),
      h('div', { class: 'right' }, h('span', { class: 'lbl', text: 'Líquido anterior' }), h('span', { class: 'num', text: brl(tp) }),
        v == null ? null : chipTendencia({ variacao: v }))));
  $('rkEmpty').hidden = rk.linhas.length > 0;
  $('rkList').replaceChildren(...rk.linhas.map((r) => cardRanking(r, n)));
}

/* ---------- Contatos ---------- */
const CAMPOS_CONTATO = [
  ['contato_nome', 'Responsável', 'text', 'Ex.: Maria (gerente)'],
  ['whatsapp', 'WhatsApp', 'tel', '(11) 98765-4321'],
  ['email', 'E-mail', 'email', 'contato@local.com.br'],
  ['endereco', 'Endereço', 'text', 'Rua, número, bairro, cidade'],
];
function cardContato(cid) {
  let last = null;
  const nome = h('h3'), status = h('span', { class: 'chip idle' });
  const inputs = {};
  const campos = CAMPOS_CONTATO.map(([k, rot, tipo, ph]) => {
    const id = `ct-${cid}-${k}`;
    inputs[k] = h('input', { id, type: tipo === 'tel' ? 'tel' : 'text', inputmode: tipo === 'tel' ? 'tel' : tipo === 'email' ? 'email' : null, autocomplete: 'off', placeholder: ph });
    return h('div', null, h('label', { for: id, text: rot }), inputs[k]);
  });
  const obsId = `ct-${cid}-obs`;
  inputs.obs_contato = h('textarea', { id: obsId, placeholder: 'Ex.: falar com a Maria de manhã; fecha às segundas' });
  const aWa = h('a', { class: 'btn sm wa', target: '_blank', rel: 'noopener', text: 'WhatsApp' });
  const aTel = h('a', { class: 'btn sm', text: 'Ligar' });
  const aMail = h('a', { class: 'btn sm', text: 'E-mail' });
  const aMapa = h('a', { class: 'btn sm', target: '_blank', rel: 'noopener', text: 'Ver no mapa' });
  const el = h('article', { class: 'card form' },
    h('div', { class: 'card-head' }, nome, status),
    campos,
    h('div', null, h('label', { for: obsId, text: 'Observações' }), inputs.obs_contato),
    h('div', { class: 'actions' }, aWa, aTel, aMail, aMapa));
  async function salvar(campo, valor) {
    const { data, error } = await sb.from('clientes').update({ [campo]: valor }).eq('id', cid).select().single();
    if (error) { toast(erroAmigavel(error)); render(); return; }
    state.clientes = state.clientes.map((c) => (c.id === cid ? data : c));
    toast('Contato salvo');
    render();
  }
  for (const k of Object.keys(inputs)) {
    inputs[k].addEventListener('change', () => {
      let v = inputs[k].value.trim();
      if (k === 'whatsapp' && v) {
        if (!numeroWhatsApp(v)) { toast('Número inválido. Use DDD + número, ex.: (11) 98765-4321', 4000); inputs[k].value = last.whatsapp || ''; return; }
        v = fmtTelefone(v);
        inputs[k].value = v;
      }
      salvar(k, v);
    });
  }
  return {
    el,
    update(c) {
      last = c;
      el.classList.toggle('archived', !c.ativo);
      nome.textContent = c.nome;
      status.hidden = c.ativo;
      status.textContent = 'Inativo';
      for (const k of Object.keys(inputs)) if (document.activeElement !== inputs[k]) inputs[k].value = c[k] || '';
      const wa = numeroWhatsApp(c.whatsapp);
      aWa.hidden = !wa;
      aWa.href = wa ? 'https://wa.me/' + wa : '#';
      aTel.hidden = !wa;
      aTel.href = wa ? 'tel:+' + wa : '#';
      aMail.hidden = !c.email;
      aMail.href = c.email ? 'mailto:' + c.email : '#';
      aMapa.hidden = !c.endereco;
      aMapa.href = c.endereco ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(c.endereco) : '#';
    },
  };
}
$('contatoBusca').addEventListener('input', () => render());

/* ---------- Clientes ---------- */
function cardCliente(cid) {
  let last = null;
  const nome = h('input', { id: `cl-${cid}-n`, type: 'text', autocomplete: 'off' });
  const pct = h('input', { id: `cl-${cid}-p`, class: 'm', type: 'text', inputmode: 'decimal', autocomplete: 'off' });
  const pix = h('input', { id: `cl-${cid}-x`, type: 'text', autocomplete: 'off', placeholder: 'CNPJ, e-mail, telefone ou aleatória' });
  const ativo = h('button', { class: 'btn sm', type: 'button' });
  const el = h('article', { class: 'card form' },
    h('div', null, h('label', { for: `cl-${cid}-n`, text: 'Nome do local' }), nome),
    h('div', { class: 'row2' },
      h('div', null, h('label', { for: `cl-${cid}-p`, text: 'Repasse (%)' }), pct),
      h('div', null, h('label', { for: `cl-${cid}-x`, text: 'Chave Pix' }), pix)),
    h('div', { class: 'actions' }, ativo));
  async function salvar(patch, msg) {
    const { data, error } = await sb.from('clientes').update(patch).eq('id', cid).select().single();
    if (error) { toast(erroAmigavel(error)); render(); return; }
    state.clientes = state.clientes.map((c) => (c.id === cid ? data : c));
    toast(msg || 'Salvo');
    render();
  }
  nome.addEventListener('change', () => {
    const v = nome.value.trim();
    if (!v) { nome.value = last.nome; return; }
    salvar({ nome: v });
  });
  pct.addEventListener('change', () => {
    const v = parsePct(pct.value);
    if (v == null) { pct.value = fmtPct(last.percentual); toast('Digite um percentual entre 0 e 100'); return; }
    salvar({ percentual: v }, 'Percentual salvo. Vale para os meses ainda não pagos.');
  });
  pix.addEventListener('change', () => salvar({ chave_pix: pix.value.trim() }));
  ativo.addEventListener('click', () => salvar({ ativo: !last.ativo }, last.ativo ? 'Cliente inativado' : 'Cliente ativado'));
  return {
    el,
    update(c) {
      last = c;
      el.classList.toggle('archived', !c.ativo);
      if (document.activeElement !== nome) nome.value = c.nome;
      if (document.activeElement !== pct) pct.value = fmtPct(c.percentual);
      if (document.activeElement !== pix) pix.value = c.chave_pix;
      ativo.textContent = c.ativo ? 'Ativo · tocar para inativar' : 'Inativo · tocar para ativar';
    },
  };
}
$('newForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nome = $('new-nome').value.trim();
  const pct = parsePct($('new-pct').value);
  if (!nome) { toast('Digite o nome do local'); return; }
  if (pct == null) { toast('Digite um percentual válido, como 20'); return; }
  const { data, error } = await sb.from('clientes').insert({ nome, percentual: pct, chave_pix: $('new-pix').value.trim() }).select().single();
  if (error) { toast(erroAmigavel(error)); return; }
  state.clientes.push(data);
  $('new-nome').value = ''; $('new-pix').value = '';
  toast('Cliente adicionado');
  render();
});

/* ---------- Custo da pelúcia ---------- */
$('custoUnit').addEventListener('change', async function () {
  const v = parseMoney(this.value);
  if (v <= 0) { this.value = numBR(custoDoMes(state.custos, state.mes)); toast('Digite um valor maior que zero'); return; }
  const { data, error } = await sb.from('custos_pelucia').upsert({ vigente_desde: state.mes, custo_cent: v }).select().single();
  if (error) { toast(erroAmigavel(error)); return; }
  state.custos = state.custos.filter((c) => c.vigente_desde !== state.mes).concat(data);
  toast('Custo salvo a partir de ' + nomeMes(state.mes));
  render();
});

/* ---------- navegação ---------- */
async function mudarMes(d) {
  state.mes = shiftMes(state.mes, d);
  render();
  await carregarDono();
  if (state.tab === 'ranking') await carregarHistorico();
  render();
}
$('prev').addEventListener('click', () => mudarMes(-1));
$('next').addEventListener('click', () => mudarMes(1));
function irPara(tab) {
  state.tab = tab;
  if (tab !== 'abastecer') history.replaceState(null, '', '#' + tab);
  if (tab === 'ajustes') { carregarFuncionarios(); atualizarStatusPush(); }
  if (tab === 'ranking') carregarHistorico();
  if (tab === 'abastecer') carregarFuncionario();
  render();
  window.scrollTo({ top: 0 });
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => irPara(b.dataset.tab)));
document.addEventListener('click', (e) => {
  const g = e.target.closest?.('[data-goto]');
  if (g) irPara(g.dataset.goto);
});
$('backBtn').addEventListener('click', async () => { await carregarDono(); irPara('resumo'); });

/* ---------- aviso do dia 1 dentro do app ---------- */
async function verificarAvisoDia1() {
  const box = $('aviso');
  const hoje = hojeBrasilia();
  box.hidden = true;
  if (hoje.dia > 5) return;
  const mes = mesPadrao();
  const [{ data: cl }, { data: ar }] = await Promise.all([
    sb.from('clientes').select('id, nome, percentual, chave_pix'),
    sb.from('arrecadacoes').select('*').eq('mes', mes).eq('pago', false),
  ]);
  const porId = new Map((cl || []).map((c) => [c.id, c]));
  const lista = (ar || []).map((a) => {
    const c = porId.get(a.cliente_id);
    return c && { nome: c.nome, pix: c.chave_pix, valor: repasse(a.dinheiro_cent + a.pix_cent + a.cartao_cent, c.percentual) };
  }).filter((x) => x && x.valor > 0).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  if (!lista.length) return;
  const total = lista.reduce((s, x) => s + x.valor, 0);
  box.replaceChildren(
    h('h2', { text: `Dia de pagar os repasses de ${nomeMes(mes)}` }),
    h('ul', null, lista.map((x) => h('li', { text: `${x.nome}: ${brl(x.valor)} · Pix ${x.pix || '(sem chave)'}` }))),
    h('p', { class: 'hint strong', text: 'Total: ' + brl(total) }),
    h('div', { class: 'actions' }, h('button', {
      class: 'btn primary', type: 'button', text: 'Abrir lista para pagar',
      onclick: async () => { if (state.mes !== mes) { state.mes = mes; await carregarDono(); } irPara('pagar'); },
    })));
  box.hidden = false;
}

/* ================= funcionários (aba Ajustes) ================= */
async function chamar(fn, body) {
  const { data, error } = await sb.functions.invoke(fn, { body });
  if (error) {
    let msg = error.message;
    const resp = error.context;
    if (resp && typeof resp.text === 'function') {
      const texto = await resp.text().catch(() => '');
      let detalhe = texto;
      try { const j = JSON.parse(texto); detalhe = j.erro || j.message || j.msg || texto; } catch { /* não é JSON */ }
      if (resp.status === 404) detalhe = `A função "${fn}" não foi encontrada no Supabase. Confira o nome dela.`;
      msg = `${detalhe || msg} (código ${resp.status})`;
    }
    throw new Error(msg);
  }
  return data;
}
async function carregarFuncionarios() {
  const box = $('funcList');
  try {
    const { funcionarios } = await chamar('FUNCIONARIO', { acao: 'listar' });
    box.replaceChildren(...funcionarios.map((f) => h('div', { class: 'rowline' },
      h('div', null, h('strong', { text: f.nome }), h('div', { class: 'logmeta', text: 'Usuário: ' + f.usuario })),
      h('div', { class: 'actions' },
        h('button', { class: 'btn sm', type: 'button', text: 'Nova senha', onclick: () => novaSenha(f) }),
        h('button', { class: 'btn sm danger', type: 'button', text: 'Remover', onclick: () => removerFunc(f) })))));
    if (!funcionarios.length) box.replaceChildren(h('p', { class: 'hint', text: 'Nenhum funcionário ainda.' }));
  } catch (e) {
    box.replaceChildren(h('p', { class: 'hint', text: 'Não consegui carregar: ' + e.message }));
  }
}
async function novaSenha(f) {
  const senha = prompt(`Nova senha para ${f.nome} (mínimo 6 caracteres):`);
  if (!senha) return;
  try { await chamar('FUNCIONARIO', { acao: 'nova_senha', id: f.id, senha }); toast('Senha trocada'); }
  catch (e) { toast(e.message); }
}
async function removerFunc(f) {
  if (!confirm(`Remover o acesso de ${f.nome}? Ele não vai mais conseguir entrar. Os envios dele continuam guardados.`)) return;
  try { await chamar('FUNCIONARIO', { acao: 'remover', id: f.id }); toast('Acesso removido'); carregarFuncionarios(); }
  catch (e) { toast(e.message); }
}
$('funcForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = { acao: 'criar', nome: $('f-nome').value.trim(), usuario: $('f-user').value.trim().toLowerCase(), senha: $('f-pass').value };
  try {
    await chamar('FUNCIONARIO', body);
    toast(`Acesso criado. Usuário: ${body.usuario}`, 4000);
    $('f-nome').value = ''; $('f-user').value = ''; $('f-pass').value = '';
    carregarFuncionarios();
  } catch (err) { toast(err.message, 4000); }
});

/* ================= notificações (lembrete do dia 1) ================= */
const suportaPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const ehIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const instalado = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function b64ParaBytes(b64) {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
async function atualizarStatusPush() {
  const st = $('pushStatus');
  if (!suportaPush()) {
    st.textContent = ehIOS() && !instalado()
      ? 'No iPhone: toque em Compartilhar > "Adicionar à Tela de Início", abra o app por lá e volte aqui.'
      : 'Este navegador não aceita notificações. Use o Chrome (Android) ou o app instalado (iPhone).';
    $('pushOn').hidden = true;
    return;
  }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (Notification.permission === 'denied') {
    st.textContent = 'As notificações estão bloqueadas. Libere nas configurações do celular para este app.';
  } else if (sub && Notification.permission === 'granted') {
    st.textContent = '✅ Lembrete ativado neste celular.';
  } else {
    st.textContent = 'Lembrete ainda não ativado neste celular.';
  }
  $('pushOn').hidden = !!(sub && Notification.permission === 'granted');
}
$('pushOn').addEventListener('click', async () => {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast('Você precisa permitir as notificações'); atualizarStatusPush(); return; }
    const { chave } = await chamar('LEMBRETE', { acao: 'chave_publica' });
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ParaBytes(chave) });
    const j = sub.toJSON();
    const aparelho = (navigator.userAgentData?.platform || (ehIOS() ? 'iPhone' : navigator.platform || '')).slice(0, 60);
    const { error } = await sb.from('push_inscricoes').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, aparelho });
    if (error) throw error;
    toast('Lembrete ativado!');
  } catch (e) { toast('Não consegui ativar: ' + e.message, 4000); }
  atualizarStatusPush();
});
$('pushTest').addEventListener('click', async () => {
  try {
    const r = await chamar('LEMBRETE', { acao: 'testar', mes: mesPadrao() });
    toast(r.semAparelho ? 'Nenhum celular ativado ainda. Toque em "Ativar neste celular".' : `Teste enviado para ${r.enviados} aparelho(s).`, 4000);
  } catch (e) { toast(e.message); }
});

/* ================= backup ================= */
async function tudo(tabela, ordem) {
  const out = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from(tabela).select('*').order(ordem).range(de, de + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}
$('bkJson').addEventListener('click', async () => {
  try {
    toast('Preparando backup…');
    const dados = {
      gerado_em: new Date().toISOString(),
      clientes: await tudo('clientes', 'nome'),
      arrecadacoes: await tudo('arrecadacoes', 'mes'),
      abastecimentos: await tudo('abastecimentos', 'criado_em'),
      custos_pelucia: await tudo('custos_pelucia', 'vigente_desde'),
    };
    baixar(`lm-machine-backup-${mesAtual()}.json`, JSON.stringify(dados, null, 2), 'application/json');
  } catch (e) { toast(erroAmigavel(e)); }
});
$('bkCsv').addEventListener('click', async () => {
  try {
    toast('Preparando planilha…');
    const [clientes, arrec, abast, custos] = await Promise.all([
      tudo('clientes', 'nome'), tudo('arrecadacoes', 'mes'), tudo('abastecimentos', 'criado_em'), tudo('custos_pelucia', 'vigente_desde')]);
    const porId = new Map(clientes.map((c) => [c.id, c]));
    const chaves = new Set([...arrec.map((a) => a.mes + '|' + a.cliente_id), ...abast.map((a) => a.mes + '|' + a.cliente_id)]);
    const pel = new Map();
    for (const a of abast) pel.set(a.mes + '|' + a.cliente_id, (pel.get(a.mes + '|' + a.cliente_id) || 0) + a.quantidade);
    const arMap = new Map(arrec.map((a) => [a.mes + '|' + a.cliente_id, a]));
    const reais = (c) => (c / 100).toFixed(2).replace('.', ',');
    const linhas = [['Mês', 'Cliente', 'Dinheiro', 'Pix', 'Cartão', 'Bruto', '% repasse', 'Repasse', 'Pago', 'Pago em', 'Pelúcias', 'Custo pelúcias', 'Líquido']];
    for (const k of [...chaves].sort()) {
      const [mes, cid] = k.split('|');
      const cl = porId.get(cid) || { nome: '?', percentual: 0 };
      const l = linhaCliente(cl, arMap.get(k), pel.get(k) || 0, custoDoMes(custos, mes));
      linhas.push([mes, cl.nome, reais(l.din), reais(l.pix), reais(l.car), reais(l.bruto), fmtPct(l.pct), reais(l.repasse),
        l.pago ? 'sim' : 'não', l.pagoEm ? new Date(l.pagoEm).toLocaleDateString('pt-BR') : '', l.pelucias, reais(l.custo), reais(l.liquido)]);
    }
    baixar(`lm-machine-planilha-${mesAtual()}.csv`, csv(linhas), 'text/csv;charset=utf-8');
  } catch (e) { toast(erroAmigavel(e)); }
});

/* ================= tela do funcionário: abastecimento ================= */
async function carregarFuncionario() {
  const [l, m] = await Promise.all([
    sb.rpc('locais_ativos'),
    sb.from('abastecimentos').select('id, cliente_nome, quantidade, observacao, fotos, criado_em, funcionario_nome')
      .order('criado_em', { ascending: false }).limit(10),
  ]);
  if (l.error || m.error) { setNotice(erroAmigavel(l.error || m.error)); return; }
  setNotice('');
  state.locais = l.data;
  state.meusEnvios = m.data;
  render();
}
function desenharAbastecer() {
  const box = $('lojaChoices');
  const sig = state.locais.map((l) => l.id + l.nome).join('|');
  if (state.sel && !state.locais.some((l) => l.id === state.sel)) state.sel = null;
  if (box._sig !== sig) {
    box._sig = sig;
    box.replaceChildren(...state.locais.map((l) => {
      const inp = h('input', { type: 'radio', name: 'loja', value: l.id, checked: state.sel === l.id });
      inp.addEventListener('change', () => { state.sel = l.id; });
      return h('label', { class: 'choice' }, inp, h('span', { text: l.nome }));
    }));
  }
  $('lojaEmpty').hidden = state.locais.length > 0;
  sync($('logList'), state.meusEnvios.map((a) => ({ ...a, key: a.id })), cardEnvio(false));
  $('logEmpty').hidden = state.meusEnvios.length > 0;
}
function desenharFotos() {
  $('thumbs').replaceChildren(...state.fotos.map((f) => h('div', { class: 'thumb' },
    h('img', { src: f.url, alt: 'Foto escolhida' }),
    h('button', {
      class: 'x', type: 'button', 'aria-label': 'Tirar esta foto', text: '×',
      onclick: () => { URL.revokeObjectURL(f.url); state.fotos = state.fotos.filter((x) => x !== f); desenharFotos(); },
    }))));
}
for (const id of ['ab-camera', 'ab-galeria']) {
  $(id).addEventListener('change', function () {
    for (const file of this.files || []) {
      if (state.fotos.length >= 6) { toast('Máximo de 6 fotos por envio'); break; }
      state.fotos.push({ file, url: URL.createObjectURL(file) });
    }
    this.value = '';
    desenharFotos();
  });
}
const setQtd = (n) => { $('ab-qtd').value = String(Math.max(0, Math.min(999, n))); };
const getQtd = () => parseInt($('ab-qtd').value.replace(/\D/g, ''), 10) || 0;
$('qMinus').addEventListener('click', () => setQtd(getQtd() - 1));
$('qPlus').addEventListener('click', () => setQtd(getQtd() + 1));
$('ab-qtd').addEventListener('input', function () { this.value = this.value.replace(/\D/g, '').slice(0, 3); });
$('ab-qtd').addEventListener('focus', function () { this.select(); });

// Reduz a foto para no máximo 1280 px e JPEG ~75% (fica com uns 150 a 300 KB)
async function comprimir(file) {
  let src, w, hgt;
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
    w = src.width; hgt = src.height;
  } catch {
    src = await new Promise((ok, falha) => {
      const img = new Image(); const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); ok(img); };
      img.onerror = () => { URL.revokeObjectURL(url); falha(new Error('Foto inválida')); };
      img.src = url;
    });
    w = src.naturalWidth; hgt = src.naturalHeight;
  }
  const s = Math.min(1, 1280 / Math.max(w, hgt));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(hgt * s);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.75));
  if (!blob) throw new Error('Não consegui reduzir a foto');
  return blob;
}

let enviando = false;
$('abForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (enviando) return;
  if (!state.sel) { toast('Escolha o local'); return; }
  const qtd = getQtd();
  if (qtd < 1) { toast('Informe quantas pelúcias foram colocadas'); $('ab-qtd').focus(); return; }
  const btn = $('abSend');
  enviando = true; btn.disabled = true;
  try {
    const caminhos = [];
    for (let i = 0; i < state.fotos.length; i++) {
      btn.textContent = `Enviando foto ${i + 1} de ${state.fotos.length}…`;
      const blob = await comprimir(state.fotos[i].file);
      const caminho = `${state.user.id}/${crypto.randomUUID()}.jpg`;
      const { error } = await sb.storage.from('fotos').upload(caminho, blob, { contentType: 'image/jpeg' });
      if (error) throw error;
      caminhos.push(caminho);
    }
    btn.textContent = 'Salvando…';
    const { error } = await sb.from('abastecimentos').insert({ cliente_id: state.sel, quantidade: qtd, observacao: $('ab-obs').value.trim(), fotos: caminhos });
    if (error) throw error;
    for (const f of state.fotos) URL.revokeObjectURL(f.url);
    state.fotos = []; state.sel = null; $('lojaChoices')._sig = null;
    setQtd(0); $('ab-obs').value = ''; desenharFotos();
    toast('✅ Abastecimento enviado!', 3000);
    await carregarFuncionario();
  } catch (err) {
    console.error(err);
    toast('Não foi possível enviar. Confira a internet e tente de novo.', 4000);
  } finally {
    enviando = false; btn.disabled = false; btn.textContent = 'Enviar abastecimento';
  }
});

/* ================= início ================= */
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW', e));
}
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !state.perfil) return;
  if (ehDono()) { await carregarDono(); render(); } else await carregarFuncionario();
});

if (!configurado) {
  mostrar('login');
  $('loginForm').hidden = true;
  $('loginNotice').textContent = 'Falta configurar: preencha SUPABASE_URL e SUPABASE_CHAVE no arquivo js/config.js.';
  $('loginNotice').hidden = false;
} else {
  const { data } = await sb.auth.getSession();
  await iniciarSessao(data.session);
  sb.auth.onAuthStateChange((evento, session) => {
    if (evento === 'SIGNED_IN' || evento === 'SIGNED_OUT') setTimeout(() => iniciarSessao(session), 0);
  });
}
