import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createApiRouter } from './workers/api/routes.ts';
import { getDb } from './workers/services/db.ts';
import {
  escapeHtml,
  extractTokenFromRequest,
  resolveSafeR2Path,
  sanitizeSlug,
  verifySessionToken,
} from './workers/services/security.ts';

dotenv.config();

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Initialize SQLite D1-compatible DB & R2 storage directories
  const db = getDb();

  // Baseline security headers (preserve iframe embed compatibility)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '4mb' }));

  // Mount API routes
  app.use('/api', createApiRouter());

  // Serve R2 object storage safely with access control for private/system files
  app.get('/r2/*', (req, res) => {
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

      // Inject dynamic OpenGraph tags when visiting /i/:slug directly
      const inviteMatch = req.originalUrl.match(/^\/i\/([^/?#]+)/);
      if (inviteMatch) {
        const slug = sanitizeSlug(inviteMatch[1]);
        const inv = db
          .prepare(`SELECT title, og_title, og_description FROM invitations WHERE slug = ? AND is_active = 1`)
          .get(slug) as { title: string; og_title: string; og_description: string } | undefined;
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
