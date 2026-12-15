# Guia de Deploy na Infraestrutura Cloudflare — INVITTA STUDIO

Este projecto está pré-configurado no `wrangler.jsonc` para a sua conta Cloudflare e base de dados **Cloudflare D1**:

- **Account ID**: `856ff4c0c5045878ab9ae44cd759f254`
- **D1 Database (`DB`)**: `invitta-studio-db` (`4895a816-e9f9-447b-a9c5-a17bf17f3494`)

> **R2 e KV opcionais**: Caso ainda não tenha activado R2 nem criado KV na Cloudflare, o deploy funciona normalmente só com a base **D1** (carregamentos de imagens/comprovativos usam automaticamente a tabela `media_blobs` no D1 até activar o R2).

---

## 1. Criar as 29 Tabelas e Dados Iniciais no Cloudflare D1

Execute no terminal autenticado com a sua conta Cloudflare:

```bash
npx wrangler login
npx wrangler d1 migrations apply DB --remote
```

### Alternativa (via Consola Web da Cloudflare)
Se preferir criar todas as tabelas directamente no painel **Cloudflare Dashboard → Workers & Pages → D1 → `invitta-studio-db` → Console**:
1. Abra o ficheiro `database/cloudflare-d1-complete.sql`.
2. Copie e execute o SQL na consola D1 (cria todas as 29 tabelas, índices, categorias, planos, 29 modelos e convites de demonstração).

---

## 2. Publicar o Worker e o Frontend

```bash
npm install
npm run deploy
```

*(O comando `npm run deploy` executa `vite build && wrangler deploy`.)*

---

## 3. Configurar Segredos de Produção

```bash
npx wrangler secret put SESSION_SECRET
npx wrangler secret put ADMIN_PASSCODE
```

*(Opcional: pode adicionar `r2_buckets` e `kv_namespaces` mais tarde no `wrangler.jsonc` quando activar Cloudflare R2 e KV.)*

## 4. Criar Primeiro Administrador
Aceda ao URL publicado e clique em **Iniciar Sessão → Configurar Administrador Principal** (o registo inicial desactiva-se automaticamente após criar o primeiro Super Admin).
