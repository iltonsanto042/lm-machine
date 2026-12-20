// Função "funcionarios": só o dono usa. Cria, lista, troca senha e remove funcionários.
// O funcionário entra com usuário e senha; por baixo, o login vira um e-mail interno
// (usuario@DOMINIO_FUNCIONARIOS) que nunca recebe mensagens.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const DOMINIO_FUNCIONARIOS = "funcionarios.lmmachine.example.com"; // igual em js/config.js

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Chave de serviço: os projetos novos usam SUPABASE_SECRET_KEYS; os antigos, SUPABASE_SERVICE_ROLE_KEY.
function chavesServico(): { nome: string; valor: string }[] {
  const out: { nome: string; valor: string }[] = [];
  try {
    for (const [k, v] of Object.entries(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"))) {
      if (typeof v === "string" && v) out.push({ nome: "secret:" + k, valor: v });
    }
  } catch { /* segue */ }
  const legado = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legado) out.push({ nome: "service_role", valor: legado });
  return out;
}
let _admin: SupabaseClient | null = null;
let _chaveUsada = "";
// Usa a primeira chave que o banco aceitar.
async function admin(): Promise<SupabaseClient> {
  if (_admin) return _admin;
  const chaves = chavesServico();
  if (!chaves.length) throw new Error("nenhuma chave de serviço no servidor");
  let ultimoErro = "";
  for (const c of chaves) {
    const cli = createClient(Deno.env.get("SUPABASE_URL")!, c.valor, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error } = await cli.from("perfis").select("id", { head: true, count: "exact" });
    if (!error) { _admin = cli; _chaveUsada = c.nome; return cli; }
    ultimoErro = `${c.nome}: ${error.message}`;
  }
  throw new Error("o servidor não conseguiu ler o banco (" + ultimoErro + ")");
}

// Confere se quem chamou é o dono. Devolve o id ou o motivo da recusa.
async function conferirDono(req: Request): Promise<{ id?: string; motivo?: string }> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return { motivo: "sem login" };
  const db = await admin();
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return { motivo: "login não reconhecido" + (error ? " (" + error.message + ")" : "") };
  const { data: p, error: e2 } = await db.from("perfis").select("papel").eq("id", data.user.id).maybeSingle();
  if (e2) return { motivo: "erro ao ler o perfil (" + e2.message + ")" };
  if (p?.papel !== "dono") return { motivo: "este usuário não está marcado como dono" };
  return { id: data.user.id };
}

async function diagnostico() {
  const r: Record<string, unknown> = { chaves: chavesServico().map((c) => c.nome) };
  try { await admin(); r.banco = "ok"; r.chave_usada = _chaveUsada; } catch (e) { r.banco = e instanceof Error ? e.message : String(e); }
  return r;
}

function usuarioValido(u: string) {
  return /^[a-z0-9._-]{3,30}$/.test(u);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erro: "Método inválido" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const acao = String(body.acao ?? "");
    if (acao === "diagnostico") return json(await diagnostico());
    const quem = await conferirDono(req);
    if (!quem.id) return json({ erro: "Só o dono pode fazer isso: " + quem.motivo + "." }, 403);

    if (acao === "listar") {
      const { data, error } = await (await admin()).from("perfis").select("id, nome, usuario, criado_em")
        .eq("papel", "funcionario").order("nome");
      if (error) throw error;
      return json({ funcionarios: data });
    }

    if (acao === "criar") {
      const usuario = String(body.usuario ?? "").trim().toLowerCase();
      const nome = String(body.nome ?? "").trim();
      const senha = String(body.senha ?? "");
      if (!usuarioValido(usuario)) {
        return json({ erro: "Usuário deve ter de 3 a 30 letras minúsculas, números, ponto, traço ou _ (sem espaço nem acento)." }, 400);
      }
      if (!nome) return json({ erro: "Informe o nome do funcionário." }, 400);
      if (senha.length < 6) return json({ erro: "A senha precisa ter pelo menos 6 caracteres." }, 400);
      const { data: existe } = await (await admin()).from("perfis").select("id").eq("usuario", usuario).maybeSingle();
      if (existe) return json({ erro: "Esse usuário já existe. Escolha outro." }, 400);

      const { data, error } = await (await admin()).auth.admin.createUser({
        email: `${usuario}@${DOMINIO_FUNCIONARIOS}`,
        password: senha,
        email_confirm: true,
        user_metadata: { nome },
      });
      if (error) return json({ erro: "Não foi possível criar: " + error.message }, 400);
      const { error: e2 } = await (await admin()).from("perfis")
        .insert({ id: data.user.id, papel: "funcionario", nome, usuario });
      if (e2) {
        await (await admin()).auth.admin.deleteUser(data.user.id);
        throw e2;
      }
      return json({ ok: true });
    }

    if (acao === "nova_senha" || acao === "remover") {
      const id = String(body.id ?? "");
      const { data: p } = await (await admin()).from("perfis").select("papel").eq("id", id).maybeSingle();
      if (p?.papel !== "funcionario") return json({ erro: "Funcionário não encontrado." }, 404);
      if (acao === "remover") {
        const { error } = await (await admin()).auth.admin.deleteUser(id);
        if (error) throw error;
        return json({ ok: true });
      }
      const senha = String(body.senha ?? "");
      if (senha.length < 6) return json({ erro: "A senha precisa ter pelo menos 6 caracteres." }, 400);
      const { error } = await (await admin()).auth.admin.updateUserById(id, { password: senha });
      if (error) throw error;
      return json({ ok: true });
    }

    return json({ erro: "Ação desconhecida" }, 400);
  } catch (e) {
    console.error(e);
    return json({ erro: "Erro no servidor: " + (e instanceof Error ? e.message : String(e)) }, 500);
  }
});
