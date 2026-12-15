# Guia de Deploy na Infraestrutura Cloudflare — INVITTA STUDIO

Este projecto está ligado directamente à sua conta Cloudflare e base de dados **Cloudflare D1**:

- **Account ID**: `856ff4c0c5045878ab9ae44cd759f254`
- **D1 Database (`DB`)**: `invitta-studio-db` (`4895a816-e9f9-447b-a9c5-a17bf17f3494`)

## Criação Automática das Tabelas
Ao publicar na Cloudflare, o Worker (`workers/index.ts` → `workers/cf/bootstrap.ts`) **liga-se directamente ao binding `env.DB` e cria automaticamente todas as 29 tabelas, 33 índices e os dados iniciais** (perfis, planos, 13 categorias, 19 animações, 29 modelos e convites de demonstração) na primeira ligação, caso a base D1 ainda esteja vazia.

Pode validar a ligação e o número de tabelas em `/api/health`.

> **R2 e KV opcionais**: Se ainda não activou R2 nem KV na Cloudflare, os carregamentos de imagens/comprovativos ficam guardados com segurança na tabela `media_blobs` dentro da própria base D1.

---

## 1. Publicar na Cloudflare

```bash
npx wrangler login
npm install
npm run deploy
```

*(Opcionalmente, se preferir aplicar também via CLI Wrangler antes do primeiro pedido: `npm run db:migrate:remote`, ou via Consola D1 usando `database/cloudflare-d1-complete.sql`.)*

## 2. Configurar Segredos de Produção

```bash
npx wrangler secret put SESSION_SECRET
npx wrangler secret put ADMIN_PASSCODE
```

## 3. Criar Primeiro Administrador
Aceda ao URL publicado e clique em **Iniciar Sessão → Configurar Administrador Principal** (o registo inicial desactiva-se automaticamente após criar o primeiro Super Admin).
