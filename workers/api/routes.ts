import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import QRCode from 'qrcode';
import { z } from 'zod';
import { InvitationDocumentSchema } from '../../src/schemas/invitation.ts';
import type { D1AuthDiagnostic } from '../cf/d1HttpAdapter.ts';
import { getDb, kvCache, R2_BASE_DIR } from '../services/db.ts';
import {
  clearSessionCookie,
  constantTimeStringEqual,
  extractTokenFromRequest,
  hashPassword,
  rateLimit,
  resolveSafeR2Path,
  sanitizeSlug,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  verifyUploadMagicBytes,
} from '../services/security.ts';

interface AuthUser {
  id: string;
  email: string;
  roleSlug: string;
  roleName: string;
  fullName: string;
  status: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

const ALLOWED_UPLOAD_MIME: Record<string, { ext: string[]; kind: 'image' | 'video' | 'audio' | 'proof' }> = {
  'image/jpeg': { ext: ['.jpg', '.jpeg'], kind: 'image' },
  'image/png': { ext: ['.png'], kind: 'image' },
  'image/webp': { ext: ['.webp'], kind: 'image' },
  'image/avif': { ext: ['.avif'], kind: 'image' },
  'video/mp4': { ext: ['.mp4'], kind: 'video' },
  'video/webm': { ext: ['.webm'], kind: 'video' },
  'audio/mpeg': { ext: ['.mp3'], kind: 'audio' },
  'audio/wav': { ext: ['.wav'], kind: 'audio' },
  'audio/ogg': { ext: ['.ogg'], kind: 'audio' },
  'application/pdf': { ext: ['.pdf'], kind: 'proof' },
};

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

function loadUserWithPlan(userId: string) {
  const db = getDb();
  const user = db
    .prepare(
      `SELECT u.id, u.email, u.status, u.email_verified, u.created_at,
              r.slug AS role_slug, r.name AS role_name,
              p.full_name, p.phone, p.whatsapp, p.company_name, p.preferred_language
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE u.id = ? AND u.status != 'deleted'`
    )
    .get(userId) as Record<string, unknown> | undefined;

  if (!user) return null;

  const sub = db
    .prepare(
      `SELECT s.id AS subscription_id, s.status AS subscription_status, s.started_at, s.expires_at,
              pl.*
       FROM subscriptions s
       JOIN plans pl ON pl.id = s.plan_id
       WHERE s.user_id = ? AND s.status = 'active'
       ORDER BY s.created_at DESC LIMIT 1`
    )
    .get(userId) as Record<string, unknown> | undefined;

  const fallbackPlan = db.prepare(`SELECT * FROM plans WHERE slug = 'free' LIMIT 1`).get() as Record<string, unknown>;
  const activePlan = sub || fallbackPlan;

  const usage = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM invitation_projects WHERE user_id = ?) AS total_projects,
        (SELECT COUNT(*) FROM invitation_projects WHERE user_id = ? AND status = 'published') AS published_projects,
        (SELECT COALESCE(SUM(file_size), 0) FROM invitation_media WHERE user_id = ?) AS storage_bytes`
    )
    .get(userId, userId, userId) as { total_projects: number; published_projects: number; storage_bytes: number };

  return {
    id: user.id,
    email: user.email,
    status: user.status,
    emailVerified: Boolean(user.email_verified),
    roleSlug: user.role_slug,
    roleName: user.role_name,
    fullName: user.full_name || 'Utilizador',
    phone: user.phone || '',
    whatsapp: user.whatsapp || '',
    companyName: user.company_name || '',
    plan: activePlan,
    usage,
  };
}

function isPaidPlan(plan?: Record<string, unknown> | null): boolean {
  if (!plan) return false;
  if (Boolean(plan.remove_watermark)) return true;
  if (Number(plan.price_monthly || 0) > 0) return true;
  const slug = String(plan.slug || 'free').toLowerCase();
  return slug !== 'free' && slug !== '';
}

function logActivity(userId: string | null, action: string, entityType: string, entityId: string | null, details: unknown = {}, ip?: string) {
  const db = getDb();
  db.prepare(
    `INSERT INTO activity_logs (id, user_id, action, entity_type, entity_id, details_json, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(crypto.randomUUID(), userId, action, entityType, entityId, JSON.stringify(details), ip || null);
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: 'Sessão necessária. Inicie sessão para continuar.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sessão inválida ou expirada.' });
    return;
  }

  // CSRF check for cookie-authenticated state-changing requests
  const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
  if (!hasBearer && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
    const requestedWith = req.headers['x-requested-with'];
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host && requestedWith !== 'InvittaStudio') {
          res.status(403).json({ error: 'Origem não autorizada.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Origem inválida.' });
        return;
      }
    } else if (requestedWith !== 'InvittaStudio') {
      res.status(403).json({ error: 'Cabeçalho de segurança em falta.' });
      return;
    }
  }

  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.status, r.slug AS role_slug, r.name AS role_name, COALESCE(p.full_name, u.email) AS full_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE u.id = ? AND u.status = 'active'`
    )
    .get(payload.userId) as { id: string; email: string; status: string; role_slug: string; role_name: string; full_name: string } | undefined;

  if (!row) {
    res.status(401).json({ error: 'Conta inactiva ou inexistente.' });
    return;
  }

  req.authUser = {
    id: row.id,
    email: row.email,
    roleSlug: row.role_slug,
    roleName: row.role_name,
    fullName: row.full_name,
    status: row.status,
  };
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.authUser || (req.authUser.roleSlug !== 'super_admin' && req.authUser.roleSlug !== 'admin')) {
    res.status(403).json({ error: 'Acesso reservado a administradores.' });
    return;
  }
  next();
}

export function createApiRouter(options?: { d1Diagnostic?: D1AuthDiagnostic | null }): express.Router {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    const db = getDb();
    const tableRow = db
      .prepare(
        `SELECT COUNT(*) AS tables FROM sqlite_master
         WHERE type = 'table' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' AND name NOT LIKE 'sqlite_%'`,
      )
      .get() as { tables: number } | undefined;
    const tplRow = db
      .prepare(`SELECT COUNT(*) AS templates FROM invitation_templates WHERE is_personal = 0`)
      .get() as { templates: number } | undefined;
    res.json({
      ok: true,
      database: 'connected',
      engine: 'local-sqlite-fallback',
      cloudflareD1Configured: Boolean(options?.d1Diagnostic?.configured),
      cloudflareD1Diagnostic: options?.d1Diagnostic || {
        configured: false,
        connected: false,
        reason: 'CLOUDFLARE_API_TOKEN não configurado nos Secrets.',
      },
      targetAccountId: process.env.CLOUDFLARE_ACCOUNT_ID || '856ff4c0c5045878ab9ae44cd759f254',
      targetDatabaseId: process.env.CLOUDFLARE_D1_DATABASE_ID || '4895a816-e9f9-447b-a9c5-a17bf17f3494',
      tables: Number(tableRow?.tables || 0),
      templates: Number(tplRow?.templates || 0),
    });
  });

  // ========================
  // AUTHENTICATION & ACCOUNT
  // ========================

  router.get('/auth/bootstrap-status', (_req, res) => {
    const db = getDb();
    const superAdmin = db
      .prepare(`SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' AND u.status = 'active' LIMIT 1`)
      .get();
    res.json({
      hasSuperAdmin: Boolean(superAdmin),
      hasEnvPasscode: Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.length > 0),
    });
  });

  router.post('/auth/claim-admin', rateLimit('claim_admin', 10, 15 * 60 * 1000), (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      fullName: z.string().min(2).max(120),
      password: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos. A palavra-passe deve ter pelo menos 8 caracteres.' });
      return;
    }

    const db = getDb();
    const existingAdmin = db
      .prepare(`SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' AND u.status = 'active' LIMIT 1`)
      .get();

    if (existingAdmin) {
      res.status(409).json({ error: 'O administrador principal já foi configurado.' });
      return;
    }

    const emailClean = parsed.data.email.trim().toLowerCase();
    const emailTaken = db.prepare(`SELECT id FROM users WHERE email = ?`).get(emailClean);
    if (emailTaken) {
      res.status(409).json({ error: 'Este e-mail já está registado.' });
      return;
    }

    const userId = crypto.randomUUID();
    const { hash, salt } = hashPassword(parsed.data.password);

    const claimTx = db.transaction(() => {
      db.prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, role_id, status, email_verified)
         VALUES (?, ?, ?, ?, 'role_super_admin', 'active', 1)`
      ).run(userId, emailClean, hash, salt);

      db.prepare(
        `INSERT INTO user_profiles (user_id, full_name, company_name) VALUES (?, ?, 'INVITTA STUDIO')`
      ).run(userId, parsed.data.fullName.trim());

      db.prepare(
        `INSERT INTO subscriptions (id, user_id, plan_id, status) VALUES (?, ?, 'plan_pro', 'active')`
      ).run(crypto.randomUUID(), userId);
    });
    claimTx();

    const token = signSessionToken({ userId, roleSlug: 'super_admin' });
    setSessionCookie(res, token);
    logActivity(userId, 'claim_super_admin', 'user', userId, { email: emailClean }, req.ip);

    res.status(201).json({ token, user: loadUserWithPlan(userId) });
  });

  router.post('/auth/admin-passcode-login', rateLimit('admin_pass', 10, 15 * 60 * 1000), (req, res) => {
    const envPass = process.env.ADMIN_PASSCODE;
    if (!envPass) {
      res.status(400).json({ error: 'ADMIN_PASSCODE não está definido no ambiente.' });
      return;
    }
    const parsed = z.object({ passcode: z.string().min(1).max(256) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Indique o código de administrador.' });
      return;
    }
    if (!constantTimeStringEqual(parsed.data.passcode, envPass)) {
      res.status(401).json({ error: 'Código de administrador inválido.' });
      return;
    }
    const db = getDb();
    let admin = db
      .prepare(`SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' AND u.status = 'active' LIMIT 1`)
      .get() as { id: string } | undefined;

    if (!admin) {
      const id = crypto.randomUUID();
      const { hash, salt } = hashPassword(crypto.randomBytes(24).toString('hex'));
      db.prepare(`INSERT INTO users (id, email, password_hash, password_salt, role_id, status, email_verified) VALUES (?, 'admin@invittastudio.local', ?, ?, 'role_super_admin', 'active', 1)`).run(id, hash, salt);
      db.prepare(`INSERT INTO user_profiles (user_id, full_name) VALUES (?, 'Administrador Principal')`).run(id);
      db.prepare(`INSERT INTO subscriptions (id, user_id, plan_id, status) VALUES (?, ?, 'plan_pro', 'active')`).run(crypto.randomUUID(), id);
      admin = { id };
    }

    const token = signSessionToken({ userId: admin.id, roleSlug: 'super_admin' });
    setSessionCookie(res, token);
    res.json({ token, user: loadUserWithPlan(admin.id) });
  });

  router.post('/auth/register', rateLimit('register', 20, 15 * 60 * 1000), (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      fullName: z.string().min(2).max(120),
      password: z.string().min(8).max(128),
      phone: z.string().max(40).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Verifique os dados: e-mail válido e palavra-passe com 8+ caracteres.' });
      return;
    }

    const db = getDb();
    const emailClean = parsed.data.email.trim().toLowerCase();
    const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(emailClean);
    if (existing) {
      res.status(409).json({ error: 'Já existe uma conta registada com este e-mail.' });
      return;
    }

    const userId = crypto.randomUUID();
    const { hash, salt } = hashPassword(parsed.data.password);
    const verificationToken = crypto.randomBytes(20).toString('hex');

    const regTx = db.transaction(() => {
      db.prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, role_id, status, email_verified, verification_token)
         VALUES (?, ?, ?, ?, 'role_client', 'active', 0, ?)`
      ).run(userId, emailClean, hash, salt, verificationToken);

      db.prepare(
        `INSERT INTO user_profiles (user_id, full_name, phone, whatsapp) VALUES (?, ?, ?, ?)`
      ).run(userId, parsed.data.fullName.trim(), parsed.data.phone || '', parsed.data.phone || '');

      db.prepare(
        `INSERT INTO subscriptions (id, user_id, plan_id, status) VALUES (?, ?, 'plan_free', 'active')`
      ).run(crypto.randomUUID(), userId);

      db.prepare(
        `INSERT INTO notifications (id, user_id, title, body) VALUES (?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        userId,
        'Bem-vindo à INVITTA STUDIO',
        'A sua conta foi criada com sucesso. Comece pelo Assistente Inteligente para criar o seu primeiro convite cinematográfico.'
      );
    });
    regTx();

    const token = signSessionToken({ userId, roleSlug: 'client' });
    setSessionCookie(res, token);
    logActivity(userId, 'user_register', 'user', userId, { email: emailClean }, req.ip);

    res.status(201).json({
      token,
      user: loadUserWithPlan(userId),
      verificationCodePreview: verificationToken.slice(0, 8),
    });
  });

  router.post('/auth/login', rateLimit('login', 30, 15 * 60 * 1000), (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      password: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Indique o e-mail e a palavra-passe.' });
      return;
    }

    const db = getDb();
    const emailClean = parsed.data.email.trim().toLowerCase();
    const user = db
      .prepare(
        `SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.email = ? AND u.status != 'deleted'`
      )
      .get(emailClean) as Record<string, unknown> | undefined;

    if (!user) {
      res.status(401).json({ error: 'Credenciais inválidas.' });
      return;
    }

    if (user.status === 'blocked') {
      res.status(403).json({ error: 'Esta conta encontra-se suspensa. Contacte o suporte.' });
      return;
    }

    if (user.locked_until && new Date(String(user.locked_until)).getTime() > Date.now()) {
      res.status(429).json({ error: 'Conta temporariamente bloqueada por tentativas excessivas. Tente mais tarde.' });
      return;
    }

    const ok = verifyPassword(parsed.data.password, String(user.password_hash), String(user.password_salt));
    if (!ok) {
      const attempts = Number(user.failed_login_attempts || 0) + 1;
      const lockUntil = attempts >= 5 ? new Date(Date.now() + 10 * 60 * 1000).toISOString() : null;
      db.prepare(`UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?`).run(attempts, lockUntil, user.id);
      res.status(401).json({ error: 'Credenciais inválidas.' });
      return;
    }

    db.prepare(`UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?`).run(user.id);
    const token = signSessionToken({ userId: String(user.id), roleSlug: String(user.role_slug) });
    setSessionCookie(res, token);
    logActivity(String(user.id), 'user_login', 'user', String(user.id), {}, req.ip);

    res.json({ token, user: loadUserWithPlan(String(user.id)) });
  });

  router.post('/auth/logout', (req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    const profile = loadUserWithPlan(req.authUser!.id);
    if (!profile) {
      res.status(404).json({ error: 'Utilizador não encontrado.' });
      return;
    }
    const db = getDb();
    const notifications = db
      .prepare(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 15`)
      .all(req.authUser!.id);
    res.json({ user: profile, notifications });
  });

  router.patch('/auth/profile', requireAuth, (req, res) => {
    const schema = z.object({
      fullName: z.string().min(2).max(120),
      phone: z.string().max(40).optional(),
      whatsapp: z.string().max(40).optional(),
      companyName: z.string().max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados do perfil inválidos.' });
      return;
    }

    const db = getDb();
    db.prepare(
      `UPDATE user_profiles SET full_name = ?, phone = ?, whatsapp = ?, company_name = ?, updated_at = datetime('now') WHERE user_id = ?`
    ).run(
      parsed.data.fullName.trim(),
      parsed.data.phone || '',
      parsed.data.whatsapp || '',
      parsed.data.companyName || '',
      req.authUser!.id
    );
    logActivity(req.authUser!.id, 'profile_updated', 'user', req.authUser!.id);
    res.json({ user: loadUserWithPlan(req.authUser!.id) });
  });

  router.post('/auth/change-password', requireAuth, (req, res) => {
    const schema = z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'A nova palavra-passe deve ter pelo menos 8 caracteres.' });
      return;
    }
    const db = getDb();
    const user = db.prepare(`SELECT password_hash, password_salt FROM users WHERE id = ?`).get(req.authUser!.id) as {
      password_hash: string;
      password_salt: string;
    };
    if (!verifyPassword(parsed.data.currentPassword, user.password_hash, user.password_salt)) {
      res.status(400).json({ error: 'Palavra-passe actual incorrecta.' });
      return;
    }
    const { hash, salt } = hashPassword(parsed.data.newPassword);
    db.prepare(`UPDATE users SET password_hash = ?, password_salt = ?, updated_at = datetime('now') WHERE id = ?`).run(hash, salt, req.authUser!.id);
    logActivity(req.authUser!.id, 'password_changed', 'user', req.authUser!.id);
    res.json({ ok: true });
  });

  router.post('/auth/verify-email', requireAuth, (req, res) => {
    const db = getDb();
    db.prepare(`UPDATE users SET email_verified = 1, verification_token = NULL, updated_at = datetime('now') WHERE id = ?`).run(req.authUser!.id);
    res.json({ user: loadUserWithPlan(req.authUser!.id) });
  });

  router.post('/auth/recover-password', rateLimit('recover', 10, 15 * 60 * 1000), (req, res) => {
    const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Indique um e-mail válido.' });
      return;
    }
    const db = getDb();
    const user = db.prepare(`SELECT id FROM users WHERE email = ?`).get(parsed.data.email.trim().toLowerCase()) as
      | { id: string }
      | undefined;
    if (user) {
      const token = crypto.randomBytes(16).toString('hex');
      const expires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      db.prepare(`UPDATE users SET reset_token = ?, reset_token_expires_at = ? WHERE id = ?`).run(token, expires, user.id);
    }
    res.json({ ok: true, message: 'Se o e-mail existir, enviámos instruções de recuperação.' });
  });

  router.get('/auth/export-data', requireAuth, (req, res) => {
    const db = getDb();
    const uid = req.authUser!.id;
    const data = {
      exportedAt: new Date().toISOString(),
      account: loadUserWithPlan(uid),
      projects: db.prepare(`SELECT id, title, slug, category_slug, status, created_at FROM invitation_projects WHERE user_id = ?`).all(uid),
      guests: db.prepare(`SELECT full_name, email, phone, status, created_at FROM guests WHERE user_id = ?`).all(uid),
      payments: db.prepare(`SELECT id, amount, currency, method, status, created_at FROM payments WHERE user_id = ?`).all(uid),
    };
    res.setHeader('Content-Disposition', 'attachment; filename="invitta-dados-pessoais.json"');
    res.json(data);
  });

  router.delete('/auth/delete-account', requireAuth, (req, res) => {
    const db = getDb();
    const uid = req.authUser!.id;
    db.prepare(`UPDATE users SET status = 'deleted', email = ?, updated_at = datetime('now') WHERE id = ?`).run(`deleted_${uid}@invitta.local`, uid);
    db.prepare(`UPDATE invitations SET is_active = 0 WHERE user_id = ?`).run(uid);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // ========================
  // PUBLIC CATALOG & INVITES
  // ========================

  router.get('/public/settings', (_req, res) => {
    const cached = kvCache.get('public_settings');
    if (cached) {
      res.json(cached);
      return;
    }
    const db = getDb();
    const rows = db.prepare(`SELECT setting_key, setting_value FROM system_settings`).all() as Array<{
      setting_key: string;
      setting_value: string;
    }>;
    const settings: Record<string, string> = {};
    for (const r of rows) settings[r.setting_key] = r.setting_value;
    kvCache.set('public_settings', settings, 60);
    res.json(settings);
  });

  router.get('/public/plans', (_req, res) => {
    const db = getDb();
    const plans = db.prepare(`SELECT * FROM plans WHERE is_active = 1 ORDER BY sort_order ASC`).all();
    res.json({ plans });
  });

  router.get('/public/categories', (_req, res) => {
    const db = getDb();
    const categories = db.prepare(`SELECT * FROM template_categories WHERE is_active = 1 ORDER BY sort_order ASC`).all();
    res.json({ categories });
  });

  router.get('/public/presets', (_req, res) => {
    const db = getDb();
    const presets = db.prepare(`SELECT * FROM animation_presets WHERE is_active = 1`).all();
    res.json({ presets });
  });

  router.get('/public/templates', (req, res) => {
    const db = getDb();
    const { category, opening, tier } = req.query as Record<string, string>;
    let sql = `
      SELECT t.*, c.slug AS category_slug, c.name AS category_name
      FROM invitation_templates t
      JOIN template_categories c ON c.id = t.category_id
      WHERE t.is_active = 1 AND t.is_personal = 0
    `;
    const params: unknown[] = [];
    if (category && category !== 'all') {
      sql += ` AND c.slug = ?`;
      params.push(category);
    }
    if (opening && opening !== 'all') {
      sql += ` AND t.opening_type = ?`;
      params.push(opening);
    }
    if (tier === 'free') {
      sql += ` AND t.is_premium = 0`;
    } else if (tier === 'premium') {
      sql += ` AND t.is_premium = 1`;
    }
    sql += ` ORDER BY t.is_premium ASC, t.created_at DESC`;
    const templates = db.prepare(sql).all(...params);
    res.json({ templates });
  });

  router.get('/public/qrcode', async (req, res) => {
    const text = String(req.query.text || '').slice(0, 500);
    if (!text) {
      res.status(400).json({ error: 'Parâmetro text em falta.' });
      return;
    }
    try {
      const svg = await QRCode.toString(text, { type: 'svg', margin: 1, color: { dark: '#111111', light: '#FFFFFF' } });
      res.json({ svg });
    } catch {
      res.status(500).json({ error: 'Erro ao gerar QR Code.' });
    }
  });

  router.get('/public/invitations/:slug', rateLimit('invite_unlock', 60, 10 * 60 * 1000), (req, res) => {
    const slug = sanitizeSlug(req.params.slug);
    const db = getDb();
    const inv = db
      .prepare(`SELECT * FROM invitations WHERE slug = ? AND is_active = 1`)
      .get(slug) as Record<string, unknown> | undefined;

    if (!inv) {
      res.status(404).json({ error: 'Convite não encontrado ou despublicado.' });
      return;
    }

    if (inv.visibility === 'private') {
      res.status(403).json({ error: 'Este convite é privado.' });
      return;
    }

    if (inv.visibility === 'password') {
      const headerPass = req.headers['x-invite-password'];
      const provided = typeof headerPass === 'string' ? headerPass : String(req.query.password || '');
      const hashParts = String(inv.access_password_hash || '').split(':');
      if (!provided || hashParts.length !== 2 || !verifyPassword(provided, hashParts[0], hashParts[1])) {
        res.status(401).json({
          error: 'password_required',
          title: inv.title,
          category_slug: inv.category_slug,
        });
        return;
      }
    }

    const inviteCodeQuery = String(req.query.c || '').trim().slice(0, 40);
    let guestPass: { guestName: string; inviteCode: string; status: string } | null = null;
    if (inviteCodeQuery) {
      const matchedGuest = db
        .prepare(
          `SELECT full_name, invite_code, status FROM guests WHERE project_id = ? AND UPPER(invite_code) = UPPER(?) LIMIT 1`
        )
        .get(inv.project_id, inviteCodeQuery) as
        | { full_name: string; invite_code: string; status: string }
        | undefined;
      if (matchedGuest) {
        guestPass = {
          guestName: matchedGuest.full_name,
          inviteCode: matchedGuest.invite_code,
          status: matchedGuest.status,
        };
      }
    }

    db.prepare(`UPDATE invitations SET view_count = view_count + 1 WHERE id = ?`).run(inv.id);

    const parsedDoc = JSON.parse(String(inv.published_json)) as Record<string, unknown>;
    if (String(inv.user_id || '') !== 'user_showcase') {
      const ownerProfile = loadUserWithPlan(String(inv.user_id));
      parsedDoc.showWatermark = !isPaidPlan(ownerProfile?.plan as Record<string, unknown> | undefined);
    }

    res.json({
      id: inv.id,
      slug: inv.slug,
      title: inv.title,
      category_slug: inv.category_slug,
      og_title: inv.og_title,
      og_description: inv.og_description,
      view_count: Number(inv.view_count) + 1,
      published_at: inv.published_at,
      guestPass,
      document: parsedDoc,
    });
  });

  router.post('/public/invitations/:slug/rsvp', rateLimit('rsvp_submit', 20, 10 * 60 * 1000), (req, res) => {
    const slug = sanitizeSlug(req.params.slug);
    const schema = z.object({
      guestName: z.string().min(2).max(120),
      guestEmail: z.string().email().optional().or(z.literal('')),
      guestPhone: z.string().max(40).optional(),
      attendance: z.enum(['confirmed', 'declined', 'maybe']),
      companionsCount: z.number().int().min(0).max(20).default(0),
      dietaryNotes: z.string().max(300).optional(),
      message: z.string().max(600).optional(),
      inviteCode: z.string().max(40).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Preencha o seu nome e seleccione a confirmação.' });
      return;
    }

    const db = getDb();
    const inv = db
      .prepare(`SELECT id, project_id, user_id, title, visibility, access_password_hash FROM invitations WHERE slug = ? AND is_active = 1`)
      .get(slug) as
      | {
          id: string;
          project_id: string;
          user_id: string;
          title: string;
          visibility: string;
          access_password_hash: string | null;
        }
      | undefined;

    if (!inv) {
      res.status(404).json({ error: 'Convite não encontrado.' });
      return;
    }

    if (inv.visibility === 'private') {
      res.status(403).json({ error: 'Este convite é privado e não aceita confirmações públicas.' });
      return;
    }

    if (inv.visibility === 'password') {
      const headerPass = req.headers['x-invite-password'];
      const provided = typeof headerPass === 'string' ? headerPass : '';
      const hashParts = String(inv.access_password_hash || '').split(':');
      if (!provided || hashParts.length !== 2 || !verifyPassword(provided, hashParts[0], hashParts[1])) {
        res.status(401).json({ error: 'Palavra-passe do convite necessária para confirmar presença.' });
        return;
      }
    }

    const rsvpId = crypto.randomUUID();
    const ipHash = crypto.createHash('sha256').update(req.ip || 'anon').digest('hex').slice(0, 16);

    db.prepare(
      `INSERT INTO rsvp_responses (id, invitation_id, project_id, guest_name, guest_email, guest_phone, attendance, companions_count, dietary_notes, message, ip_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      rsvpId,
      inv.id,
      inv.project_id,
      parsed.data.guestName.trim(),
      parsed.data.guestEmail || null,
      parsed.data.guestPhone || null,
      parsed.data.attendance,
      parsed.data.companionsCount,
      parsed.data.dietaryNotes || null,
      parsed.data.message || null,
      ipHash
    );

    const statusLabel =
      parsed.data.attendance === 'confirmed'
        ? 'Confirmado'
        : parsed.data.attendance === 'declined'
          ? 'Recusado'
          : 'Pendente';

    // Sync with guest list if matching invite code, name, or email exists
    const cleanCode = parsed.data.inviteCode?.trim() || '';
    const existingGuestByCode = cleanCode
      ? (db
          .prepare(`SELECT id FROM guests WHERE project_id = ? AND UPPER(invite_code) = UPPER(?) LIMIT 1`)
          .get(inv.project_id, cleanCode) as { id: string } | undefined)
      : undefined;

    const existingGuest =
      existingGuestByCode ||
      (db
        .prepare(`SELECT id FROM guests WHERE project_id = ? AND (LOWER(full_name) = LOWER(?) OR (email IS NOT NULL AND email != '' AND LOWER(email) = LOWER(?))) LIMIT 1`)
        .get(inv.project_id, parsed.data.guestName.trim(), parsed.data.guestEmail || '') as { id: string } | undefined);

    if (existingGuest) {
      db.prepare(`UPDATE guests SET status = ?, max_companions = ?, updated_at = datetime('now') WHERE id = ?`).run(
        statusLabel,
        parsed.data.companionsCount,
        existingGuest.id
      );
    } else {
      db.prepare(
        `INSERT INTO guests (id, project_id, user_id, full_name, email, phone, max_companions, invite_code, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        inv.project_id,
        inv.user_id,
        parsed.data.guestName.trim(),
        parsed.data.guestEmail || null,
        parsed.data.guestPhone || null,
        parsed.data.companionsCount,
        crypto.randomBytes(4).toString('hex').toUpperCase(),
        statusLabel,
        parsed.data.message || null
      );
    }

    db.prepare(
      `INSERT INTO notifications (id, user_id, title, body) VALUES (?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      inv.user_id,
      `Nova resposta RSVP em "${inv.title}"`,
      `${parsed.data.guestName.trim()} respondeu: ${statusLabel} (${parsed.data.companionsCount} acompanhante(s)).`
    );

    res.status(201).json({ ok: true, id: rsvpId, status: statusLabel });
  });

  // ========================
  // PROJECTS & VISUAL EDITOR
  // ========================

  router.get('/projects', requireAuth, (req, res) => {
    const db = getDb();
    const projects = db
      .prepare(
        `SELECT p.*,
                COALESCE(i.view_count, 0) AS view_count,
                i.published_at,
                (SELECT COUNT(*) FROM rsvp_responses r WHERE r.project_id = p.id AND r.attendance = 'confirmed') AS confirmed_count,
                (SELECT COUNT(*) FROM rsvp_responses r WHERE r.project_id = p.id) AS total_rsvp
         FROM invitation_projects p
         LEFT JOIN invitations i ON i.project_id = p.id
         WHERE p.user_id = ?
         ORDER BY p.updated_at DESC`
      )
      .all(req.authUser!.id);
    res.json({ projects });
  });

  router.post('/projects', requireAuth, (req, res) => {
    const schema = z.object({
      title: z.string().min(2).max(150),
      categorySlug: z.string().min(2),
      templateId: z.string().optional(),
      slug: z.string().optional(),
      document: InvitationDocumentSchema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Estrutura do convite inválida.', details: parsed.error.flatten() });
      return;
    }

    const profile = loadUserWithPlan(req.authUser!.id);
    const maxInvites = Number(profile?.plan?.max_invitations || 2);
    const currentCount = Number(profile?.usage?.total_projects || 0);
    if (req.authUser!.roleSlug === 'client' && currentCount >= maxInvites) {
      res.status(403).json({
        error: `O seu plano actual permite até ${maxInvites} convite(s). Actualize o seu plano para criar mais.`,
      });
      return;
    }

    const db = getDb();
    const doc = parsed.data.document;
    doc.showWatermark = !isPaidPlan(profile?.plan as Record<string, unknown> | undefined);

    let baseSlug = sanitizeSlug(parsed.data.slug || parsed.data.title) || `convite-${Date.now()}`;
    const clash = db.prepare(`SELECT id FROM invitation_projects WHERE slug = ?`).get(baseSlug);
    if (clash) {
      baseSlug = `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const projectId = crypto.randomUUID();
    db.transaction(() => {
      db.prepare(
        `INSERT INTO invitation_projects (id, user_id, template_id, category_slug, title, slug, status, visibility, draft_json)
         VALUES (?, ?, ?, ?, ?, ?, 'draft', 'public', ?)`
      ).run(projectId, req.authUser!.id, parsed.data.templateId || null, parsed.data.categorySlug, parsed.data.title.trim(), baseSlug, JSON.stringify(doc));

      const insertSec = db.prepare(
        `INSERT INTO invitation_sections (id, project_id, section_type, title, sort_order, is_visible, animation_json, content_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      doc.sections.forEach((sec, idx) => {
        insertSec.run(
          `${projectId}_${sec.id}`,
          projectId,
          sec.type,
          sec.title,
          idx,
          sec.visible ? 1 : 0,
          JSON.stringify(sec.animation),
          JSON.stringify(sec)
        );
      });
    })();

    logActivity(req.authUser!.id, 'project_created', 'project', projectId, { title: parsed.data.title });
    const created = db.prepare(`SELECT * FROM invitation_projects WHERE id = ?`).get(projectId);
    res.status(201).json({ project: created });
  });

  router.get('/projects/:id', requireAuth, (req, res) => {
    const db = getDb();
    const project = db
      .prepare(`SELECT * FROM invitation_projects WHERE id = ? AND user_id = ?`)
      .get(req.params.id, req.authUser!.id) as Record<string, unknown> | undefined;
    if (!project) {
      res.status(404).json({ error: 'Projecto não encontrado.' });
      return;
    }
    const profile = loadUserWithPlan(req.authUser!.id);
    try {
      const draftDoc = JSON.parse(String(project.draft_json)) as Record<string, unknown>;
      draftDoc.showWatermark = !isPaidPlan(profile?.plan as Record<string, unknown> | undefined);
      project.draft_json = JSON.stringify(draftDoc);
    } catch {
      // keep raw draft_json
    }
    res.json({ project });
  });

  router.put('/projects/:id', requireAuth, (req, res) => {
    const schema = z.object({
      title: z.string().min(1).max(150),
      slug: z.string().min(2).max(80).optional(),
      document: InvitationDocumentSchema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados do editor inválidos.' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare(`SELECT id, slug, version FROM invitation_projects WHERE id = ? AND user_id = ?`)
      .get(req.params.id, req.authUser!.id) as { id: string; slug: string; version: number } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Projecto não encontrado.' });
      return;
    }

    let nextSlug = existing.slug;
    if (parsed.data.slug) {
      const candidate = sanitizeSlug(parsed.data.slug);
      if (candidate && candidate !== existing.slug) {
        const conflict = db
          .prepare(`SELECT id FROM invitation_projects WHERE slug = ? AND id != ?`)
          .get(candidate, existing.id);
        if (conflict) {
          res.status(409).json({ error: 'Este endereço personalizado já está em uso.' });
          return;
        }
        nextSlug = candidate;
      }
    }

    const profile = loadUserWithPlan(req.authUser!.id);
    const doc = parsed.data.document;
    doc.showWatermark = !isPaidPlan(profile?.plan as Record<string, unknown> | undefined);

    db.transaction(() => {
      db.prepare(
        `UPDATE invitation_projects
         SET title = ?, slug = ?, draft_json = ?, version = version + 1, last_autosaved_at = datetime('now'), updated_at = datetime('now')
         WHERE id = ?`
      ).run(parsed.data.title.trim(), nextSlug, JSON.stringify(doc), existing.id);

      db.prepare(`DELETE FROM invitation_sections WHERE project_id = ?`).run(existing.id);
      const insertSec = db.prepare(
        `INSERT INTO invitation_sections (id, project_id, section_type, title, sort_order, is_visible, animation_json, content_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      doc.sections.forEach((sec, idx) => {
        insertSec.run(
          `${existing.id}_${sec.id}_${idx}`,
          existing.id,
          sec.type,
          sec.title,
          idx,
          sec.visible ? 1 : 0,
          JSON.stringify(sec.animation),
          JSON.stringify(sec)
        );
      });
    })();

    const updated = db.prepare(`SELECT * FROM invitation_projects WHERE id = ?`).get(existing.id);
    res.json({ project: updated });
  });

  router.post('/projects/:id/duplicate', requireAuth, (req, res) => {
    const db = getDb();
    const src = db
      .prepare(`SELECT * FROM invitation_projects WHERE id = ? AND user_id = ?`)
      .get(req.params.id, req.authUser!.id) as Record<string, unknown> | undefined;
    if (!src) {
      res.status(404).json({ error: 'Projecto não encontrado.' });
      return;
    }
    const newId = crypto.randomUUID();
    const newSlug = `${String(src.slug)}-${crypto.randomBytes(2).toString('hex')}`;
    db.prepare(
      `INSERT INTO invitation_projects (id, user_id, template_id, category_slug, title, slug, status, visibility, draft_json)
       VALUES (?, ?, ?, ?, ?, ?, 'draft', 'public', ?)`
    ).run(newId, req.authUser!.id, src.template_id, src.category_slug, `${String(src.title)} (Cópia)`, newSlug, src.draft_json);

    const created = db.prepare(`SELECT * FROM invitation_projects WHERE id = ?`).get(newId);
    res.status(201).json({ project: created });
  });

  router.post('/projects/:id/save-template', requireAuth, (req, res) => {
    const db = getDb();
    const src = db
      .prepare(`SELECT * FROM invitation_projects WHERE id = ? AND user_id = ?`)
      .get(req.params.id, req.authUser!.id) as Record<string, unknown> | undefined;
    if (!src) {
      res.status(404).json({ error: 'Projecto não encontrado.' });
      return;
    }
    const doc = JSON.parse(String(src.draft_json));
    const tplId = `tpl_user_${crypto.randomBytes(4).toString('hex')}`;
    db.prepare(
      `INSERT INTO invitation_templates (id, slug, category_id, name, description, style_tag, palette_json, opening_type, is_premium, is_active, created_by, is_personal, schema_json, preview_accent)
       VALUES (?, ?, ?, ?, ?, 'Pessoal', ?, ?, 0, 1, ?, 1, ?, ?)`
    ).run(
      tplId,
      tplId,
      `cat_${String(src.category_slug)}`,
      `${String(src.title)} — Modelo`,
      'Modelo pessoal guardado a partir do editor visual.',
      JSON.stringify(doc.theme),
      doc.opening?.type || 'double-doors',
      req.authUser!.id,
      String(src.draft_json),
      doc.theme?.accent || '#C6A769'
    );
    res.status(201).json({ ok: true, templateId: tplId });
  });

  router.post('/projects/:id/publish', requireAuth, (req, res) => {
    const schema = z.object({
      slug: z.string().min(2).max(80).optional(),
      visibility: z.enum(['public', 'private', 'password']).default('public'),
      password: z.string().max(64).optional(),
      ogTitle: z.string().max(120).optional(),
      ogDescription: z.string().max(240).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Configuração de publicação inválida.' });
      return;
    }

    const db = getDb();
    const proj = db
      .prepare(`SELECT * FROM invitation_projects WHERE id = ? AND user_id = ?`)
      .get(req.params.id, req.authUser!.id) as Record<string, unknown> | undefined;

    if (!proj) {
      res.status(404).json({ error: 'Projecto não encontrado.' });
      return;
    }

    const targetSlug = sanitizeSlug(parsed.data.slug || String(proj.slug));
    if (!targetSlug) {
      res.status(400).json({ error: 'Endereço inválido.' });
      return;
    }

    const slugConflict = db
      .prepare(`SELECT id FROM invitations WHERE slug = ? AND project_id != ?`)
      .get(targetSlug, proj.id);
    if (slugConflict) {
      res.status(409).json({ error: 'Este link exclusivo já pertence a outro convite.' });
      return;
    }

    let passwordHash: string | null = null;
    if (parsed.data.visibility === 'password') {
      if (!parsed.data.password || parsed.data.password.length < 3) {
        res.status(400).json({ error: 'Defina uma palavra-passe com pelo menos 3 caracteres.' });
        return;
      }
      const { hash, salt } = hashPassword(parsed.data.password);
      passwordHash = `${hash}:${salt}`;
    }

    const profile = loadUserWithPlan(req.authUser!.id);
    const doc = JSON.parse(String(proj.draft_json));
    doc.showWatermark = !isPaidPlan(profile?.plan as Record<string, unknown> | undefined);
    const serialized = JSON.stringify(doc);

    const ogTitle = parsed.data.ogTitle || String(proj.title);
    const ogDesc = parsed.data.ogDescription || `${String(doc.subtitle || 'Convite Digital Cinematográfico — INVITTA STUDIO')}`;

    db.transaction(() => {
      db.prepare(
        `UPDATE invitation_projects SET slug = ?, status = 'published', visibility = ?, access_password_hash = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(targetSlug, parsed.data.visibility, passwordHash, proj.id);

      const existingInv = db.prepare(`SELECT id FROM invitations WHERE project_id = ?`).get(proj.id) as { id: string } | undefined;
      if (existingInv) {
        db.prepare(
          `UPDATE invitations
           SET slug = ?, title = ?, published_json = ?, published_version = published_version + 1,
               og_title = ?, og_description = ?, visibility = ?, access_password_hash = ?, is_active = 1, updated_at = datetime('now')
           WHERE id = ?`
        ).run(targetSlug, proj.title, serialized, ogTitle, ogDesc, parsed.data.visibility, passwordHash, existingInv.id);
      } else {
        db.prepare(
          `INSERT INTO invitations (id, project_id, user_id, slug, title, category_slug, published_json, og_title, og_description, visibility, access_password_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(crypto.randomUUID(), proj.id, req.authUser!.id, targetSlug, proj.title, proj.category_slug, serialized, ogTitle, ogDesc, parsed.data.visibility, passwordHash);
      }
    })();

    kvCache.del(`inv:${targetSlug}`);
    logActivity(req.authUser!.id, 'project_published', 'invitation', String(proj.id), { slug: targetSlug });

    const updated = db.prepare(`SELECT * FROM invitation_projects WHERE id = ?`).get(proj.id);
    res.json({ project: updated, publicPath: `/i/${targetSlug}` });
  });

  router.post('/projects/:id/share-pass', requireAuth, async (req, res) => {
    const schema = z.object({
      guestName: z.string().trim().min(2, 'Indique o nome do convidado (mínimo 2 caracteres).').max(120),
      origin: z.string().max(240).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Nome do convidado inválido.' });
      return;
    }

    const db = getDb();
    const proj = db
      .prepare(`SELECT id, user_id, title, slug, status FROM invitation_projects WHERE id = ? AND user_id = ?`)
      .get(req.params.id, req.authUser!.id) as
      | { id: string; user_id: string; title: string; slug: string; status: string }
      | undefined;

    if (!proj) {
      res.status(404).json({ error: 'Convite não encontrado.' });
      return;
    }
    if (proj.status !== 'published') {
      res.status(400).json({ error: 'Publique o convite antes de gerar o QR Code e partilhar.' });
      return;
    }

    const cleanName = parsed.data.guestName.replace(/\s+/g, ' ').trim();
    let guestRow = db
      .prepare(
        `SELECT id, full_name, invite_code, status FROM guests WHERE project_id = ? AND user_id = ? AND LOWER(TRIM(full_name)) = LOWER(?) LIMIT 1`
      )
      .get(proj.id, req.authUser!.id, cleanName) as
      | { id: string; full_name: string; invite_code: string; status: string }
      | undefined;

    if (!guestRow) {
      const id = crypto.randomUUID();
      const inviteCode = `INV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      db.prepare(
        `INSERT INTO guests (id, project_id, user_id, full_name, group_label, max_companions, invite_code, status)
         VALUES (?, ?, ?, ?, 'Partilha QR', 1, ?, 'Convidado')`
      ).run(id, proj.id, req.authUser!.id, cleanName, inviteCode);
      guestRow = { id, full_name: cleanName, invite_code: inviteCode, status: 'Convidado' };
    }

    let safeOrigin = '';
    if (parsed.data.origin) {
      try {
        const parsedOrigin = new URL(parsed.data.origin);
        if (parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:') {
          safeOrigin = parsedOrigin.origin;
        }
      } catch {
        // Fallback below
      }
    }
    if (!safeOrigin) {
      const protoHeader = req.headers['x-forwarded-proto'];
      const proto = typeof protoHeader === 'string' && protoHeader ? protoHeader.split(',')[0].trim() : req.protocol;
      const host = req.get('host');
      safeOrigin = host ? `${proto}://${host}` : (process.env.APP_URL || '').replace(/\/+$/, '');
    }

    const sharePath = `/i/${encodeURIComponent(proj.slug)}?convidado=${encodeURIComponent(
      guestRow.full_name,
    )}&c=${encodeURIComponent(guestRow.invite_code)}`;
    const shareUrl = safeOrigin ? `${safeOrigin}${sharePath}` : sharePath;
    const qrDataUrl = await QRCode.toDataURL(shareUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#111111', light: '#FFFFFF' },
    });

    res.json({
      guest: {
        id: guestRow.id,
        fullName: guestRow.full_name,
        inviteCode: guestRow.invite_code,
        status: guestRow.status,
      },
      sharePath,
      shareUrl,
      qrText: shareUrl,
      qrDataUrl,
    });
  });

  router.post('/projects/:id/unpublish', requireAuth, (req, res) => {
    const db = getDb();
    const proj = db
      .prepare(`SELECT id, slug FROM invitation_projects WHERE id = ? AND user_id = ?`)
      .get(req.params.id, req.authUser!.id) as { id: string; slug: string } | undefined;
    if (!proj) {
      res.status(404).json({ error: 'Projecto não encontrado.' });
      return;
    }
    db.prepare(`UPDATE invitation_projects SET status = 'unpublished', updated_at = datetime('now') WHERE id = ?`).run(proj.id);
    db.prepare(`UPDATE invitations SET is_active = 0, updated_at = datetime('now') WHERE project_id = ?`).run(proj.id);
    kvCache.del(`inv:${proj.slug}`);
    res.json({ ok: true });
  });

  router.delete('/projects/:id', requireAuth, (req, res) => {
    const db = getDb();
    const proj = db
      .prepare(`SELECT id, slug FROM invitation_projects WHERE id = ? AND user_id = ?`)
      .get(req.params.id, req.authUser!.id) as { id: string; slug: string } | undefined;
    if (!proj) {
      res.status(404).json({ error: 'Projecto não encontrado.' });
      return;
    }
    db.prepare(`DELETE FROM invitation_projects WHERE id = ?`).run(proj.id);
    kvCache.del(`inv:${proj.slug}`);
    logActivity(req.authUser!.id, 'project_deleted', 'project', proj.id);
    res.json({ ok: true });
  });

  // ========================
  // R2 MEDIA LIBRARY
  // ========================

  router.get('/media', requireAuth, (req, res) => {
    const db = getDb();
    const items = db
      .prepare(`SELECT * FROM invitation_media WHERE user_id = ? ORDER BY created_at DESC`)
      .all(req.authUser!.id);
    res.json({ items });
  });

  router.post('/media/upload', requireAuth, uploadMiddleware.single('file'), (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Nenhum ficheiro enviado.' });
      return;
    }

    const mimeRule = ALLOWED_UPLOAD_MIME[file.mimetype];
    const ext = path.extname(file.originalname).toLowerCase();
    if (!mimeRule || !mimeRule.ext.includes(ext)) {
      res.status(400).json({ error: 'Tipo ou extensão de ficheiro não permitido.' });
      return;
    }
    if (!verifyUploadMagicBytes(file.buffer, file.mimetype)) {
      res.status(400).json({ error: 'O conteúdo real do ficheiro não corresponde ao formato declarado.' });
      return;
    }

    const db = getDb();
    const projectId = typeof req.body?.projectId === 'string' && req.body.projectId ? req.body.projectId : null;
    if (projectId) {
      const ownsProject = db
        .prepare(`SELECT id FROM invitation_projects WHERE id = ? AND user_id = ?`)
        .get(projectId, req.authUser!.id);
      if (!ownsProject) {
        res.status(403).json({ error: 'Projecto não autorizado para este carregamento.' });
        return;
      }
    }

    const profile = loadUserWithPlan(req.authUser!.id);
    const maxFileBytes = Number(profile?.plan?.max_file_size_mb || 5) * 1024 * 1024;
    const maxStorageBytes = Number(profile?.plan?.max_storage_mb || 50) * 1024 * 1024;
    const currentBytes = Number(profile?.usage?.storage_bytes || 0);

    if (file.size > maxFileBytes) {
      res.status(413).json({ error: `O ficheiro excede o limite de ${profile?.plan?.max_file_size_mb || 5} MB do seu plano.` });
      return;
    }
    if (currentBytes + file.size > maxStorageBytes) {
      res.status(413).json({ error: 'Espaço de armazenamento do plano esgotado.' });
      return;
    }

    const prefixMap: Record<string, string> = {
      image: 'media/images',
      video: 'media/videos',
      audio: 'media/audio',
      proof: 'system',
    };
    const prefix = prefixMap[mimeRule.kind];
    const uniqueName = `${crypto.randomUUID()}${ext}`;
    const r2Key = `${prefix}/${uniqueName}`;
    const destPath = resolveSafeR2Path(r2Key);
    if (!destPath) {
      res.status(400).json({ error: 'Destino de armazenamento inválido.' });
      return;
    }

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, file.buffer);

    const mediaId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO invitation_media (id, user_id, project_id, bucket_prefix, r2_key, file_name, mime_type, file_size, media_kind, is_public)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(mediaId, req.authUser!.id, projectId, prefix, r2Key, file.originalname, file.mimetype, file.size, mimeRule.kind, mimeRule.kind === 'proof' ? 0 : 1);

    const record = db.prepare(`SELECT * FROM invitation_media WHERE id = ?`).get(mediaId);
    res.status(201).json({ item: record, url: `/r2/${r2Key}` });
  });

  router.delete('/media/:id', requireAuth, (req, res) => {
    const db = getDb();
    const item = db
      .prepare(`SELECT * FROM invitation_media WHERE id = ? AND user_id = ?`)
      .get(req.params.id, req.authUser!.id) as { id: string; r2_key: string } | undefined;
    if (!item) {
      res.status(404).json({ error: 'Ficheiro não encontrado.' });
      return;
    }
    const target = resolveSafeR2Path(item.r2_key);
    if (target && fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
    db.prepare(`DELETE FROM invitation_media WHERE id = ?`).run(item.id);
    res.json({ ok: true });
  });

  // ========================
  // GUESTS & RSVP
  // ========================

  router.get('/guests', requireAuth, (req, res) => {
    const db = getDb();
    const projectId = req.query.projectId as string | undefined;
    const rows = projectId
      ? db
          .prepare(`SELECT g.*, p.title AS project_title, p.slug AS project_slug FROM guests g JOIN invitation_projects p ON p.id = g.project_id WHERE g.user_id = ? AND g.project_id = ? ORDER BY g.created_at DESC`)
          .all(req.authUser!.id, projectId)
      : db
          .prepare(`SELECT g.*, p.title AS project_title, p.slug AS project_slug FROM guests g JOIN invitation_projects p ON p.id = g.project_id WHERE g.user_id = ? ORDER BY g.created_at DESC`)
          .all(req.authUser!.id);
    res.json({ guests: rows });
  });

  router.post('/guests', requireAuth, (req, res) => {
    const schema = z.object({
      projectId: z.string().min(1),
      fullName: z.string().min(2).max(120),
      email: z.string().email().optional().or(z.literal('')),
      phone: z.string().max(40).optional(),
      groupLabel: z.string().max(60).default('Geral'),
      maxCompanions: z.number().int().min(0).max(20).default(1),
      notes: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados do convidado inválidos.' });
      return;
    }
    const db = getDb();
    const owns = db.prepare(`SELECT id FROM invitation_projects WHERE id = ? AND user_id = ?`).get(parsed.data.projectId, req.authUser!.id);
    if (!owns) {
      res.status(403).json({ error: 'Projecto não autorizado.' });
      return;
    }
    const id = crypto.randomUUID();
    const code = crypto.randomBytes(4).toString('hex').toUpperCase();
    db.prepare(
      `INSERT INTO guests (id, project_id, user_id, full_name, email, phone, group_label, max_companions, invite_code, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Convidado', ?)`
    ).run(id, parsed.data.projectId, req.authUser!.id, parsed.data.fullName.trim(), parsed.data.email || null, parsed.data.phone || null, parsed.data.groupLabel, parsed.data.maxCompanions, code, parsed.data.notes || null);
    const created = db.prepare(`SELECT * FROM guests WHERE id = ?`).get(id);
    res.status(201).json({ guest: created });
  });

  router.patch('/guests/:id', requireAuth, (req, res) => {
    const schema = z.object({
      status: z.enum(['Convidado', 'Confirmado', 'Recusado', 'Pendente']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Estado inválido.' });
      return;
    }
    const db = getDb();
    const updated = db
      .prepare(`UPDATE guests SET status = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`)
      .run(parsed.data.status, req.params.id, req.authUser!.id);
    if (updated.changes === 0) {
      res.status(404).json({ error: 'Convidado não encontrado.' });
      return;
    }
    res.json({ ok: true });
  });

  router.delete('/guests/:id', requireAuth, (req, res) => {
    const db = getDb();
    db.prepare(`DELETE FROM guests WHERE id = ? AND user_id = ?`).run(req.params.id, req.authUser!.id);
    res.json({ ok: true });
  });

  router.post('/guests/validate-qr', requireAuth, rateLimit('guest_qr_validate', 40, 5 * 60 * 1000), (req, res) => {
    const schema = z.object({
      qrInput: z.string().trim().min(2).max(500),
      projectId: z.string().optional(),
      markCheckedIn: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ valid: false, error: 'Leitura QR inválida.' });
      return;
    }

    const db = getDb();
    const raw = parsed.data.qrInput.trim();
    let extractedCode: string | null = null;
    let extractedGuestName: string | null = null;

    try {
      const parsedUrl =
        raw.startsWith('http://') || raw.startsWith('https://')
          ? new URL(raw)
          : raw.startsWith('/')
            ? new URL(raw, 'http://localhost')
            : null;
      if (parsedUrl) {
        const cParam = parsedUrl.searchParams.get('c')?.trim();
        if (cParam) extractedCode = cParam.toUpperCase();
        const nameParam = parsedUrl.searchParams.get('convidado')?.trim();
        if (nameParam) extractedGuestName = nameParam;
      }
    } catch {
      // Fallback to regex extraction below
    }

    if (!extractedCode) {
      const codeMatch = raw.match(/\b(INV-[A-F0-9]{6,12}|[A-F0-9]{8})\b/i);
      extractedCode = codeMatch ? codeMatch[1].toUpperCase() : null;
    }

    const isPrivileged = ['super_admin', 'admin', 'ticket_operator'].includes(req.authUser!.roleSlug);
    const ownerClause = isPrivileged ? '1=1' : 'p.user_id = ?';
    const baseParams: unknown[] = isPrivileged ? [] : [req.authUser!.id];

    let sql = `SELECT g.id, g.full_name, g.invite_code, g.status, g.max_companions, g.project_id, p.title AS project_title
               FROM guests g
               JOIN invitation_projects p ON p.id = g.project_id
               WHERE ${ownerClause}`;

    if (parsed.data.projectId) {
      sql += ` AND g.project_id = ?`;
      baseParams.push(parsed.data.projectId);
    }

    let matches: Array<{
      id: string;
      full_name: string;
      invite_code: string;
      status: string;
      max_companions: number;
      project_id: string;
      project_title: string;
    }> = [];

    if (extractedCode) {
      matches = db.prepare(`${sql} AND UPPER(g.invite_code) = ?`).all(...baseParams, extractedCode) as typeof matches;
    }

    if (matches.length === 0) {
      const cleanName = extractedGuestName || raw.replace(/\s*\([^)]*\)\s*$/, '').trim();
      matches = db
        .prepare(`${sql} AND LOWER(TRIM(g.full_name)) = LOWER(?)`)
        .all(...baseParams, cleanName) as typeof matches;
    }

    if (matches.length === 0) {
      res.status(404).json({ valid: false, error: 'Passe QR de convidado não encontrado.' });
      return;
    }

    if (matches.length > 1) {
      res.status(409).json({ valid: false, error: 'Existem vários convidados com esse nome. Leia o QR Code completo ou indique o código.' });
      return;
    }

    const guest = matches[0];
    let finalStatus = guest.status;
    if (parsed.data.markCheckedIn) {
      if (guest.status === 'Convidado' || guest.status === 'Pendente') {
        db.prepare(`UPDATE guests SET status = 'Confirmado', checked_in_at = COALESCE(checked_in_at, datetime('now')), updated_at = datetime('now') WHERE id = ?`).run(guest.id);
        finalStatus = 'Confirmado';
      } else {
        db.prepare(`UPDATE guests SET checked_in_at = COALESCE(checked_in_at, datetime('now')), updated_at = datetime('now') WHERE id = ?`).run(guest.id);
      }
      db.prepare(
        `INSERT INTO guest_qr_scans (id, guest_id, project_id, operator_user_id, scanned_payload, result)
         VALUES (?, ?, ?, ?, ?, 'accepted')`
      ).run(crypto.randomUUID(), guest.id, guest.project_id, req.authUser!.id, raw.slice(0, 400));
    }

    res.json({
      valid: true,
      guest: {
        id: guest.id,
        fullName: guest.full_name,
        inviteCode: guest.invite_code,
        status: finalStatus,
        maxCompanions: guest.max_companions,
        projectId: guest.project_id,
        projectTitle: guest.project_title,
      },
    });
  });

  router.get('/rsvp', requireAuth, (req, res) => {
    const db = getDb();
    const responses = db
      .prepare(
        `SELECT r.*, p.title AS project_title, p.slug AS project_slug
         FROM rsvp_responses r
         JOIN invitation_projects p ON p.id = r.project_id
         WHERE p.user_id = ?
         ORDER BY r.created_at DESC`
      )
      .all(req.authUser!.id);
    res.json({ responses });
  });

  // ========================
  // DIGITAL TICKETS & QR SCANNER
  // ========================

  router.get('/events', requireAuth, (req, res) => {
    const db = getDb();
    const events = db
      .prepare(
        `SELECT e.*,
          (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id) AS total_tickets,
          (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id AND t.status = 'used') AS validated_tickets
         FROM events e WHERE e.user_id = ? ORDER BY e.created_at DESC`
      )
      .all(req.authUser!.id) as Array<Record<string, unknown>>;

    const withCategories = events.map((ev) => ({
      ...ev,
      categories: db.prepare(`SELECT * FROM ticket_categories WHERE event_id = ?`).all(ev.id),
    }));
    res.json({ events: withCategories });
  });

  router.post('/events', requireAuth, (req, res) => {
    const schema = z.object({
      title: z.string().min(2).max(150),
      organizerName: z.string().min(2).max(120),
      venueName: z.string().min(2).max(120),
      venueAddress: z.string().min(2).max(200),
      eventDate: z.string().min(4),
      capacity: z.number().int().min(1).max(100000).default(200),
      vipPrice: z.number().int().min(0).default(1500000),
      normalPrice: z.number().int().min(0).default(500000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados do evento inválidos.' });
      return;
    }

    const db = getDb();
    const eventId = crypto.randomUUID();
    db.transaction(() => {
      db.prepare(
        `INSERT INTO events (id, user_id, title, organizer_name, venue_name, venue_address, event_date, capacity)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(eventId, req.authUser!.id, parsed.data.title.trim(), parsed.data.organizerName.trim(), parsed.data.venueName.trim(), parsed.data.venueAddress.trim(), parsed.data.eventDate, parsed.data.capacity);

      db.prepare(
        `INSERT INTO ticket_categories (id, event_id, name, tier, price, currency, quota, perks)
         VALUES (?, ?, 'Ingresso Normal', 'Normal', ?, 'AOA', ?, 'Acesso geral ao evento')`
      ).run(crypto.randomUUID(), eventId, parsed.data.normalPrice, Math.ceil(parsed.data.capacity * 0.7));

      db.prepare(
        `INSERT INTO ticket_categories (id, event_id, name, tier, price, currency, quota, perks)
         VALUES (?, ?, 'Ingresso VIP', 'VIP', ?, 'AOA', ?, 'Acesso prioritário e área reservada')`
      ).run(crypto.randomUUID(), eventId, parsed.data.vipPrice, Math.floor(parsed.data.capacity * 0.3));
    })();

    logActivity(req.authUser!.id, 'event_created', 'event', eventId, { title: parsed.data.title });
    res.status(201).json({ eventId });
  });

  router.get('/events/:id/tickets', requireAuth, (req, res) => {
    const db = getDb();
    const ev = db.prepare(`SELECT * FROM events WHERE id = ? AND user_id = ?`).get(req.params.id, req.authUser!.id);
    if (!ev) {
      res.status(404).json({ error: 'Evento não encontrado.' });
      return;
    }
    const tickets = db
      .prepare(
        `SELECT t.*, tc.name AS category_name, tc.tier, q.raw_code
         FROM tickets t
         JOIN ticket_categories tc ON tc.id = t.category_id
         JOIN qr_tokens q ON q.ticket_id = t.id
         WHERE t.event_id = ?
         ORDER BY t.created_at DESC`
      )
      .all(req.params.id);

    const scans = db
      .prepare(
        `SELECT s.*, t.ticket_number, t.participant_name
         FROM ticket_scans s
         JOIN tickets t ON t.id = s.ticket_id
         WHERE s.event_id = ?
         ORDER BY s.scanned_at DESC LIMIT 50`
      )
      .all(req.params.id);

    res.json({ event: ev, tickets, scans });
  });

  router.post('/events/:id/tickets', requireAuth, (req, res) => {
    const schema = z.object({
      categoryId: z.string().min(1),
      participantName: z.string().min(2).max(120),
      participantEmail: z.string().email().optional().or(z.literal('')),
      participantPhone: z.string().max(40).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados do ingresso inválidos.' });
      return;
    }

    const db = getDb();
    const ev = db.prepare(`SELECT * FROM events WHERE id = ? AND user_id = ?`).get(req.params.id, req.authUser!.id) as Record<string, unknown> | undefined;
    if (!ev) {
      res.status(404).json({ error: 'Evento não encontrado.' });
      return;
    }

    const cat = db.prepare(`SELECT * FROM ticket_categories WHERE id = ? AND event_id = ?`).get(parsed.data.categoryId, req.params.id) as {
      id: string;
      quota: number;
      issued_count: number;
      tier: string;
    } | undefined;
    if (!cat) {
      res.status(404).json({ error: 'Categoria de ingresso inválida.' });
      return;
    }

    const ticketId = crypto.randomUUID();
    const rawCode = `INV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const tokenHash = crypto.createHash('sha256').update(rawCode).digest('hex');

    const issueTx = db.transaction(() => {
      const countRow = db.prepare(`SELECT COUNT(*) AS c FROM tickets WHERE event_id = ?`).get(req.params.id) as { c: number };
      const seq = String(countRow.c + 1).padStart(4, '0');
      const prefix = cat.tier === 'VIP' ? 'VIP' : 'NRM';
      const ticketNumber = `${prefix}-${seq}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      db.prepare(
        `INSERT INTO tickets (id, event_id, category_id, user_id, ticket_number, participant_name, participant_email, participant_phone)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(ticketId, req.params.id, cat.id, req.authUser!.id, ticketNumber, parsed.data.participantName.trim(), parsed.data.participantEmail || null, parsed.data.participantPhone || null);

      db.prepare(`INSERT INTO qr_tokens (id, ticket_id, token_hash, raw_code) VALUES (?, ?, ?, ?)`).run(
        crypto.randomUUID(),
        ticketId,
        tokenHash,
        rawCode
      );

      db.prepare(`UPDATE ticket_categories SET issued_count = issued_count + 1 WHERE id = ?`).run(cat.id);
      return ticketNumber;
    });

    const ticketNumber = issueTx();
    res.status(201).json({ ticketId, ticketNumber, rawCode });
  });

  router.get('/public/tickets/:code', (req, res) => {
    const db = getDb();
    const code = String(req.params.code).trim();
    const ticket = db
      .prepare(
        `SELECT t.id, t.ticket_number, t.participant_name, t.status, t.used_at, t.created_at,
                tc.name AS category_name, tc.tier, tc.perks,
                e.title AS event_title, e.organizer_name, e.venue_name, e.venue_address, e.event_date,
                q.raw_code
         FROM qr_tokens q
         JOIN tickets t ON t.id = q.ticket_id
         JOIN ticket_categories tc ON tc.id = t.category_id
         JOIN events e ON e.id = t.event_id
         WHERE q.raw_code = ? OR t.ticket_number = ?`
      )
      .get(code, code);
    if (!ticket) {
      res.status(404).json({ error: 'Ingresso não encontrado.' });
      return;
    }
    res.json({ ticket });
  });

  // Server-side transactional QR validation (blocks simultaneous reuse across devices)
  router.post('/tickets/validate', requireAuth, rateLimit('ticket_scan', 120, 60 * 1000), (req, res) => {
    const schema = z.object({
      code: z.string().min(3).max(120),
      eventId: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Código QR inválido.' });
      return;
    }

    const db = getDb();
    const inputCode = parsed.data.code.trim();
    const tokenHash = crypto.createHash('sha256').update(inputCode).digest('hex');

    const validateTx = db.transaction((): { status: number; body: Record<string, unknown> } => {
      const row = db
        .prepare(
          `SELECT t.id, t.event_id, t.user_id, t.ticket_number, t.participant_name, t.status, t.used_at,
                  tc.name AS category_name, tc.tier, e.title AS event_title
           FROM tickets t
           JOIN qr_tokens q ON q.ticket_id = t.id
           JOIN ticket_categories tc ON tc.id = t.category_id
           JOIN events e ON e.id = t.event_id
           WHERE q.token_hash = ? OR q.raw_code = ? OR t.ticket_number = ?`
        )
        .get(tokenHash, inputCode, inputCode) as Record<string, unknown> | undefined;

      if (!row) {
        return { status: 404, body: { valid: false, result: 'invalid', message: 'Código QR não reconhecido no sistema.' } };
      }

      if (parsed.data.eventId && row.event_id !== parsed.data.eventId) {
        return { status: 400, body: { valid: false, result: 'invalid', message: 'Este ingresso pertence a outro evento.' } };
      }

      const isAdmin = req.authUser!.roleSlug === 'super_admin' || req.authUser!.roleSlug === 'admin' || req.authUser!.roleSlug === 'ticket_operator';
      if (!isAdmin && row.user_id !== req.authUser!.id) {
        return { status: 403, body: { valid: false, result: 'invalid', message: 'Sem permissão para validar ingressos deste evento.' } };
      }

      if (row.status === 'cancelled') {
        db.prepare(`INSERT INTO ticket_scans (id, ticket_id, event_id, operator_user_id, result, device_info) VALUES (?, ?, ?, ?, 'cancelled', ?)`).run(
          crypto.randomUUID(), row.id, row.event_id, req.authUser!.id, req.headers['user-agent'] || 'web'
        );
        return { status: 409, body: { valid: false, result: 'cancelled', ticket: row, message: 'Ingresso cancelado.' } };
      }

      // Atomic compare-and-set prevents simultaneous check-in race conditions
      const updateRes = db
        .prepare(`UPDATE tickets SET status = 'used', used_at = datetime('now'), validated_by = ? WHERE id = ? AND status = 'valid'`)
        .run(req.authUser!.id, row.id);

      if (updateRes.changes === 0) {
        db.prepare(`INSERT INTO ticket_scans (id, ticket_id, event_id, operator_user_id, result, device_info) VALUES (?, ?, ?, ?, 'already_used', ?)`).run(
          crypto.randomUUID(), row.id, row.event_id, req.authUser!.id, req.headers['user-agent'] || 'web'
        );
        return {
          status: 409,
          body: {
            valid: false,
            result: 'already_used',
            ticket: row,
            message: `Entrada recusada: ingresso já validado em ${row.used_at || 'registo anterior'}.`,
          },
        };
      }

      db.prepare(`INSERT INTO ticket_scans (id, ticket_id, event_id, operator_user_id, result, device_info) VALUES (?, ?, ?, ?, 'accepted', ?)`).run(
        crypto.randomUUID(), row.id, row.event_id, req.authUser!.id, req.headers['user-agent'] || 'web'
      );

      return {
        status: 200,
        body: {
          valid: true,
          result: 'accepted',
          ticket: { ...row, status: 'used', used_at: new Date().toISOString() },
          message: `Entrada autorizada para ${row.participant_name} (${row.tier}).`,
        },
      };
    });

    const outcome = validateTx.immediate();
    res.status(outcome.status).json(outcome.body);
  });

  // ========================
  // BILLING & PAYMENTS
  // ========================

  router.get('/billing/summary', requireAuth, (req, res) => {
    const db = getDb();
    const profile = loadUserWithPlan(req.authUser!.id);
    const payments = db
      .prepare(
        `SELECT p.*, pl.name AS plan_name,
          (SELECT pp.r2_key FROM payment_proofs pp WHERE pp.payment_id = p.id ORDER BY pp.uploaded_at DESC LIMIT 1) AS proof_r2_key
         FROM payments p
         JOIN plans pl ON pl.id = p.plan_id
         WHERE p.user_id = ?
         ORDER BY p.created_at DESC`
      )
      .all(req.authUser!.id);
    const plans = db.prepare(`SELECT * FROM plans WHERE is_active = 1 ORDER BY sort_order ASC`).all();
    const settingsRows = db
      .prepare(`SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('payment_bank_iban', 'payment_multicaixa_entity')`)
      .all() as Array<{ setting_key: string; setting_value: string }>;
    const settingsMap: Record<string, string> = {};
    for (const r of settingsRows) settingsMap[r.setting_key] = r.setting_value;
    res.json({
      profile,
      payments,
      plans,
      offlinePayment: {
        mode: 'Pagamento Offline',
        iban: settingsMap.payment_bank_iban || '004000004414822210234',
        accountHolder: 'NELOI A.M. CASSUADA',
        express: settingsMap.payment_multicaixa_entity || '942644781',
      },
    });
  });

  router.post('/billing/payments', requireAuth, (req, res) => {
    const schema = z.object({
      planId: z.string().min(1),
      method: z.enum(['bank_transfer', 'multicaixa_express', 'card', 'other']),
      idempotencyKey: z.string().min(8).max(80),
      notes: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Pedido de pagamento inválido.' });
      return;
    }

    const db = getDb();
    const existingIdem = db.prepare(`SELECT * FROM payments WHERE idempotency_key = ?`).get(parsed.data.idempotencyKey);
    if (existingIdem) {
      res.status(200).json({ payment: existingIdem, deduplicated: true });
      return;
    }

    const plan = db.prepare(`SELECT * FROM plans WHERE id = ? AND is_active = 1`).get(parsed.data.planId) as {
      id: string;
      name: string;
      price_monthly: number;
      currency: string;
    } | undefined;
    if (!plan) {
      res.status(404).json({ error: 'Plano não encontrado.' });
      return;
    }

    const paymentId = crypto.randomUUID();
    const refCode = `INV-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    db.prepare(
      `INSERT INTO payments (id, user_id, plan_id, amount, currency, method, reference_code, idempotency_key, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Pendente', ?)`
    ).run(paymentId, req.authUser!.id, plan.id, plan.price_monthly, plan.currency, parsed.data.method, refCode, parsed.data.idempotencyKey, parsed.data.notes || null);

    logActivity(req.authUser!.id, 'payment_created', 'payment', paymentId, { plan: plan.name, amount: plan.price_monthly });
    const created = db.prepare(`SELECT * FROM payments WHERE id = ?`).get(paymentId);
    res.status(201).json({ payment: created });
  });

  router.post('/billing/payments/:id/proof', requireAuth, uploadMiddleware.single('file'), (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Envie o comprovativo em PDF, PNG ou JPG.' });
      return;
    }
    const mimeRule = ALLOWED_UPLOAD_MIME[file.mimetype];
    const ext = path.extname(file.originalname).toLowerCase();
    if (!mimeRule || !mimeRule.ext.includes(ext)) {
      res.status(400).json({ error: 'Formato de comprovativo não suportado.' });
      return;
    }
    if (!verifyUploadMagicBytes(file.buffer, file.mimetype)) {
      res.status(400).json({ error: 'O conteúdo real do comprovativo não corresponde ao formato declarado.' });
      return;
    }

    const db = getDb();
    const payment = db.prepare(`SELECT * FROM payments WHERE id = ? AND user_id = ?`).get(req.params.id, req.authUser!.id) as { id: string } | undefined;
    if (!payment) {
      res.status(404).json({ error: 'Pagamento não encontrado.' });
      return;
    }

    const r2Key = `system/proof_${crypto.randomUUID()}${ext}`;
    const dest = resolveSafeR2Path(r2Key);
    if (!dest) {
      res.status(400).json({ error: 'Caminho inválido.' });
      return;
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, file.buffer);

    db.transaction(() => {
      db.prepare(
        `INSERT INTO payment_proofs (id, payment_id, r2_key, file_name, mime_type, file_size) VALUES (?, ?, ?, ?, ?, ?)`
      ).run(crypto.randomUUID(), payment.id, r2Key, file.originalname, file.mimetype, file.size);

      db.prepare(`UPDATE payments SET status = 'Em análise', updated_at = datetime('now') WHERE id = ? AND status = 'Pendente'`).run(payment.id);
    })();

    res.json({ ok: true, r2Key });
  });

  // ========================
  // DASHBOARD STATS & ACTIVITY
  // ========================

  router.get('/dashboard/overview', requireAuth, (req, res) => {
    const db = getDb();
    const uid = req.authUser!.id;
    const stats = db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM invitation_projects WHERE user_id = ?) AS total_invitations,
          (SELECT COUNT(*) FROM invitation_projects WHERE user_id = ? AND status = 'published') AS published_invitations,
          (SELECT COUNT(*) FROM invitation_projects WHERE user_id = ? AND status = 'draft') AS draft_invitations,
          (SELECT COALESCE(SUM(view_count), 0) FROM invitations WHERE user_id = ?) AS total_views,
          (SELECT COUNT(*) FROM rsvp_responses r JOIN invitation_projects p ON p.id = r.project_id WHERE p.user_id = ? AND r.attendance = 'confirmed') AS confirmed_rsvps,
          (SELECT COUNT(*) FROM tickets WHERE user_id = ?) AS issued_tickets,
          (SELECT COUNT(*) FROM tickets WHERE user_id = ? AND status = 'used') AS validated_tickets,
          (SELECT COALESCE(SUM(file_size), 0) FROM invitation_media WHERE user_id = ?) AS storage_bytes`
      )
      .get(uid, uid, uid, uid, uid, uid, uid, uid);

    const recentLogs = db
      .prepare(`SELECT * FROM activity_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 12`)
      .all(uid);

    res.json({ stats, recentLogs });
  });

  // ========================
  // MASTER ADMIN PANEL
  // ========================

  router.get('/admin/overview', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
    const metrics = db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM users WHERE status != 'deleted' AND id != 'user_showcase') AS total_users,
          (SELECT COUNT(*) FROM invitations WHERE is_active = 1) AS active_invitations,
          (SELECT COUNT(*) FROM invitation_projects) AS total_projects,
          (SELECT COUNT(*) FROM invitation_templates WHERE is_personal = 0) AS total_templates,
          (SELECT COUNT(*) FROM payments WHERE status IN ('Pendente', 'Em análise')) AS pending_payments,
          (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'Aprovado') AS approved_revenue,
          (SELECT COUNT(*) FROM rsvp_responses) AS total_rsvps,
          (SELECT COUNT(*) FROM tickets) AS total_tickets`
      )
      .get();

    const recentAudit = db
      .prepare(
        `SELECT a.*, u.email AS user_email FROM activity_logs a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.created_at DESC LIMIT 30`
      )
      .all();

    res.json({ metrics, recentAudit });
  });

  router.get('/admin/users', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
    const users = db
      .prepare(
        `SELECT u.id, u.email, u.status, u.email_verified, u.created_at, u.last_login_at,
                r.id AS role_id, r.slug AS role_slug, r.name AS role_name,
                p.full_name, p.phone,
                (SELECT pl.name FROM subscriptions s JOIN plans pl ON pl.id = s.plan_id WHERE s.user_id = u.id AND s.status = 'active' ORDER BY s.created_at DESC LIMIT 1) AS plan_name
         FROM users u
         JOIN roles r ON r.id = u.role_id
         LEFT JOIN user_profiles p ON p.user_id = u.id
         WHERE u.status != 'deleted' AND u.id != 'user_showcase'
         ORDER BY u.created_at DESC`
      )
      .all();
    const roles = db.prepare(`SELECT * FROM roles`).all();
    res.json({ users, roles });
  });

  router.patch('/admin/users/:id', requireAuth, requireAdmin, (req, res) => {
    const schema = z.object({
      status: z.enum(['active', 'blocked']).optional(),
      roleId: z.string().min(1).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos.' });
      return;
    }
    const db = getDb();
    const targetUser = db
      .prepare(`SELECT u.id, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND u.status != 'deleted'`)
      .get(req.params.id) as { id: string; role_slug: string } | undefined;
    if (!targetUser) {
      res.status(404).json({ error: 'Utilizador não encontrado.' });
      return;
    }
    if (targetUser.role_slug === 'super_admin' && req.authUser!.roleSlug !== 'super_admin') {
      res.status(403).json({ error: 'Apenas o Super Admin pode alterar contas de Super Admin.' });
      return;
    }
    if (req.params.id === req.authUser!.id && parsed.data.status === 'blocked') {
      res.status(400).json({ error: 'Não pode bloquear a sua própria conta.' });
      return;
    }
    if (parsed.data.roleId) {
      const targetRole = db.prepare(`SELECT id, slug FROM roles WHERE id = ?`).get(parsed.data.roleId) as
        | { id: string; slug: string }
        | undefined;
      if (!targetRole) {
        res.status(400).json({ error: 'Perfil de acesso inválido.' });
        return;
      }
      if (targetRole.slug === 'super_admin' && req.authUser!.roleSlug !== 'super_admin') {
        res.status(403).json({ error: 'Apenas o Super Admin pode atribuir o perfil Super Admin.' });
        return;
      }
      db.prepare(`UPDATE users SET role_id = ?, updated_at = datetime('now') WHERE id = ?`).run(targetRole.id, req.params.id);
    }
    if (parsed.data.status) {
      db.prepare(`UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(parsed.data.status, req.params.id);
    }
    logActivity(req.authUser!.id, 'admin_user_updated', 'user', req.params.id, parsed.data);
    res.json({ ok: true });
  });

  router.delete('/admin/users/:id', requireAuth, requireAdmin, (req, res) => {
    if (req.params.id === req.authUser!.id) {
      res.status(400).json({ error: 'Não pode eliminar a sua própria conta pelo painel admin.' });
      return;
    }
    const db = getDb();
    const targetUser = db
      .prepare(`SELECT u.id, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND u.status != 'deleted'`)
      .get(req.params.id) as { id: string; role_slug: string } | undefined;
    if (!targetUser) {
      res.status(404).json({ error: 'Utilizador não encontrado.' });
      return;
    }
    if (targetUser.role_slug === 'super_admin' && req.authUser!.roleSlug !== 'super_admin') {
      res.status(403).json({ error: 'Apenas o Super Admin pode eliminar contas de Super Admin.' });
      return;
    }
    db.prepare(`UPDATE users SET status = 'deleted', updated_at = datetime('now') WHERE id = ?`).run(req.params.id);
    logActivity(req.authUser!.id, 'admin_user_deleted', 'user', req.params.id);
    res.json({ ok: true });
  });

  router.get('/admin/invitations', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
    const items = db
      .prepare(
        `SELECT p.*, u.email AS owner_email, COALESCE(i.view_count, 0) AS view_count
         FROM invitation_projects p
         JOIN users u ON u.id = p.user_id
         LEFT JOIN invitations i ON i.project_id = p.id
         ORDER BY p.updated_at DESC`
      )
      .all();
    res.json({ invitations: items });
  });

  router.delete('/admin/invitations/:id', requireAuth, requireAdmin, (req, res) => {
    const db = getDb();
    const row = db.prepare(`SELECT slug FROM invitation_projects WHERE id = ?`).get(req.params.id) as { slug: string } | undefined;
    db.prepare(`DELETE FROM invitation_projects WHERE id = ?`).run(req.params.id);
    if (row) kvCache.del(`inv:${row.slug}`);
    logActivity(req.authUser!.id, 'admin_invitation_deleted', 'project', req.params.id);
    res.json({ ok: true });
  });

  router.get('/admin/templates', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
    const templates = db
      .prepare(
        `SELECT t.*, c.name AS category_name, c.slug AS category_slug
         FROM invitation_templates t
         JOIN template_categories c ON c.id = t.category_id
         ORDER BY t.created_at DESC`
      )
      .all();
    res.json({ templates });
  });

  router.post('/admin/templates', requireAuth, requireAdmin, (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(120),
      description: z.string().min(2).max(300),
      categoryId: z.string().min(1),
      styleTag: z.string().min(2).max(60),
      openingType: z.string().min(2),
      isPremium: z.boolean().default(false),
      previewAccent: z.string().default('#C6A769'),
      schemaJson: z.string().min(10),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados do modelo inválidos.' });
      return;
    }
    const db = getDb();
    const id = `tpl_${crypto.randomBytes(4).toString('hex')}`;
    const slug = `${sanitizeSlug(parsed.data.name)}-${crypto.randomBytes(2).toString('hex')}`;
    db.prepare(
      `INSERT INTO invitation_templates (id, slug, category_id, name, description, style_tag, palette_json, opening_type, is_premium, is_active, is_personal, schema_json, preview_accent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`
    ).run(
      id,
      slug,
      parsed.data.categoryId,
      parsed.data.name.trim(),
      parsed.data.description.trim(),
      parsed.data.styleTag.trim(),
      JSON.stringify({ accent: parsed.data.previewAccent }),
      parsed.data.openingType,
      parsed.data.isPremium ? 1 : 0,
      parsed.data.schemaJson,
      parsed.data.previewAccent
    );
    logActivity(req.authUser!.id, 'admin_template_created', 'template', id, { name: parsed.data.name });
    res.status(201).json({ id });
  });

  router.patch('/admin/templates/:id', requireAuth, requireAdmin, (req, res) => {
    const schema = z.object({
      name: z.string().min(2).optional(),
      isPremium: z.boolean().optional(),
      isActive: z.boolean().optional(),
      openingType: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos.' });
      return;
    }
    const db = getDb();
    if (parsed.data.name !== undefined) {
      db.prepare(`UPDATE invitation_templates SET name = ?, updated_at = datetime('now') WHERE id = ?`).run(parsed.data.name, req.params.id);
    }
    if (parsed.data.isPremium !== undefined) {
      db.prepare(`UPDATE invitation_templates SET is_premium = ?, updated_at = datetime('now') WHERE id = ?`).run(parsed.data.isPremium ? 1 : 0, req.params.id);
    }
    if (parsed.data.isActive !== undefined) {
      db.prepare(`UPDATE invitation_templates SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(parsed.data.isActive ? 1 : 0, req.params.id);
    }
    if (parsed.data.openingType !== undefined) {
      db.prepare(`UPDATE invitation_templates SET opening_type = ?, updated_at = datetime('now') WHERE id = ?`).run(parsed.data.openingType, req.params.id);
    }
    res.json({ ok: true });
  });

  router.post('/admin/templates/:id/duplicate', requireAuth, requireAdmin, (req, res) => {
    const db = getDb();
    const tpl = db.prepare(`SELECT * FROM invitation_templates WHERE id = ?`).get(req.params.id) as Record<string, unknown> | undefined;
    if (!tpl) {
      res.status(404).json({ error: 'Modelo não encontrado.' });
      return;
    }
    const id = `tpl_${crypto.randomBytes(4).toString('hex')}`;
    const slug = `${String(tpl.slug)}-${crypto.randomBytes(2).toString('hex')}`;
    db.prepare(
      `INSERT INTO invitation_templates (id, slug, category_id, name, description, style_tag, palette_json, opening_type, is_premium, is_active, is_personal, schema_json, preview_accent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`
    ).run(id, slug, tpl.category_id, `${String(tpl.name)} (Cópia)`, tpl.description, tpl.style_tag, tpl.palette_json, tpl.opening_type, tpl.is_premium, tpl.schema_json, tpl.preview_accent);
    res.status(201).json({ id });
  });

  router.post('/admin/categories', requireAuth, requireAdmin, (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(100),
      description: z.string().min(2).max(240),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados da categoria inválidos.' });
      return;
    }
    const db = getDb();
    const slug = sanitizeSlug(parsed.data.name);
    const id = `cat_${slug}`;
    db.prepare(
      `INSERT INTO template_categories (id, slug, name, description, icon_name, default_fields_json, is_active, sort_order)
       VALUES (?, ?, ?, ?, 'Sparkles', '[]', 1, 99)`
    ).run(id, slug, parsed.data.name.trim(), parsed.data.description.trim());
    res.status(201).json({ id, slug });
  });

  router.patch('/admin/categories/:id', requireAuth, requireAdmin, (req, res) => {
    const parsed = z
      .object({
        isActive: z.boolean().optional(),
        name: z.string().min(2).max(100).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos.' });
      return;
    }
    const db = getDb();
    if (parsed.data.isActive !== undefined) {
      db.prepare(`UPDATE template_categories SET is_active = ? WHERE id = ?`).run(parsed.data.isActive ? 1 : 0, req.params.id);
    }
    if (parsed.data.name) {
      db.prepare(`UPDATE template_categories SET name = ? WHERE id = ?`).run(parsed.data.name.trim(), req.params.id);
    }
    res.json({ ok: true });
  });

  router.patch('/admin/presets/:id', requireAuth, requireAdmin, (req, res) => {
    const parsed = z
      .object({
        minPlanSlug: z.enum(['free', 'essencial', 'premium', 'pro']).optional(),
        isActive: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos.' });
      return;
    }
    const db = getDb();
    if (parsed.data.minPlanSlug) {
      db.prepare(`UPDATE animation_presets SET min_plan_slug = ? WHERE id = ?`).run(parsed.data.minPlanSlug, req.params.id);
    }
    if (parsed.data.isActive !== undefined) {
      db.prepare(`UPDATE animation_presets SET is_active = ? WHERE id = ?`).run(parsed.data.isActive ? 1 : 0, req.params.id);
    }
    res.json({ ok: true });
  });

  router.patch('/admin/plans/:id', requireAuth, requireAdmin, (req, res) => {
    const schema = z.object({
      name: z.string().min(2).optional(),
      priceMonthly: z.number().int().min(0).optional(),
      maxInvitations: z.number().int().min(1).optional(),
      maxStorageMb: z.number().int().min(10).optional(),
      maxFileSizeMb: z.number().int().min(1).optional(),
      removeWatermark: z.boolean().optional(),
      allowTickets: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valores de plano inválidos.' });
      return;
    }
    const db = getDb();
    const d = parsed.data;
    if (d.name !== undefined) db.prepare(`UPDATE plans SET name = ?, updated_at = datetime('now') WHERE id = ?`).run(d.name, req.params.id);
    if (d.priceMonthly !== undefined) db.prepare(`UPDATE plans SET price_monthly = ?, updated_at = datetime('now') WHERE id = ?`).run(d.priceMonthly, req.params.id);
    if (d.maxInvitations !== undefined) db.prepare(`UPDATE plans SET max_invitations = ?, updated_at = datetime('now') WHERE id = ?`).run(d.maxInvitations, req.params.id);
    if (d.maxStorageMb !== undefined) db.prepare(`UPDATE plans SET max_storage_mb = ?, updated_at = datetime('now') WHERE id = ?`).run(d.maxStorageMb, req.params.id);
    if (d.maxFileSizeMb !== undefined) db.prepare(`UPDATE plans SET max_file_size_mb = ?, updated_at = datetime('now') WHERE id = ?`).run(d.maxFileSizeMb, req.params.id);
    if (d.removeWatermark !== undefined) db.prepare(`UPDATE plans SET remove_watermark = ?, updated_at = datetime('now') WHERE id = ?`).run(d.removeWatermark ? 1 : 0, req.params.id);
    if (d.allowTickets !== undefined) db.prepare(`UPDATE plans SET allow_tickets = ?, updated_at = datetime('now') WHERE id = ?`).run(d.allowTickets ? 1 : 0, req.params.id);
    logActivity(req.authUser!.id, 'admin_plan_updated', 'plan', req.params.id, d);
    res.json({ ok: true });
  });

  router.get('/admin/payments', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
    const payments = db
      .prepare(
        `SELECT p.*, u.email AS user_email, pr.full_name AS user_name, pl.name AS plan_name,
                (SELECT pp.r2_key FROM payment_proofs pp WHERE pp.payment_id = p.id ORDER BY pp.uploaded_at DESC LIMIT 1) AS proof_r2_key
         FROM payments p
         JOIN users u ON u.id = p.user_id
         LEFT JOIN user_profiles pr ON pr.user_id = p.user_id
         JOIN plans pl ON pl.id = p.plan_id
         ORDER BY p.created_at DESC`
      )
      .all();
    res.json({ payments });
  });

  // Idempotent payment review & subscription activation
  router.post('/admin/payments/:id/review', requireAuth, requireAdmin, (req, res) => {
    const schema = z.object({
      status: z.enum(['Aprovado', 'Recusado', 'Reembolsado', 'Expirado']),
      notes: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Estado inválido.' });
      return;
    }

    const db = getDb();
    const reviewTx = db.transaction((): { status: number; body: Record<string, unknown> } => {
      const payment = db.prepare(`SELECT * FROM payments WHERE id = ?`).get(req.params.id) as {
        id: string;
        user_id: string;
        plan_id: string;
        status: string;
      } | undefined;

      if (!payment) {
        return { status: 404, body: { error: 'Pagamento não encontrado.' } };
      }

      // Idempotency guard: never activate twice
      if (payment.status === 'Aprovado' && parsed.data.status === 'Aprovado') {
        return { status: 200, body: { ok: true, idempotent: true, message: 'Pagamento já havia sido aprovado anteriormente.' } };
      }

      db.prepare(
        `UPDATE payments SET status = ?, notes = COALESCE(?, notes), reviewed_by = ?, reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(parsed.data.status, parsed.data.notes || null, req.authUser!.id, payment.id);

      if (parsed.data.status === 'Aprovado') {
        const existingSub = db.prepare(`SELECT id FROM subscriptions WHERE payment_id = ?`).get(payment.id);
        if (!existingSub) {
          db.prepare(`UPDATE subscriptions SET status = 'expired', updated_at = datetime('now') WHERE user_id = ? AND status = 'active'`).run(payment.user_id);
          const expires = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
          db.prepare(
            `INSERT INTO subscriptions (id, user_id, plan_id, status, expires_at, payment_id) VALUES (?, ?, ?, 'active', ?, ?)`
          ).run(crypto.randomUUID(), payment.user_id, payment.plan_id, expires, payment.id);
        }
        db.prepare(`INSERT INTO notifications (id, user_id, title, body) VALUES (?, ?, ?, ?)`).run(
          crypto.randomUUID(),
          payment.user_id,
          'Subscrição Activada',
          'O seu pagamento foi aprovado e o novo plano encontra-se activo.'
        );
      }

      logActivity(req.authUser!.id, 'admin_payment_reviewed', 'payment', payment.id, { status: parsed.data.status });
      return { status: 200, body: { ok: true } };
    });

    const outcome = reviewTx.immediate();
    res.status(outcome.status).json(outcome.body);
  });

  router.get('/admin/subscriptions', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
    const subscriptions = db
      .prepare(
        `SELECT s.*, u.email AS user_email, pl.name AS plan_name
         FROM subscriptions s
         JOIN users u ON u.id = s.user_id
         JOIN plans pl ON pl.id = s.plan_id
         ORDER BY s.created_at DESC`
      )
      .all();
    res.json({ subscriptions });
  });

  router.patch('/admin/subscriptions/:id', requireAuth, requireAdmin, (req, res) => {
    const schema = z.object({ status: z.enum(['active', 'suspended', 'expired', 'cancelled']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Estado inválido.' });
      return;
    }
    const db = getDb();
    db.prepare(`UPDATE subscriptions SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(parsed.data.status, req.params.id);
    logActivity(req.authUser!.id, 'admin_subscription_updated', 'subscription', req.params.id, parsed.data);
    res.json({ ok: true });
  });

  router.get('/admin/media', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
    const items = db
      .prepare(
        `SELECT m.*, u.email AS owner_email FROM invitation_media m JOIN users u ON u.id = m.user_id ORDER BY m.created_at DESC LIMIT 100`
      )
      .all();
    res.json({ items });
  });

  router.get('/admin/tickets', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
    const events = db
      .prepare(
        `SELECT e.*, u.email AS owner_email,
          (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id) AS total_tickets,
          (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id AND t.status = 'used') AS validated_tickets
         FROM events e JOIN users u ON u.id = e.user_id ORDER BY e.created_at DESC`
      )
      .all();
    res.json({ events });
  });

  const ALLOWED_SETTING_KEYS = new Set([
    'platform_name',
    'platform_slogan',
    'primary_domain',
    'support_email',
    'whatsapp_contact',
    'currency',
    'language',
    'watermark_text',
    'max_upload_mb_global',
    'storage_retention_days',
    'terms_text',
    'privacy_text',
    'payment_bank_iban',
    'payment_multicaixa_entity',
  ]);

  router.patch('/admin/settings', requireAuth, requireAdmin, (req, res) => {
    const schema = z.record(z.string(), z.string().max(1000));
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Configurações inválidas.' });
      return;
    }
    const invalidKey = Object.keys(parsed.data).find((k) => !ALLOWED_SETTING_KEYS.has(k));
    if (invalidKey) {
      res.status(400).json({ error: `Chave de configuração não permitida: ${invalidKey}` });
      return;
    }
    const db = getDb();
    const upsert = db.prepare(
      `INSERT INTO system_settings (setting_key, setting_value, updated_by, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_by = excluded.updated_by, updated_at = datetime('now')`
    );
    db.transaction(() => {
      for (const [k, v] of Object.entries(parsed.data)) {
        upsert.run(k, v, req.authUser!.id);
      }
    })();
    kvCache.del('public_settings');
    logActivity(req.authUser!.id, 'admin_settings_updated', 'system_settings', 'global');
    res.json({ ok: true });
  });

  return router;
}
