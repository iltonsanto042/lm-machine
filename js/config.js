// ============================================================
// Configuração do app. Preencha com os dados do SEU projeto Supabase:
// Supabase > Project Settings > API (ou "Data API" / "API Keys").
// Estas duas informações são públicas: podem ficar no código.
// NUNCA coloque aqui a chave "service_role" ou "secret".
// ============================================================
export const SUPABASE_URL = 'https://sewevylzrmesozinggfi.supabase.co'; // ex.: https://abcdxyz.supabase.co
export const SUPABASE_CHAVE = 'sb_publishable_IW22yBmk1nBQLEQ83-Zvqg_BPpYWgo4'; // "anon public" ou "publishable"

// Login dos funcionários vira um e-mail interno com este final.
// Precisa ser igual ao da função supabase/functions/funcionarios/index.ts
export const DOMINIO_FUNCIONARIOS = 'funcionarios.lmmachine.example.com';
