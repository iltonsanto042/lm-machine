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

async function ehDono(req: Request): Promise<boolean> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const { data, error } = await adminClient().auth.getUser(token);
  if (error || !data.user) return false;
  const { data: p } = await adminClient().from("perfis").select("papel").eq("id", data.user.id).maybeSingle();
  return p?.papel === "dono";
}

function usuarioValido(u: string) {
  return /^[a-z0-9._-]{3,30}$/.test(u);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erro: "Método inválido" }, 405);
  try {
    if (!(await ehDono(req))) return json({ erro: "Só o dono pode fazer isso." }, 403);
    const body = await req.json().catch(() => ({}));
    const acao = String(body.acao ?? "");

    if (acao === "listar") {
      const { data, error } = await adminClient().from("perfis").select("id, nome, usuario, criado_em")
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
      const { data: existe } = await adminClient().from("perfis").select("id").eq("usuario", usuario).maybeSingle();
      if (existe) return json({ erro: "Esse usuário já existe. Escolha outro." }, 400);

      const { data, error } = await adminClient().auth.admin.createUser({
        email: `${usuario}@${DOMINIO_FUNCIONARIOS}`,
        password: senha,
        email_confirm: true,
        user_metadata: { nome },
      });
      if (error) return json({ erro: "Não foi possível criar: " + error.message }, 400);
      const { error: e2 } = await adminClient().from("perfis")
        .insert({ id: data.user.id, papel: "funcionario", nome, usuario });
      if (e2) {
        await adminClient().auth.admin.deleteUser(data.user.id);
        throw e2;
      }
      return json({ ok: true });
    }

    if (acao === "nova_senha" || acao === "remover") {
      const id = String(body.id ?? "");
      const { data: p } = await adminClient().from("perfis").select("papel").eq("id", id).maybeSingle();
      if (p?.papel !== "funcionario") return json({ erro: "Funcionário não encontrado." }, 404);
      if (acao === "remover") {
        const { error } = await adminClient().auth.admin.deleteUser(id);
        if (error) throw error;
        return json({ ok: true });
      }
      const senha = String(body.senha ?? "");
      if (senha.length < 6) return json({ erro: "A senha precisa ter pelo menos 6 caracteres." }, 400);
      const { error } = await adminClient().auth.admin.updateUserById(id, { password: senha });
      if (error) throw error;
      return json({ ok: true });
    }

    return json({ erro: "Ação desconhecida" }, 400);
  } catch (e) {
    console.error(e);
    return json({ erro: "Erro no servidor: " + (e instanceof Error ? e.message : String(e)) }, 500);
  }
});
