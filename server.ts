import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Request as ExpressRequest, type Response as ExpressResponse } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createApiRouter } from './workers/api/routes.ts';
import { handleApiRequest } from './workers/cf/api.ts';
import { ensureD1Ready } from './workers/cf/bootstrap.ts';
import {
  createD1HttpDatabase,
  diagnoseCloudflareD1Auth,
  sanitizeCloudflareToken,
  type D1AuthDiagnostic,
} from './workers/cf/d1HttpAdapter.ts';
import type { D1Database, Env } from './workers/cf/types.ts';
import { handleR2Request } from './workers/index.ts';
import { getDb, R2_BASE_DIR } from './workers/services/db.ts';
import {
  escapeHtml,
  extractTokenFromRequest,
  resolveSafeR2Path,
  sanitizeSlug,
  verifySessionToken,
} from './workers/services/security.ts';

dotenv.config();

const DEFAULT_CF_ACCOUNT_ID = '856ff4c0c5045878ab9ae44cd759f254';
const DEFAULT_CF_D1_DATABASE_ID = '4895a816-e9f9-447b-a9c5-a17bf17f3494';
const PROCESS_FALLBACK_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function toWebRequest(req: ExpressRequest): Request {
  const host = req.get('x-forwarded-host') || req.get('host') || 'localhost:3000';
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  const targetUrl = new URL(req.originalUrl, `${proto}://${host}`);
  const headers = new Headers();

  for (const [key, val] of Object.entries(req.headers)) {
    if (val === undefined || key.toLowerCase() === 'content-length') continue;
    if (Array.isArray(val)) {
      for (const item of val) headers.append(key, item);
    } else {
      headers.set(key, val);
    }
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const bodyBytes = hasBody && Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : undefined;

  return new Request(targetUrl.toString(), {
    method: req.method,
    headers,
    body: bodyBytes,
  });
}

async function sendWebResponse(res: ExpressResponse, webRes: Response): Promise<void> {
  res.status(webRes.status);

  const setCookies = typeof webRes.headers.getSetCookie === 'function' ? webRes.headers.getSetCookie() : [];
  for (const cookie of setCookies) {
    res.append('Set-Cookie', cookie);
  }

  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') return;
    res.setHeader(key, value);
  });

  const buf = Buffer.from(await webRes.arrayBuffer());
  res.send(buf);
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers (preserve iframe embed compatibility)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const rawCfToken =
    process.env.CLOUDFLARE_API_TOKEN ||
    process.env.CLOUDFLARE_D1_API_TOKEN ||
    process.env.CF_API_TOKEN ||
    '';
  const cfToken = sanitizeCloudflareToken(rawCfToken);
  const cfEmail = process.env.CLOUDFLARE_EMAIL?.trim();
  const cfAccountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || DEFAULT_CF_ACCOUNT_ID;
  const cfDatabaseId = process.env.CLOUDFLARE_D1_DATABASE_ID?.trim() || DEFAULT_CF_D1_DATABASE_ID;

  let remoteD1: D1Database | null = null;
  let remoteEnv: Env | null = null;
  let d1Diagnostic: D1AuthDiagnostic | null = null;

  if (cfToken) {
    const cfConfig = {
      accountId: cfAccountId,
      databaseId: cfDatabaseId,
      apiToken: cfToken,
      email: cfEmail,
    };
    try {
      const candidateD1 = createD1HttpDatabase(cfConfig);
      await ensureD1Ready(candidateD1);
      remoteD1 = candidateD1;
      remoteEnv = {
        DB: candidateD1,
        ASSETS: {
          fetch: async () => new Response('Not Found', { status: 404 }),
        },
        APP_NAME: 'INVITTA STUDIO',
        PRIMARY_DOMAIN: process.env.PRIMARY_DOMAIN || 'invittastudio.com',
        APP_URL: process.env.APP_URL,
        SESSION_SECRET: process.env.SESSION_SECRET || PROCESS_FALLBACK_SESSION_SECRET,
        TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
        ADMIN_PASSCODE: process.env.ADMIN_PASSCODE,
      };
      console.log(`Connected directly to Cloudflare D1 (${cfDatabaseId}) — 29 tables ready.`);
    } catch (err) {
      const rawErr = err instanceof Error ? err.message : String(err);
      d1Diagnostic = await diagnoseCloudflareD1Auth(cfConfig, rawErr);
      console.warn(`Cloudflare D1 fallback to local SQLite: ${d1Diagnostic.reason || rawErr}`);
    }
  }

  let localDb: ReturnType<typeof getDb> | null = null;

  if (remoteD1 && remoteEnv) {
    const activeEnv = remoteEnv;
    const rawMiddleware = express.raw({ type: '*/*', limit: '15mb' });

    app.use('/api', rawMiddleware, async (req, res, next) => {
      try {
        await ensureD1Ready(activeEnv.DB);
        const webReq = toWebRequest(req);
        const webRes = await handleApiRequest(webReq, activeEnv);
        await sendWebResponse(res, webRes);
      } catch (err) {
        next(err);
      }
    });

    app.get('/r2/*', async (req, res, next) => {
      try {
        await ensureD1Ready(activeEnv.DB);
        const webReq = toWebRequest(req);
        const url = new URL(webReq.url);
        const webRes = await handleR2Request(webReq, activeEnv, url);
        await sendWebResponse(res, webRes);
      } catch (err) {
        next(err);
      }
    });
  } else {
    // Fallback local SQLite D1-compatible DB & storage directories when Cloudflare D1 token is absent or unauthorized
    localDb = getDb();
    void R2_BASE_DIR;

    app.use(cookieParser());
    app.use(express.json({ limit: '4mb' }));

    app.use('/api', createApiRouter({ d1Diagnostic }));

    app.get('/r2/*', (req, res) => {
      const db = localDb!;
      const rawKey = (req.params as Record<string, string>)[0] || '';
      let decodedKey = '';
      try {
        decodedKey = decodeURIComponent(rawKey).replace(/^\/+/, '');
      } catch {
        res.status(400).send('Caminho inválido');
        return;
      }

      const safePath = resolveSafeR2Path(decodedKey);
      if (!safePath) {
        res.status(404).send('Objecto não encontrado');
        return;
      }

      const mediaRow = db
        .prepare(`SELECT user_id, is_public FROM invitation_media WHERE r2_key = ? LIMIT 1`)
        .get(decodedKey) as { user_id: string; is_public: number } | undefined;

      const isPrivate = decodedKey.startsWith('system/') || (mediaRow !== undefined && mediaRow.is_public === 0);

      if (isPrivate) {
        const token = extractTokenFromRequest(req);
        const payload = token ? verifySessionToken(token) : null;
        if (!payload) {
          res.status(401).json({ error: 'Autenticação necessária para aceder a este ficheiro.' });
          return;
        }

        const activeUser = db
          .prepare(
            `SELECT u.id, r.slug AS role_slug
             FROM users u JOIN roles r ON r.id = u.role_id
             WHERE u.id = ? AND u.status = 'active'`
          )
          .get(payload.userId) as { id: string; role_slug: string } | undefined;

        if (!activeUser) {
          res.status(401).json({ error: 'Sessão inválida ou conta inactiva.' });
          return;
        }

        const isAdmin = activeUser.role_slug === 'super_admin' || activeUser.role_slug === 'admin';
        const ownsProof = Boolean(
          db
            .prepare(
              `SELECT pp.id FROM payment_proofs pp
               JOIN payments p ON p.id = pp.payment_id
               WHERE pp.r2_key = ? AND p.user_id = ? LIMIT 1`
            )
            .get(decodedKey, activeUser.id),
        );
        const ownsMedia = mediaRow?.user_id === activeUser.id;

        if (!isAdmin && !ownsProof && !ownsMedia) {
          res.status(403).json({ error: 'Sem permissão para visualizar este documento.' });
          return;
        }
        res.setHeader('Cache-Control', 'private, no-store');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=86400');
      }

      if (!fs.existsSync(safePath)) {
        res.status(404).send('Objecto não encontrado');
        return;
      }

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(safePath);
    });
  }

  const isProd = process.env.NODE_ENV === 'production';
  let vite: Awaited<ReturnType<typeof createViteServer>> | null = null;

  if (!isProd) {
    vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
  }

  // SPA fallback with dynamic OpenGraph metadata injection for /i/:slug WhatsApp previews
  app.use('*', async (req, res, next) => {
    if (req.originalUrl.startsWith('/api/') || req.originalUrl.startsWith('/r2/')) {
      next();
      return;
    }
    try {
      const templatePath = isProd
        ? path.resolve(process.cwd(), 'dist', 'index.html')
        : path.resolve(process.cwd(), 'index.html');
      let html = fs.readFileSync(templatePath, 'utf-8');

      if (!isProd && vite) {
        html = await vite.transformIndexHtml(req.originalUrl, html);
      }

      const inviteMatch = req.originalUrl.match(/^\/i\/([^/?#]+)/);
      if (inviteMatch) {
        const slug = sanitizeSlug(inviteMatch[1]);
        const inv = remoteD1
          ? await remoteD1
              .prepare(`SELECT title, og_title, og_description FROM invitations WHERE slug = ? AND is_active = 1`)
              .bind(slug)
              .first<{ title: string; og_title: string; og_description: string }>()
          : (localDb!
              .prepare(`SELECT title, og_title, og_description FROM invitations WHERE slug = ? AND is_active = 1`)
              .get(slug) as { title: string; og_title: string; og_description: string } | undefined);

        if (inv) {
          const safeTitle = escapeHtml(`${inv.og_title || inv.title} — INVITTA STUDIO`);
          const safeDesc = escapeHtml(inv.og_description || 'Convite Digital Cinematográfico');
          html = html
            .replace(/<title>.*?<\/title>/, `<title>${safeTitle}</title>`)
            .replace(/<meta name="description" content=".*?" \/>/, `<meta name="description" content="${safeDesc}" />`)
            .replace(/<meta property="og:title" content=".*?" \/>/, `<meta property="og:title" content="${safeTitle}" />`)
            .replace(/<meta property="og:description" content=".*?" \/>/, `<meta property="og:description" content="${safeDesc}" />`);
        }
      }

      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) {
      next(err);
    }
  });

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`INVITTA STUDIO server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
