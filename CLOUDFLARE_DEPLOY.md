# Guia de Deploy na Infraestrutura Cloudflare — INVITTA STUDIO

Este projecto funciona nativamente com **Cloudflare Workers**, **Cloudflare D1 (SQLite)**, **Cloudflare R2** e **Cloudflare KV**.

## Porque acontecia erro no deploy anterior?
1. `wrangler.jsonc` continha IDs fictícios (`<REPLACE_WITH_CLOUDFLARE_D1_DATABASE_ID>` e `<REPLACE_WITH_CLOUDFLARE_KV_NAMESPACE_ID>`), que faziam o Cloudflare rejeitar a validação durante o `wrangler deploy`.
2. `database/migrations/0001_initial.sql` continha `PRAGMA foreign_keys = ON;`, que falha em execuções remotas no Cloudflare D1, e faltava o ficheiro de dados iniciais (`0002_seed_platform_data.sql`).
3. `workers/index.ts` tinha apenas 2 rotas públicas; todas as restantes APIs (autenticação, projectos, publicação, QR nominal, RSVP, bilhética e painel admin) foram agora implementadas nativamente para Cloudflare D1/R2/KV.

---

## 1. Deploy Rápido (Provisionamento Automático Wrangler v4)
O `wrangler.jsonc` está configurado para provisionar automaticamente D1 (`invitta-studio-db`), R2 (`invitta-studio-media`) e KV (`CACHE_KV`) durante o deploy:

```bash
npm install
npm run build
npx wrangler d1 migrations apply DB --remote
npx wrangler deploy
```

> Se já tiver criado manualmente a base D1 ou KV no painel da Cloudflare, pode opcionalmente adicionar `"database_id": "<SEU-UUID>"` em `d1_databases` e `"id": "<SEU-KV-ID>"` em `kv_namespaces` no ficheiro `wrangler.jsonc`.

## 2. Alternativa: Criar Todas as Tabelas via Consola Cloudflare D1
Se preferir colar o SQL directamente no **Cloudflare Dashboard → Workers & Pages → D1 → invitta-studio-db → Console**, execute o conteúdo completo de:
- `database/cloudflare-d1-complete.sql` (cria todas as 28 tabelas + índices + categorias + planos + 29 modelos + convites demo).

## 3. Configurar Segredos de Produção
```bash
npx wrangler secret put SESSION_SECRET
npx wrangler secret put ADMIN_PASSCODE
```
*(Opcional: `TURNSTILE_SECRET_KEY` se activar Cloudflare Turnstile).*

## 4. Criar Primeiro Administrador
Aceda ao URL publicado e clique em **Iniciar Sessão → Configurar Administrador Principal** (o registo inicial desactiva-se automaticamente após criar o primeiro Super Admin).
