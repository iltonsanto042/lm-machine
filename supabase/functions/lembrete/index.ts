// Função "lembrete": envia a notificação do dia 1 com cada cliente, valor e Pix.
// Ações:
//   chave_publica -> o app do dono pega a chave para ativar as notificações (dono logado)
//   testar        -> o dono manda agora o lembrete para os celulares dele (dono logado)
//   cron          -> chamada automática do dia 1 (precisa do cabeçalho x-cron-secret)
// As chaves de notificação são criadas sozinhas na primeira vez e guardadas no banco.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import * as webpush from "jsr:@negrel/webpush@0.5.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Chave de serviço: projetos antigos usam SUPABASE_SERVICE_ROLE_KEY; os novos, SUPABASE_SECRET_KEYS.
function chaveServico(): string {
  const legado = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legado) return legado;
  try {
    const v = Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"))[0];
    if (typeof v === "string" && v) return v;
  } catch { /* segue */ }
  throw new Error("chave de serviço não encontrada no servidor");
}
let _admin: SupabaseClient | null = null;
function adminClient(): SupabaseClient {
  return _admin ??= createClient(Deno.env.get("SUPABASE_URL")!, chaveServico(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function donoLogado(req: Request): Promise<string | null> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await adminClient().auth.getUser(token);
  if (error || !data.user) return null;
  const { data: p } = await adminClient().from("perfis").select("papel").eq("id", data.user.id).maybeSingle();
  return p?.papel === "dono" ? data.user.id : null;
}

async function chavesVapid(): Promise<CryptoKeyPair> {
  const { data } = await adminClient().from("config_servidor").select("valor").eq("chave", "vapid").maybeSingle();
  if (data?.valor) return await webpush.importVapidKeys(data.valor as webpush.ExportedVapidKeys);
  const novas = await webpush.generateVapidKeys({ extractable: true });
  const exportadas = await webpush.exportVapidKeys(novas);
  const { error } = await adminClient().from("config_servidor").insert({ chave: "vapid", valor: exportadas });
  if (error) {
    // Outra chamada criou ao mesmo tempo: usa a que ficou salva.
    const { data: d2 } = await adminClient().from("config_servidor").select("valor").eq("chave", "vapid").single();
    return await webpush.importVapidKeys(d2!.valor as webpush.ExportedVapidKeys);
  }
  return novas;
}

// Mês que está sendo pago: até o dia 5 é o mês anterior (igual ao app).
function mesDePagamento(agora = new Date()): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(agora);
  const get = (t: string) => Number(p.find((x) => x.type === t)!.value);
  let ano = get("year"), mes = get("month");
  if (get("day") <= 5) { mes -= 1; if (mes === 0) { mes = 12; ano -= 1; } }
  return `${ano}-${String(mes).padStart(2, "0")}`;
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const brl = (c: number) => "R$ " + (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function montarMensagem(mes: string) {
  const { data, error } = await adminClient().rpc("repasses_pendentes", { p_mes: mes });
  if (error) throw error;
  const linhas = (data ?? []) as { nome: string; chave_pix: string; repasse_cent: number }[];
  const nomeMes = MESES[Number(mes.slice(5, 7)) - 1];
  const total = linhas.reduce((s, l) => s + Number(l.repasse_cent), 0);
  if (!linhas.length) {
    return { title: `Repasses de ${nomeMes}`, body: "Nenhum repasse pendente. Confira se a arrecadação do mês foi lançada.", url: `./?mes=${mes}#pagar` };
  }
  const body = linhas.map((l) => `${l.nome}: ${brl(Number(l.repasse_cent))} · Pix ${l.chave_pix || "(sem chave)"}`).join("\n")
    + `\nTotal: ${brl(total)}`;
  return { title: `Dia de pagar os repasses de ${nomeMes}`, body, url: `./?mes=${mes}#pagar` };
}

async function enviar(userId: string | null, mensagem: unknown) {
  let q = adminClient().from("push_inscricoes").select("endpoint, p256dh, auth");
  if (userId) q = q.eq("user_id", userId);
  const { data: inscricoes, error } = await q;
  if (error) throw error;
  if (!inscricoes?.length) return { enviados: 0, falhas: 0, semAparelho: true };

  const vapidKeys = await chavesVapid();
  const { data: dono } = await adminClient().from("perfis").select("id").eq("papel", "dono").limit(1).maybeSingle();
  let contato = "mailto:dono@example.com";
  if (dono) {
    const { data: u } = await adminClient().auth.admin.getUserById(dono.id);
    if (u?.user?.email) contato = "mailto:" + u.user.email;
  }
  let enviados = 0, falhas = 0;
  for (const s of inscricoes) {
    try {
      const servidor = await webpush.ApplicationServer.new({ contactInformation: contato, vapidKeys });
      await servidor.subscribe({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } })
        .pushTextMessage(JSON.stringify(mensagem), { urgency: webpush.Urgency.High, ttl: 86400 });
      enviados++;
    } catch (e) {
      falhas++;
      const status = (e as { response?: Response }).response?.status;
      console.error("falha ao enviar", status, String(e));
      if (status === 404 || status === 410) {
        await adminClient().from("push_inscricoes").delete().eq("endpoint", s.endpoint); // aparelho saiu
      }
    }
  }
  return { enviados, falhas, semAparelho: false };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erro: "Método inválido" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const acao = String(body.acao ?? "");

    if (acao === "cron") {
      const segredo = Deno.env.get("CRON_SECRET");
      if (!segredo || req.headers.get("x-cron-secret") !== segredo) return json({ erro: "Não autorizado" }, 401);
      const mes = mesDePagamento();
      const r = await enviar(null, await montarMensagem(mes));
      console.log("lembrete enviado", mes, r);
      return json({ ok: true, mes, ...r });
    }

    const dono = await donoLogado(req);
    if (!dono) return json({ erro: "Só o dono pode fazer isso." }, 403);

    if (acao === "chave_publica") {
      return json({ chave: await webpush.exportApplicationServerKey(await chavesVapid()) });
    }
    if (acao === "testar") {
      const mes = /^\d{4}-\d{2}$/.test(String(body.mes)) ? String(body.mes) : mesDePagamento();
      return json({ ok: true, mes, ...(await enviar(dono, await montarMensagem(mes))) });
    }
    return json({ erro: "Ação desconhecida" }, 400);
  } catch (e) {
    console.error(e);
    return json({ erro: "Erro no servidor: " + (e instanceof Error ? e.message : String(e)) }, 500);
  }
});
