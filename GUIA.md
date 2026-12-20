# LM machine · Guia de instalação (passo a passo)

Tudo aqui é gratuito. Faça na ordem. Leva cerca de 40 minutos na primeira vez.

O que você vai usar:
- **GitHub**: guarda o código e publica o site (GitHub Pages).
- **Supabase**: banco de dados, login, fotos e o lembrete do dia 1.

---

## Passo 1 · Criar a conta no GitHub
1. Acesse **github.com** e clique em **Sign up**.
2. Use seu e-mail, crie uma senha e escolha um nome de usuário (ex.: `lmmachine`).
3. Confirme o e-mail.
4. Me avise o nome de usuário: eu crio o repositório e envio os arquivos.

## Passo 2 · Criar o projeto no Supabase
1. Acesse **supabase.com** > **Start your project** > entre com **Continue with GitHub**.
2. Clique em **New project**:
   - Name: `lm-machine`
   - Database Password: clique em **Generate** e **guarde essa senha** num lugar seguro.
   - Region: **South America (São Paulo)**.
3. Clique em **Create new project** e espere uns 2 minutos.

## Passo 3 · Criar o banco
1. No menu da esquerda, abra **SQL Editor** > **New query**.
2. Abra o arquivo `supabase/1-banco.sql`, copie **tudo**, cole e clique em **Run**.
3. Deve aparecer **Success**.

## Passo 4 · Fechar o cadastro público e criar o seu login (dono)
1. Menu **Authentication** > **Sign In / Providers** (ou **Settings**): **desligue "Allow new users to sign up"** e salve.
   Assim ninguém consegue criar conta sozinho; só você cria os funcionários pelo app.
2. **Authentication** > **Users** > **Add user** > **Create new user**:
   - seu e-mail e uma senha forte
   - marque **Auto Confirm User**
3. Volte ao **SQL Editor** > **New query**, cole o arquivo `supabase/2-tornar-dono.sql`,
   troque `SEU-EMAIL-AQUI` pelo seu e-mail e clique em **Run**.
   Deve aparecer uma linha com `dono` e o seu e-mail.

## Passo 5 · Criar as duas funções do servidor
Menu **Edge Functions** > **Deploy a new function** > **Via Editor**.

**Função 1: `FUNCIONARIO`**
1. Nome: `FUNCIONARIO` (exatamente assim, em maiúsculas).
2. Apague o código de exemplo e cole o conteúdo de `supabase/functions/funcionarios/index.ts`.
3. Clique em **Deploy**.

**Função 2: `LEMBRETE`**
1. Nome: `LEMBRETE` (em maiúsculas).
2. Cole o conteúdo de `supabase/functions/lembrete/index.ts` e clique em **Deploy**.
3. Abra a função `lembrete` > **Details** (ou **Settings**) e **desligue "Verify JWT"** (Enforce JWT verification). Salve. Faça o mesmo na função `funcionarios`.
   A própria função confere quem está chamando.

**Segredo do agendamento**
1. **Edge Functions** > **Secrets** > **Add new secret**.
2. Name: `CRON_SECRET` · Value: invente um texto longo, sem espaços (ex.: `lm-dia1-8f3k29xq7`). Anote.

## Passo 6 · Agendar o lembrete do dia 1
1. **SQL Editor** > **New query** e cole `supabase/3-lembrete-dia-1.sql`.
2. Troque `SEU-PROJETO` pelo código do seu projeto. Ele aparece no endereço:
   em `https://abcdxyz.supabase.co`, o código é `abcdxyz`
   (**Project Settings** > **Data API** > Project URL).
3. Troque `SEGREDO-DO-CRON` pelo mesmo texto do `CRON_SECRET`.
4. **Run**. Deve aparecer uma linha `lembrete-dia-1 | 0 12 1 * *` (12h UTC = 9h em Brasília).

## Passo 7 · Ligar o app ao seu Supabase
Em **Project Settings** > **Data API** (ou **API Keys**), copie:
- **Project URL** (ex.: `https://abcdxyz.supabase.co`)
- a chave **anon public** (ou **Publishable key**)

Essas duas são públicas: pode me mandar pelo chat que eu coloco no arquivo `js/config.js`.
**Nunca** mande a chave `service_role` / `secret` nem a senha do banco.

## Passo 8 · Publicar o site (GitHub Pages)
1. No repositório do GitHub: **Settings** > **Pages**.
2. Em **Source**, escolha **Deploy from a branch**; Branch: **main**, pasta **/ (root)**. **Save**.
3. Em 1 ou 2 minutos aparece o endereço, ex.: `https://lmmachine.github.io/lm-machine/`.
4. No Supabase: **Authentication** > **URL Configuration** > **Site URL**: cole esse endereço e salve.

## Passo 9 · Instalar no celular e testar
**Android (Chrome):** abra o endereço > menu ⋮ > **Instalar app** (ou "Adicionar à tela inicial").
**iPhone (Safari):** abra o endereço > botão **Compartilhar** > **Adicionar à Tela de Início**.
Abra sempre pelo ícone.

1. Entre com o seu e-mail e senha.
2. **🤝 Parceiros**: cadastre um cliente de teste.
3. **⚙️ Ajustes > Funcionários**: crie um funcionário (ex.: usuário `joao`, senha `123456`).
4. **⚙️ Ajustes > Lembrete**: toque em **Ativar neste celular**, permita as notificações e depois toque em **Enviar teste agora**.
5. Em outro celular (ou numa aba anônima), entre com `joao` e envie um abastecimento com foto.
6. Volte como dono: **📊 Painel** mostra o abastecimento, a foto e o custo.

---

## Dia a dia
- **Durante o mês:** os funcionários enviam os abastecimentos.
- **No fim do mês:** em **💰 Caixa**, lance dinheiro, Pix e cartão de cada cliente (dados da Zapizi).
- **Dia 1, 9h:** chega a notificação com cada cliente, o valor e o Pix. Ao tocar, abre a tela **💸 Repasses**:
  copie o Pix, faça a transferência no banco e toque em **Marcar como pago**.
- **Backup:** em **⚙️ Ajustes > Backup**, baixe a planilha e o backup completo todo mês e guarde no Drive ou no e-mail.
- **Mudar o custo da pelúcia:** em **📊 Painel**, navegue até o mês em que o novo preço começa e digite o valor.

## Bom saber
- **Plano grátis do Supabase:** 500 MB de banco e 1 GB de fotos (cerca de 5.000 fotos).
  Se o projeto ficar 7 dias sem nenhum uso, ele pausa; é só entrar no supabase.com e clicar em **Restore**.
- **iPhone:** a notificação só funciona com o app instalado na tela inicial (iOS 16.4 ou mais novo).
- **Funcionário removido** perde o acesso na hora; os envios dele continuam guardados.
- **Segurança:** as regras ficam dentro do banco. Mesmo que alguém mexa no app, o funcionário não consegue
  ler clientes, valores, Pix, repasses nem custos.
- **Mudou algum arquivo do app?** Aumente a versão em `sw.js` (`lm-v1` → `lm-v2`) para os celulares baixarem a nova versão.

## Próximas etapas
- Importar o arquivo exportado da Zapizi (CSV ou Excel). Para isso, preciso de um arquivo de exemplo.
- Integração direta com a API da Zapizi, se ela existir.
