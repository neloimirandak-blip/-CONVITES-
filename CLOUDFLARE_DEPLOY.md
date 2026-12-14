# Guia de Deploy na Infraestrutura Cloudflare — INVITTA STUDIO

Este projecto foi arquitectado para funcionar nativamente com **Cloudflare Workers**, **Cloudflare D1 (SQLite)**, **Cloudflare R2**, **Cloudflare KV** e **Cloudflare Turnstile**.

## 1. Criar Base de Dados D1
```bash
npx wrangler d1 create invitta-studio-db
```
Copie o `database_id` devolvido e substitua `<REPLACE_WITH_CLOUDFLARE_D1_DATABASE_ID>` em `wrangler.jsonc`.

## 2. Criar Bucket R2
```bash
npx wrangler r2 bucket create invitta-studio-media
```

## 3. Criar Namespace KV
```bash
npx wrangler kv namespace create CACHE_KV
```
Copie o `id` devolvido e substitua `<REPLACE_WITH_CLOUDFLARE_KV_NAMESPACE_ID>` em `wrangler.jsonc`.

## 4. Executar Migrations D1
Localmente:
```bash
npx wrangler d1 migrations apply DB --local
```
Em produção:
```bash
npx wrangler d1 migrations apply DB --remote
```

## 5. Configurar Variáveis e Segredos
```bash
npx wrangler secret put SESSION_SECRET
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put ADMIN_PASSCODE
```

## 6. Compilar e Publicar
```bash
npm install
npm run build
npx wrangler deploy
```

## 7. Criar Primeiro Administrador
Aceda ao URL publicado e clique em **Iniciar Sessão -> Configurar Administrador Principal** (ou configure `ADMIN_PASSCODE` nos segredos do Worker). O endpoint de bootstrap desactiva-se automaticamente após a criação do primeiro administrador principal.
