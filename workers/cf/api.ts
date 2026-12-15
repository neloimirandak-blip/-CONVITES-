import QRCode from 'qrcode';
import { z } from 'zod';
import { InvitationDocumentSchema } from '../../src/schemas/invitation.ts';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  bytesToBase64,
  checkRateLimit,
  constantTimeStringEqual,
  escapeHtml,
  extractTokenFromRequest,
  hashPassword,
  randomHex,
  sanitizeSlug,
  sha256Hex,
  signSessionToken,
  utf8ToBase64,
  verifyPassword,
  verifySessionToken,
  verifyUploadMagicBytes,
} from './security.ts';
import type { AuthUser, Env } from './types.ts';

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

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return Response.json(data, {
    status,
    headers: extraHeaders,
  });
}

async function readJson<T = unknown>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

async function qrSvgDataUrl(text: string): Promise<string> {
  const svg = await QRCode.toString(text, {
    type: 'svg',
    margin: 2,
    color: { dark: '#111111', light: '#FFFFFF' },
  });
  return `data:image/svg+xml;base64,${utf8ToBase64(svg)}`;
}

async function loadUserWithPlan(env: Env, userId: string) {
  const user = await env.DB.prepare(
    `SELECT u.id, u.email, u.status, u.email_verified, u.created_at,
            r.slug AS role_slug, r.name AS role_name,
            p.full_name, p.phone, p.whatsapp, p.company_name, p.preferred_language
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id = ? AND u.status != 'deleted'`,
  )
    .bind(userId)
    .first<Record<string, unknown>>();

  if (!user) return null;

  const sub = await env.DB.prepare(
    `SELECT s.id AS subscription_id, s.status AS subscription_status, s.started_at, s.expires_at,
            pl.*
     FROM subscriptions s
     JOIN plans pl ON pl.id = s.plan_id
     WHERE s.user_id = ? AND s.status = 'active'
     ORDER BY s.created_at DESC LIMIT 1`,
  )
    .bind(userId)
    .first<Record<string, unknown>>();

  const fallbackPlan = await env.DB.prepare(`SELECT * FROM plans WHERE slug = 'free' LIMIT 1`).first<Record<string, unknown>>();
  const activePlan = sub || fallbackPlan || {};

  const usage = await env.DB.prepare(
    `SELECT
      (SELECT COUNT(*) FROM invitation_projects WHERE user_id = ?) AS total_projects,
      (SELECT COUNT(*) FROM invitation_projects WHERE user_id = ? AND status = 'published') AS published_projects,
      (SELECT COALESCE(SUM(file_size), 0) FROM invitation_media WHERE user_id = ?) AS storage_bytes`,
  )
    .bind(userId, userId, userId)
    .first<{ total_projects: number; published_projects: number; storage_bytes: number }>();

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
    usage: usage || { total_projects: 0, published_projects: 0, storage_bytes: 0 },
  };
}

function isPaidPlan(plan?: Record<string, unknown> | null): boolean {
  if (!plan) return false;
  if (Boolean(plan.remove_watermark)) return true;
  if (Number(plan.price_monthly || 0) > 0) return true;
  const slug = String(plan.slug || 'free').toLowerCase();
  return slug !== 'free' && slug !== '';
}

async function logActivity(
  env: Env,
  userId: string | null,
  action: string,
  entityType: string,
  entityId: string | null,
  details: unknown = {},
  ip?: string | null,
): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO activity_logs (id, user_id, action, entity_type, entity_id, details_json, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(crypto.randomUUID(), userId, action, entityType, entityId, JSON.stringify(details), ip || null)
      .run();
  } catch {
    // non-fatal audit log write
  }
}

export async function authenticateRequest(
  request: Request,
  env: Env,
  enforceCsrf = true,
): Promise<{ user?: AuthUser; errorResponse?: Response }> {
  const token = extractTokenFromRequest(request);
  if (!token) {
    return { errorResponse: json({ error: 'Sessão necessária. Inicie sessão para continuar.' }, 401) };
  }
  const payload = await verifySessionToken(env, token);
  if (!payload) {
    return { errorResponse: json({ error: 'Sessão inválida ou expirada.' }, 401) };
  }

  const hasBearer = Boolean(request.headers.get('authorization')?.startsWith('Bearer '));
  if (enforceCsrf && !hasBearer && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
    const origin = request.headers.get('origin');
    const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
    const requestedWith = request.headers.get('x-requested-with');
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host && requestedWith !== 'InvittaStudio') {
          return { errorResponse: json({ error: 'Origem não autorizada.' }, 403) };
        }
      } catch {
        return { errorResponse: json({ error: 'Origem inválida.' }, 403) };
      }
    } else if (requestedWith !== 'InvittaStudio') {
      return { errorResponse: json({ error: 'Cabeçalho de segurança em falta.' }, 403) };
    }
  }

  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.status, r.slug AS role_slug, r.name AS role_name, COALESCE(p.full_name, u.email) AS full_name
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id = ? AND u.status = 'active'`,
  )
    .bind(payload.userId)
    .first<{ id: string; email: string; status: string; role_slug: string; role_name: string; full_name: string }>();

  if (!row) {
    return { errorResponse: json({ error: 'Conta inactiva ou inexistente.' }, 401) };
  }

  return {
    user: {
      id: row.id,
      email: row.email,
      roleSlug: row.role_slug,
      roleName: row.role_name,
      fullName: row.full_name,
      status: row.status,
    },
  };
}

function isAdminUser(user?: AuthUser): boolean {
  return Boolean(user && (user.roleSlug === 'super_admin' || user.roleSlug === 'admin'));
}

export async function handleApiRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const p = url.pathname;
  const m = request.method;
  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for');

  if (p === '/api/health' && m === 'GET') {
    const tableRow = await env.DB.prepare(
      `SELECT COUNT(*) AS tables FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' AND name NOT LIKE 'sqlite_%'`,
    ).first<{ tables: number }>();
    const tplRow = await env.DB.prepare(`SELECT COUNT(*) AS templates FROM invitation_templates WHERE is_personal = 0`).first<{
      templates: number;
    }>();
    return json({
      ok: true,
      database: 'connected',
      engine: 'cloudflare-d1',
      tables: Number(tableRow?.tables || 0),
      templates: Number(tplRow?.templates || 0),
    });
  }

  // ========================
  // AUTHENTICATION & ACCOUNT
  // ========================

  if (p === '/api/auth/bootstrap-status' && m === 'GET') {
    const superAdmin = await env.DB.prepare(
      `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' AND u.status = 'active' LIMIT 1`,
    ).first();
    return json({
      hasSuperAdmin: Boolean(superAdmin),
      hasEnvPasscode: Boolean(env.ADMIN_PASSCODE && env.ADMIN_PASSCODE.length > 0),
    });
  }

  if (p === '/api/auth/claim-admin' && m === 'POST') {
    if (!(await checkRateLimit(env.DB, 'claim_admin', request, 10, 15 * 60 * 1000))) {
      return json({ error: 'Demasiados pedidos. Tente novamente dentro de instantes.' }, 429);
    }
    const body = await readJson(request);
    const parsed = z
      .object({
        email: z.string().email(),
        fullName: z.string().min(2).max(120),
        password: z.string().min(8).max(128),
      })
      .safeParse(body);
    if (!parsed.success) {
      return json({ error: 'Dados inválidos. A palavra-passe deve ter pelo menos 8 caracteres.' }, 400);
    }

    const existingAdmin = await env.DB.prepare(
      `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' AND u.status = 'active' LIMIT 1`,
    ).first();
    if (existingAdmin) {
      return json({ error: 'O administrador principal já foi configurado.' }, 409);
    }

    const emailClean = parsed.data.email.trim().toLowerCase();
    const emailTaken = await env.DB.prepare(`SELECT id FROM users WHERE email = ?`).bind(emailClean).first();
    if (emailTaken) {
      return json({ error: 'Este e-mail já está registado.' }, 409);
    }

    const userId = crypto.randomUUID();
    const { hash, salt } = await hashPassword(parsed.data.password);

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, role_id, status, email_verified)
         VALUES (?, ?, ?, ?, 'role_super_admin', 'active', 1)`,
      ).bind(userId, emailClean, hash, salt),
      env.DB.prepare(
        `INSERT INTO user_profiles (user_id, full_name, company_name) VALUES (?, ?, 'INVITTA STUDIO')`,
      ).bind(userId, parsed.data.fullName.trim()),
      env.DB.prepare(
        `INSERT INTO subscriptions (id, user_id, plan_id, status) VALUES (?, ?, 'plan_pro', 'active')`,
      ).bind(crypto.randomUUID(), userId),
    ]);

    const token = await signSessionToken(env, { userId, roleSlug: 'super_admin' });
    await logActivity(env, userId, 'claim_super_admin', 'user', userId, { email: emailClean }, ip);
    return json(
      { token, user: await loadUserWithPlan(env, userId) },
      201,
      { 'Set-Cookie': buildSessionCookieHeader(token) },
    );
  }

  if (p === '/api/auth/admin-passcode-login' && m === 'POST') {
    if (!(await checkRateLimit(env.DB, 'admin_pass', request, 10, 15 * 60 * 1000))) {
      return json({ error: 'Demasiados pedidos. Tente novamente dentro de instantes.' }, 429);
    }
    if (!env.ADMIN_PASSCODE) {
      return json({ error: 'ADMIN_PASSCODE não está definido no ambiente.' }, 400);
    }
    const parsed = z.object({ passcode: z.string().min(1).max(256) }).safeParse(await readJson(request));
    if (!parsed.success) {
      return json({ error: 'Indique o código de administrador.' }, 400);
    }
    if (!(await constantTimeStringEqual(parsed.data.passcode, env.ADMIN_PASSCODE))) {
      return json({ error: 'Código de administrador inválido.' }, 401);
    }

    let admin = await env.DB.prepare(
      `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' AND u.status = 'active' LIMIT 1`,
    ).first<{ id: string }>();

    if (!admin) {
      const id = crypto.randomUUID();
      const { hash, salt } = await hashPassword(randomHex(24));
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO users (id, email, password_hash, password_salt, role_id, status, email_verified) VALUES (?, 'admin@invittastudio.local', ?, ?, 'role_super_admin', 'active', 1)`,
        ).bind(id, hash, salt),
        env.DB.prepare(`INSERT INTO user_profiles (user_id, full_name) VALUES (?, 'Administrador Principal')`).bind(id),
        env.DB.prepare(`INSERT INTO subscriptions (id, user_id, plan_id, status) VALUES (?, ?, 'plan_pro', 'active')`).bind(
          crypto.randomUUID(),
          id,
        ),
      ]);
      admin = { id };
    }

    const token = await signSessionToken(env, { userId: admin.id, roleSlug: 'super_admin' });
    return json(
      { token, user: await loadUserWithPlan(env, admin.id) },
      200,
      { 'Set-Cookie': buildSessionCookieHeader(token) },
    );
  }

  if (p === '/api/auth/register' && m === 'POST') {
    if (!(await checkRateLimit(env.DB, 'register', request, 20, 15 * 60 * 1000))) {
      return json({ error: 'Demasiados pedidos. Tente novamente dentro de instantes.' }, 429);
    }
    const parsed = z
      .object({
        email: z.string().email(),
        fullName: z.string().min(2).max(120),
        password: z.string().min(8).max(128),
        phone: z.string().max(40).optional(),
      })
      .safeParse(await readJson(request));
    if (!parsed.success) {
      return json({ error: 'Verifique os dados: e-mail válido e palavra-passe com 8+ caracteres.' }, 400);
    }

    const emailClean = parsed.data.email.trim().toLowerCase();
    const existing = await env.DB.prepare(`SELECT id FROM users WHERE email = ?`).bind(emailClean).first();
    if (existing) {
      return json({ error: 'Já existe uma conta registada com este e-mail.' }, 409);
    }

    const userId = crypto.randomUUID();
    const { hash, salt } = await hashPassword(parsed.data.password);
    const verificationToken = randomHex(20);

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, role_id, status, email_verified, verification_token)
         VALUES (?, ?, ?, ?, 'role_client', 'active', 0, ?)`,
      ).bind(userId, emailClean, hash, salt, verificationToken),
      env.DB.prepare(`INSERT INTO user_profiles (user_id, full_name, phone, whatsapp) VALUES (?, ?, ?, ?)`).bind(
        userId,
        parsed.data.fullName.trim(),
        parsed.data.phone || '',
        parsed.data.phone || '',
      ),
      env.DB.prepare(`INSERT INTO subscriptions (id, user_id, plan_id, status) VALUES (?, ?, 'plan_free', 'active')`).bind(
        crypto.randomUUID(),
        userId,
      ),
      env.DB.prepare(`INSERT INTO notifications (id, user_id, title, body) VALUES (?, ?, ?, ?)`).bind(
        crypto.randomUUID(),
        userId,
        'Bem-vindo à INVITTA STUDIO',
        'A sua conta foi criada com sucesso. Comece pelo Assistente Inteligente para criar o seu primeiro convite cinematográfico.',
      ),
    ]);

    const token = await signSessionToken(env, { userId, roleSlug: 'client' });
    await logActivity(env, userId, 'user_register', 'user', userId, { email: emailClean }, ip);
    return json(
      {
        token,
        user: await loadUserWithPlan(env, userId),
        verificationCodePreview: verificationToken.slice(0, 8),
      },
      201,
      { 'Set-Cookie': buildSessionCookieHeader(token) },
    );
  }

  if (p === '/api/auth/login' && m === 'POST') {
    if (!(await checkRateLimit(env.DB, 'login', request, 30, 15 * 60 * 1000))) {
      return json({ error: 'Demasiados pedidos. Tente novamente dentro de instantes.' }, 429);
    }
    const parsed = z
      .object({
        email: z.string().email(),
        password: z.string().min(1),
      })
      .safeParse(await readJson(request));
    if (!parsed.success) {
      return json({ error: 'Indique o e-mail e a palavra-passe.' }, 400);
    }

    const emailClean = parsed.data.email.trim().toLowerCase();
    const user = await env.DB.prepare(
      `SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.email = ? AND u.status != 'deleted'`,
    )
      .bind(emailClean)
      .first<Record<string, unknown>>();

    if (!user) {
      return json({ error: 'Credenciais inválidas.' }, 401);
    }
    if (user.status === 'blocked') {
      return json({ error: 'Esta conta encontra-se suspensa. Contacte o suporte.' }, 403);
    }
    if (user.locked_until && new Date(String(user.locked_until)).getTime() > Date.now()) {
      return json({ error: 'Conta temporariamente bloqueada por tentativas excessivas. Tente mais tarde.' }, 429);
    }

    const ok = await verifyPassword(parsed.data.password, String(user.password_hash), String(user.password_salt));
    if (!ok) {
      const attempts = Number(user.failed_login_attempts || 0) + 1;
      const lockUntil = attempts >= 5 ? new Date(Date.now() + 10 * 60 * 1000).toISOString() : null;
      await env.DB.prepare(`UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?`)
        .bind(attempts, lockUntil, user.id)
        .run();
      return json({ error: 'Credenciais inválidas.' }, 401);
    }

    await env.DB.prepare(`UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?`)
      .bind(user.id)
      .run();

    const token = await signSessionToken(env, { userId: String(user.id), roleSlug: String(user.role_slug) });
    await logActivity(env, String(user.id), 'user_login', 'user', String(user.id), {}, ip);
    return json(
      { token, user: await loadUserWithPlan(env, String(user.id)) },
      200,
      { 'Set-Cookie': buildSessionCookieHeader(token) },
    );
  }

  if (p === '/api/auth/logout' && m === 'POST') {
    return json({ ok: true }, 200, { 'Set-Cookie': buildClearSessionCookieHeader() });
  }

  if (p === '/api/auth/recover-password' && m === 'POST') {
    if (!(await checkRateLimit(env.DB, 'recover', request, 10, 15 * 60 * 1000))) {
      return json({ error: 'Demasiados pedidos.' }, 429);
    }
    const parsed = z.object({ email: z.string().email() }).safeParse(await readJson(request));
    if (!parsed.success) {
      return json({ error: 'Indique um e-mail válido.' }, 400);
    }
    const u = await env.DB.prepare(`SELECT id FROM users WHERE email = ?`)
      .bind(parsed.data.email.trim().toLowerCase())
      .first<{ id: string }>();
    if (u) {
      const token = randomHex(16);
      const expires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      await env.DB.prepare(`UPDATE users SET reset_token = ?, reset_token_expires_at = ? WHERE id = ?`)
        .bind(token, expires, u.id)
        .run();
    }
    return json({ ok: true, message: 'Se o e-mail existir, enviámos instruções de recuperação.' });
  }

  // ========================
  // PUBLIC CATALOG & INVITES
  // ========================

  if (p === '/api/public/settings' && m === 'GET') {
    const cached = env.CACHE_KV ? await env.CACHE_KV.get<Record<string, string>>('public_settings', 'json') : null;
    if (cached) return json(cached);
    const { results } = await env.DB.prepare(`SELECT setting_key, setting_value FROM system_settings`).all<{
      setting_key: string;
      setting_value: string;
    }>();
    const settings: Record<string, string> = {};
    for (const r of results) settings[r.setting_key] = r.setting_value;
    if (env.CACHE_KV) {
      await env.CACHE_KV.put('public_settings', JSON.stringify(settings), { expirationTtl: 60 });
    }
    return json(settings);
  }

  if (p === '/api/public/plans' && m === 'GET') {
    const { results } = await env.DB.prepare(`SELECT * FROM plans WHERE is_active = 1 ORDER BY sort_order ASC`).all();
    return json({ plans: results });
  }

  if (p === '/api/public/categories' && m === 'GET') {
    const { results } = await env.DB.prepare(`SELECT * FROM template_categories WHERE is_active = 1 ORDER BY sort_order ASC`).all();
    return json({ categories: results });
  }

  if (p === '/api/public/presets' && m === 'GET') {
    const { results } = await env.DB.prepare(`SELECT * FROM animation_presets WHERE is_active = 1`).all();
    return json({ presets: results });
  }

  if (p === '/api/public/templates' && m === 'GET') {
    const category = url.searchParams.get('category');
    const opening = url.searchParams.get('opening');
    const tier = url.searchParams.get('tier');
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
    if (tier === 'free') sql += ` AND t.is_premium = 0`;
    else if (tier === 'premium') sql += ` AND t.is_premium = 1`;
    sql += ` ORDER BY t.is_premium ASC, t.created_at DESC`;
    const { results } = await env.DB.prepare(sql).bind(...params).all();
    return json({ templates: results });
  }

  if (p === '/api/public/qrcode' && m === 'GET') {
    const text = (url.searchParams.get('text') || '').slice(0, 500);
    if (!text) return json({ error: 'Parâmetro text em falta.' }, 400);
    const svg = await QRCode.toString(text, { type: 'svg', margin: 1, color: { dark: '#111111', light: '#FFFFFF' } });
    return json({ svg });
  }

  const publicInvMatch = p.match(/^\/api\/public\/invitations\/([^/]+)$/);
  if (publicInvMatch && m === 'GET') {
    if (!(await checkRateLimit(env.DB, 'invite_unlock', request, 60, 10 * 60 * 1000))) {
      return json({ error: 'Demasiados pedidos.' }, 429);
    }
    const slug = sanitizeSlug(decodeURIComponent(publicInvMatch[1]));
    const inv = await env.DB.prepare(`SELECT * FROM invitations WHERE slug = ? AND is_active = 1`)
      .bind(slug)
      .first<Record<string, unknown>>();
    if (!inv) return json({ error: 'Convite não encontrado ou despublicado.' }, 404);
    if (inv.visibility === 'private') return json({ error: 'Este convite é privado.' }, 403);

    if (inv.visibility === 'password') {
      const provided = request.headers.get('x-invite-password') || url.searchParams.get('password') || '';
      const hashParts = String(inv.access_password_hash || '').split(':');
      const ok = hashParts.length === 2 && (await verifyPassword(provided, hashParts[0], hashParts[1]));
      if (!provided || !ok) {
        return json({ error: 'password_required', title: inv.title, category_slug: inv.category_slug }, 401);
      }
    }

    const inviteCodeQuery = (url.searchParams.get('c') || '').trim().slice(0, 40);
    let guestPass: { guestName: string; inviteCode: string; status: string } | null = null;
    if (inviteCodeQuery) {
      const matchedGuest = await env.DB.prepare(
        `SELECT full_name, invite_code, status FROM guests WHERE project_id = ? AND UPPER(invite_code) = UPPER(?) LIMIT 1`,
      )
        .bind(inv.project_id, inviteCodeQuery)
        .first<{ full_name: string; invite_code: string; status: string }>();
      if (matchedGuest) {
        guestPass = {
          guestName: matchedGuest.full_name,
          inviteCode: matchedGuest.invite_code,
          status: matchedGuest.status,
        };
      }
    }

    await env.DB.prepare(`UPDATE invitations SET view_count = view_count + 1 WHERE id = ?`).bind(inv.id).run();

    const parsedDoc = JSON.parse(String(inv.published_json)) as Record<string, unknown>;
    if (String(inv.user_id || '') !== 'user_showcase') {
      const ownerProfile = await loadUserWithPlan(env, String(inv.user_id));
      parsedDoc.showWatermark = !isPaidPlan(ownerProfile?.plan as Record<string, unknown> | undefined);
    }

    return json({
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
  }

  const publicRsvpMatch = p.match(/^\/api\/public\/invitations\/([^/]+)\/rsvp$/);
  if (publicRsvpMatch && m === 'POST') {
    if (!(await checkRateLimit(env.DB, 'rsvp_submit', request, 20, 10 * 60 * 1000))) {
      return json({ error: 'Demasiados pedidos.' }, 429);
    }
    const slug = sanitizeSlug(decodeURIComponent(publicRsvpMatch[1]));
    const parsed = z
      .object({
        guestName: z.string().min(2).max(120),
        guestEmail: z.string().email().optional().or(z.literal('')),
        guestPhone: z.string().max(40).optional(),
        attendance: z.enum(['confirmed', 'declined', 'maybe']),
        companionsCount: z.number().int().min(0).max(20).default(0),
        dietaryNotes: z.string().max(300).optional(),
        message: z.string().max(600).optional(),
        inviteCode: z.string().max(40).optional(),
      })
      .safeParse(await readJson(request));
    if (!parsed.success) {
      return json({ error: 'Preencha o seu nome e seleccione a confirmação.' }, 400);
    }

    const inv = await env.DB.prepare(
      `SELECT id, project_id, user_id, title, visibility, access_password_hash FROM invitations WHERE slug = ? AND is_active = 1`,
    )
      .bind(slug)
      .first<{ id: string; project_id: string; user_id: string; title: string; visibility: string; access_password_hash: string | null }>();

    if (!inv) return json({ error: 'Convite não encontrado.' }, 404);
    if (inv.visibility === 'private') return json({ error: 'Este convite é privado e não aceita confirmações públicas.' }, 403);
    if (inv.visibility === 'password') {
      const provided = request.headers.get('x-invite-password') || '';
      const parts = String(inv.access_password_hash || '').split(':');
      if (!provided || parts.length !== 2 || !(await verifyPassword(provided, parts[0], parts[1]))) {
        return json({ error: 'Palavra-passe do convite necessária para confirmar presença.' }, 401);
      }
    }

    const rsvpId = crypto.randomUUID();
    const ipHash = (await sha256Hex(ip || 'anon')).slice(0, 16);
    const statusLabel =
      parsed.data.attendance === 'confirmed'
        ? 'Confirmado'
        : parsed.data.attendance === 'declined'
          ? 'Recusado'
          : 'Pendente';

    const cleanCode = parsed.data.inviteCode?.trim() || '';
    const existingByCode = cleanCode
      ? await env.DB.prepare(`SELECT id FROM guests WHERE project_id = ? AND UPPER(invite_code) = UPPER(?) LIMIT 1`)
          .bind(inv.project_id, cleanCode)
          .first<{ id: string }>()
      : null;

    const existingGuest =
      existingByCode ||
      (await env.DB.prepare(
        `SELECT id FROM guests WHERE project_id = ? AND (LOWER(full_name) = LOWER(?) OR (email IS NOT NULL AND email != '' AND LOWER(email) = LOWER(?))) LIMIT 1`,
      )
        .bind(inv.project_id, parsed.data.guestName.trim(), parsed.data.guestEmail || '')
        .first<{ id: string }>());

    const stmts = [
      env.DB.prepare(
        `INSERT INTO rsvp_responses (id, invitation_id, project_id, guest_name, guest_email, guest_phone, attendance, companions_count, dietary_notes, message, ip_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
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
        ipHash,
      ),
      existingGuest
        ? env.DB.prepare(`UPDATE guests SET status = ?, max_companions = ?, updated_at = datetime('now') WHERE id = ?`).bind(
            statusLabel,
            parsed.data.companionsCount,
            existingGuest.id,
          )
        : env.DB.prepare(
            `INSERT INTO guests (id, project_id, user_id, full_name, email, phone, max_companions, invite_code, status, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            crypto.randomUUID(),
            inv.project_id,
            inv.user_id,
            parsed.data.guestName.trim(),
            parsed.data.guestEmail || null,
            parsed.data.guestPhone || null,
            parsed.data.companionsCount,
            randomHex(4).toUpperCase(),
            statusLabel,
            parsed.data.message || null,
          ),
      env.DB.prepare(`INSERT INTO notifications (id, user_id, title, body) VALUES (?, ?, ?, ?)`).bind(
        crypto.randomUUID(),
        inv.user_id,
        `Nova resposta RSVP em "${inv.title}"`,
        `${parsed.data.guestName.trim()} respondeu: ${statusLabel} (${parsed.data.companionsCount} acompanhante(s)).`,
      ),
    ];

    await env.DB.batch(stmts);
    return json({ ok: true, id: rsvpId, status: statusLabel }, 201);
  }

  const publicTicketMatch = p.match(/^\/api\/public\/tickets\/([^/]+)$/);
  if (publicTicketMatch && m === 'GET') {
    const code = decodeURIComponent(publicTicketMatch[1]).trim();
    const ticket = await env.DB.prepare(
      `SELECT t.id, t.ticket_number, t.participant_name, t.status, t.used_at, t.created_at,
              tc.name AS category_name, tc.tier, tc.perks,
              e.title AS event_title, e.organizer_name, e.venue_name, e.venue_address, e.event_date,
              q.raw_code
       FROM qr_tokens q
       JOIN tickets t ON t.id = q.ticket_id
       JOIN ticket_categories tc ON tc.id = t.category_id
       JOIN events e ON e.id = t.event_id
       WHERE q.raw_code = ? OR t.ticket_number = ?`,
    )
      .bind(code, code)
      .first();
    if (!ticket) return json({ error: 'Ingresso não encontrado.' }, 404);
    return json({ ticket });
  }

  // ========================
  // AUTHENTICATED ENDPOINTS
  // ========================

  const auth = await authenticateRequest(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const authUser = auth.user!;

  if (p === '/api/auth/me' && m === 'GET') {
    const profile = await loadUserWithPlan(env, authUser.id);
    if (!profile) return json({ error: 'Utilizador não encontrado.' }, 404);
    const { results: notifications } = await env.DB.prepare(
      `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 15`,
    )
      .bind(authUser.id)
      .all();
    return json({ user: profile, notifications });
  }

  if (p === '/api/auth/profile' && m === 'PATCH') {
    const parsed = z
      .object({
        fullName: z.string().min(2).max(120),
        phone: z.string().max(40).optional(),
        whatsapp: z.string().max(40).optional(),
        companyName: z.string().max(120).optional(),
      })
      .safeParse(await readJson(request));
    if (!parsed.success) return json({ error: 'Dados do perfil inválidos.' }, 400);
    await env.DB.prepare(
      `UPDATE user_profiles SET full_name = ?, phone = ?, whatsapp = ?, company_name = ?, updated_at = datetime('now') WHERE user_id = ?`,
    )
      .bind(
        parsed.data.fullName.trim(),
        parsed.data.phone || '',
        parsed.data.whatsapp || '',
        parsed.data.companyName || '',
        authUser.id,
      )
      .run();
    await logActivity(env, authUser.id, 'profile_updated', 'user', authUser.id);
    return json({ user: await loadUserWithPlan(env, authUser.id) });
  }

  if (p === '/api/auth/change-password' && m === 'POST') {
    const parsed = z
      .object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(8).max(128),
      })
      .safeParse(await readJson(request));
    if (!parsed.success) return json({ error: 'A nova palavra-passe deve ter pelo menos 8 caracteres.' }, 400);
    const u = await env.DB.prepare(`SELECT password_hash, password_salt FROM users WHERE id = ?`)
      .bind(authUser.id)
      .first<{ password_hash: string; password_salt: string }>();
    if (!u || !(await verifyPassword(parsed.data.currentPassword, u.password_hash, u.password_salt))) {
      return json({ error: 'Palavra-passe actual incorrecta.' }, 400);
    }
    const { hash, salt } = await hashPassword(parsed.data.newPassword);
    await env.DB.prepare(`UPDATE users SET password_hash = ?, password_salt = ?, updated_at = datetime('now') WHERE id = ?`)
      .bind(hash, salt, authUser.id)
      .run();
    await logActivity(env, authUser.id, 'password_changed', 'user', authUser.id);
    return json({ ok: true });
  }

  if (p === '/api/auth/verify-email' && m === 'POST') {
    await env.DB.prepare(`UPDATE users SET email_verified = 1, verification_token = NULL, updated_at = datetime('now') WHERE id = ?`)
      .bind(authUser.id)
      .run();
    return json({ user: await loadUserWithPlan(env, authUser.id) });
  }

  if (p === '/api/auth/export-data' && m === 'GET') {
    const [account, projRes, guestRes, payRes] = await Promise.all([
      loadUserWithPlan(env, authUser.id),
      env.DB.prepare(`SELECT id, title, slug, category_slug, status, created_at FROM invitation_projects WHERE user_id = ?`)
        .bind(authUser.id)
        .all(),
      env.DB.prepare(`SELECT full_name, email, phone, status, created_at FROM guests WHERE user_id = ?`).bind(authUser.id).all(),
      env.DB.prepare(`SELECT id, amount, currency, method, status, created_at FROM payments WHERE user_id = ?`)
        .bind(authUser.id)
        .all(),
    ]);
    return json(
      {
        exportedAt: new Date().toISOString(),
        account,
        projects: projRes.results,
        guests: guestRes.results,
        payments: payRes.results,
      },
      200,
      { 'Content-Disposition': 'attachment; filename="invitta-dados-pessoais.json"' },
    );
  }

  if (p === '/api/auth/delete-account' && m === 'DELETE') {
    await env.DB.batch([
      env.DB.prepare(`UPDATE users SET status = 'deleted', email = ?, updated_at = datetime('now') WHERE id = ?`).bind(
        `deleted_${authUser.id}@invitta.local`,
        authUser.id,
      ),
      env.DB.prepare(`UPDATE invitations SET is_active = 0 WHERE user_id = ?`).bind(authUser.id),
    ]);
    return json({ ok: true }, 200, { 'Set-Cookie': buildClearSessionCookieHeader() });
  }

  // ========================
  // PROJECTS & VISUAL EDITOR
  // ========================

  if (p === '/api/projects' && m === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT p.*,
              COALESCE(i.view_count, 0) AS view_count,
              i.published_at,
              (SELECT COUNT(*) FROM rsvp_responses r WHERE r.project_id = p.id AND r.attendance = 'confirmed') AS confirmed_count,
              (SELECT COUNT(*) FROM rsvp_responses r WHERE r.project_id = p.id) AS total_rsvp
       FROM invitation_projects p
       LEFT JOIN invitations i ON i.project_id = p.id
       WHERE p.user_id = ?
       ORDER BY p.updated_at DESC`,
    )
      .bind(authUser.id)
      .all();
    return json({ projects: results });
  }

  if (p === '/api/projects' && m === 'POST') {
    const parsed = z
      .object({
        title: z.string().min(2).max(150),
        categorySlug: z.string().min(2),
        templateId: z.string().optional(),
        slug: z.string().optional(),
        document: InvitationDocumentSchema,
      })
      .safeParse(await readJson(request));
    if (!parsed.success) {
      return json({ error: 'Estrutura do convite inválida.', details: parsed.error.flatten() }, 400);
    }

    const profile = await loadUserWithPlan(env, authUser.id);
    const maxInvites = Number(profile?.plan?.max_invitations || 2);
    const currentCount = Number(profile?.usage?.total_projects || 0);
    if (authUser.roleSlug === 'client' && currentCount >= maxInvites) {
      return json(
        { error: `O seu plano actual permite até ${maxInvites} convite(s). Actualize o seu plano para criar mais.` },
        403,
      );
    }

    const doc = parsed.data.document;
    doc.showWatermark = !isPaidPlan(profile?.plan as Record<string, unknown> | undefined);

    let baseSlug = sanitizeSlug(parsed.data.slug || parsed.data.title) || `convite-${Date.now()}`;
    const clash = await env.DB.prepare(`SELECT id FROM invitation_projects WHERE slug = ?`).bind(baseSlug).first();
    if (clash) baseSlug = `${baseSlug}-${randomHex(2)}`;

    const projectId = crypto.randomUUID();
    const stmts = [
      env.DB.prepare(
        `INSERT INTO invitation_projects (id, user_id, template_id, category_slug, title, slug, status, visibility, draft_json)
         VALUES (?, ?, ?, ?, ?, ?, 'draft', 'public', ?)`,
      ).bind(
        projectId,
        authUser.id,
        parsed.data.templateId || null,
        parsed.data.categorySlug,
        parsed.data.title.trim(),
        baseSlug,
        JSON.stringify(doc),
      ),
      ...doc.sections.map((sec, idx) =>
        env.DB.prepare(
          `INSERT INTO invitation_sections (id, project_id, section_type, title, sort_order, is_visible, animation_json, content_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          `${projectId}_${sec.id}`,
          projectId,
          sec.type,
          sec.title,
          idx,
          sec.visible ? 1 : 0,
          JSON.stringify(sec.animation),
          JSON.stringify(sec),
        ),
      ),
    ];

    await env.DB.batch(stmts);
    await logActivity(env, authUser.id, 'project_created', 'project', projectId, { title: parsed.data.title });
    const created = await env.DB.prepare(`SELECT * FROM invitation_projects WHERE id = ?`).bind(projectId).first();
    return json({ project: created }, 201);
  }

  const projectActionMatch = p.match(/^\/api\/projects\/([^/]+)(?:\/(duplicate|save-template|publish|share-pass|unpublish))?$/);
  if (projectActionMatch) {
    const projectId = decodeURIComponent(projectActionMatch[1]);
    const action = projectActionMatch[2];

    if (!action && m === 'GET') {
      const project = await env.DB.prepare(`SELECT * FROM invitation_projects WHERE id = ? AND user_id = ?`)
        .bind(projectId, authUser.id)
        .first<Record<string, unknown>>();
      if (!project) return json({ error: 'Projecto não encontrado.' }, 404);
      const profile = await loadUserWithPlan(env, authUser.id);
      try {
        const draftDoc = JSON.parse(String(project.draft_json)) as Record<string, unknown>;
        draftDoc.showWatermark = !isPaidPlan(profile?.plan as Record<string, unknown> | undefined);
        project.draft_json = JSON.stringify(draftDoc);
      } catch {
        // keep raw draft_json
      }
      return json({ project });
    }

    if (!action && m === 'PUT') {
      const parsed = z
        .object({
          title: z.string().min(1).max(150),
          slug: z.string().min(2).max(80).optional(),
          document: InvitationDocumentSchema,
        })
        .safeParse(await readJson(request));
      if (!parsed.success) return json({ error: 'Dados do editor inválidos.' }, 400);

      const existing = await env.DB.prepare(`SELECT id, slug, version FROM invitation_projects WHERE id = ? AND user_id = ?`)
        .bind(projectId, authUser.id)
        .first<{ id: string; slug: string; version: number }>();
      if (!existing) return json({ error: 'Projecto não encontrado.' }, 404);

      let nextSlug = existing.slug;
      if (parsed.data.slug) {
        const candidate = sanitizeSlug(parsed.data.slug);
        if (candidate && candidate !== existing.slug) {
          const conflict = await env.DB.prepare(`SELECT id FROM invitation_projects WHERE slug = ? AND id != ?`)
            .bind(candidate, existing.id)
            .first();
          if (conflict) return json({ error: 'Este endereço personalizado já está em uso.' }, 409);
          nextSlug = candidate;
        }
      }

      const profile = await loadUserWithPlan(env, authUser.id);
      const doc = parsed.data.document;
      doc.showWatermark = !isPaidPlan(profile?.plan as Record<string, unknown> | undefined);

      await env.DB.batch([
        env.DB.prepare(
          `UPDATE invitation_projects
           SET title = ?, slug = ?, draft_json = ?, version = version + 1, last_autosaved_at = datetime('now'), updated_at = datetime('now')
           WHERE id = ?`,
        ).bind(parsed.data.title.trim(), nextSlug, JSON.stringify(doc), existing.id),
        env.DB.prepare(`DELETE FROM invitation_sections WHERE project_id = ?`).bind(existing.id),
        ...doc.sections.map((sec, idx) =>
          env.DB.prepare(
            `INSERT INTO invitation_sections (id, project_id, section_type, title, sort_order, is_visible, animation_json, content_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(
            `${existing.id}_${sec.id}_${idx}`,
            existing.id,
            sec.type,
            sec.title,
            idx,
            sec.visible ? 1 : 0,
            JSON.stringify(sec.animation),
            JSON.stringify(sec),
          ),
        ),
      ]);
      const updated = await env.DB.prepare(`SELECT * FROM invitation_projects WHERE id = ?`).bind(existing.id).first();
      return json({ project: updated });
    }

    if (!action && m === 'DELETE') {
      const proj = await env.DB.prepare(`SELECT id, slug FROM invitation_projects WHERE id = ? AND user_id = ?`)
        .bind(projectId, authUser.id)
        .first<{ id: string; slug: string }>();
      if (!proj) return json({ error: 'Projecto não encontrado.' }, 404);
      await env.DB.prepare(`DELETE FROM invitation_projects WHERE id = ?`).bind(proj.id).run();
      await env.CACHE_KV?.delete(`inv:${proj.slug}`);
      await logActivity(env, authUser.id, 'project_deleted', 'project', proj.id);
      return json({ ok: true });
    }

    if (action === 'duplicate' && m === 'POST') {
      const src = await env.DB.prepare(`SELECT * FROM invitation_projects WHERE id = ? AND user_id = ?`)
        .bind(projectId, authUser.id)
        .first<Record<string, unknown>>();
      if (!src) return json({ error: 'Projecto não encontrado.' }, 404);
      const newId = crypto.randomUUID();
      const newSlug = `${String(src.slug)}-${randomHex(2)}`;
      await env.DB.prepare(
        `INSERT INTO invitation_projects (id, user_id, template_id, category_slug, title, slug, status, visibility, draft_json)
         VALUES (?, ?, ?, ?, ?, ?, 'draft', 'public', ?)`,
      )
        .bind(newId, authUser.id, src.template_id, src.category_slug, `${String(src.title)} (Cópia)`, newSlug, src.draft_json)
        .run();
      const created = await env.DB.prepare(`SELECT * FROM invitation_projects WHERE id = ?`).bind(newId).first();
      return json({ project: created }, 201);
    }

    if (action === 'save-template' && m === 'POST') {
      const src = await env.DB.prepare(`SELECT * FROM invitation_projects WHERE id = ? AND user_id = ?`)
        .bind(projectId, authUser.id)
        .first<Record<string, unknown>>();
      if (!src) return json({ error: 'Projecto não encontrado.' }, 404);
      const doc = JSON.parse(String(src.draft_json));
      const tplId = `tpl_user_${randomHex(4)}`;
      await env.DB.prepare(
        `INSERT INTO invitation_templates (id, slug, category_id, name, description, style_tag, palette_json, opening_type, is_premium, is_active, created_by, is_personal, schema_json, preview_accent)
         VALUES (?, ?, ?, ?, ?, 'Pessoal', ?, ?, 0, 1, ?, 1, ?, ?)`,
      )
        .bind(
          tplId,
          tplId,
          `cat_${String(src.category_slug)}`,
          `${String(src.title)} — Modelo`,
          'Modelo pessoal guardado a partir do editor visual.',
          JSON.stringify(doc.theme),
          doc.opening?.type || 'double-doors',
          authUser.id,
          String(src.draft_json),
          doc.theme?.accent || '#C6A769',
        )
        .run();
      return json({ ok: true, templateId: tplId }, 201);
    }

    if (action === 'publish' && m === 'POST') {
      const parsed = z
        .object({
          slug: z.string().min(2).max(80).optional(),
          visibility: z.enum(['public', 'private', 'password']).default('public'),
          password: z.string().max(64).optional(),
          ogTitle: z.string().max(120).optional(),
          ogDescription: z.string().max(240).optional(),
        })
        .safeParse(await readJson(request));
      if (!parsed.success) return json({ error: 'Configuração de publicação inválida.' }, 400);

      const proj = await env.DB.prepare(`SELECT * FROM invitation_projects WHERE id = ? AND user_id = ?`)
        .bind(projectId, authUser.id)
        .first<Record<string, unknown>>();
      if (!proj) return json({ error: 'Projecto não encontrado.' }, 404);

      const targetSlug = sanitizeSlug(parsed.data.slug || String(proj.slug));
      if (!targetSlug) return json({ error: 'Endereço inválido.' }, 400);

      const slugConflict = await env.DB.prepare(`SELECT id FROM invitations WHERE slug = ? AND project_id != ?`)
        .bind(targetSlug, proj.id)
        .first();
      if (slugConflict) return json({ error: 'Este link exclusivo já pertence a outro convite.' }, 409);

      let passwordHash: string | null = null;
      if (parsed.data.visibility === 'password') {
        if (!parsed.data.password || parsed.data.password.length < 3) {
          return json({ error: 'Defina uma palavra-passe com pelo menos 3 caracteres.' }, 400);
        }
        const { hash, salt } = await hashPassword(parsed.data.password);
        passwordHash = `${hash}:${salt}`;
      }

      const profile = await loadUserWithPlan(env, authUser.id);
      const doc = JSON.parse(String(proj.draft_json));
      doc.showWatermark = !isPaidPlan(profile?.plan as Record<string, unknown> | undefined);
      const serialized = JSON.stringify(doc);

      const ogTitle = parsed.data.ogTitle || String(proj.title);
      const ogDesc = parsed.data.ogDescription || `${String(doc.subtitle || 'Convite Digital Cinematográfico — INVITTA STUDIO')}`;
      const existingInv = await env.DB.prepare(`SELECT id FROM invitations WHERE project_id = ?`)
        .bind(proj.id)
        .first<{ id: string }>();

      await env.DB.batch([
        env.DB.prepare(
          `UPDATE invitation_projects SET slug = ?, status = 'published', visibility = ?, access_password_hash = ?, updated_at = datetime('now') WHERE id = ?`,
        ).bind(targetSlug, parsed.data.visibility, passwordHash, proj.id),
        existingInv
          ? env.DB.prepare(
              `UPDATE invitations
               SET slug = ?, title = ?, published_json = ?, published_version = published_version + 1,
                   og_title = ?, og_description = ?, visibility = ?, access_password_hash = ?, is_active = 1, updated_at = datetime('now')
               WHERE id = ?`,
            ).bind(targetSlug, proj.title, serialized, ogTitle, ogDesc, parsed.data.visibility, passwordHash, existingInv.id)
          : env.DB.prepare(
              `INSERT INTO invitations (id, project_id, user_id, slug, title, category_slug, published_json, og_title, og_description, visibility, access_password_hash)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            ).bind(
              crypto.randomUUID(),
              proj.id,
              authUser.id,
              targetSlug,
              proj.title,
              proj.category_slug,
              serialized,
              ogTitle,
              ogDesc,
              parsed.data.visibility,
              passwordHash,
            ),
      ]);

      await env.CACHE_KV?.delete(`inv:${targetSlug}`);
      await logActivity(env, authUser.id, 'project_published', 'invitation', String(proj.id), { slug: targetSlug });
      const updated = await env.DB.prepare(`SELECT * FROM invitation_projects WHERE id = ?`).bind(proj.id).first();
      return json({ project: updated, publicPath: `/i/${targetSlug}` });
    }

    if (action === 'share-pass' && m === 'POST') {
      const parsed = z
        .object({
          guestName: z.string().trim().min(2, 'Indique o nome do convidado (mínimo 2 caracteres).').max(120),
          origin: z.string().max(240).optional(),
        })
        .safeParse(await readJson(request));
      if (!parsed.success) {
        return json({ error: parsed.error.issues[0]?.message || 'Nome do convidado inválido.' }, 400);
      }

      const proj = await env.DB.prepare(
        `SELECT id, user_id, title, slug, status FROM invitation_projects WHERE id = ? AND user_id = ?`,
      )
        .bind(projectId, authUser.id)
        .first<{ id: string; user_id: string; title: string; slug: string; status: string }>();

      if (!proj) return json({ error: 'Convite não encontrado.' }, 404);
      if (proj.status !== 'published') return json({ error: 'Publique o convite antes de gerar o QR Code e partilhar.' }, 400);

      const cleanName = parsed.data.guestName.replace(/\s+/g, ' ').trim();
      let guestRow = await env.DB.prepare(
        `SELECT id, full_name, invite_code, status FROM guests WHERE project_id = ? AND user_id = ? AND LOWER(TRIM(full_name)) = LOWER(?) LIMIT 1`,
      )
        .bind(proj.id, authUser.id, cleanName)
        .first<{ id: string; full_name: string; invite_code: string; status: string }>();

      if (!guestRow) {
        const id = crypto.randomUUID();
        const inviteCode = `INV-${randomHex(4).toUpperCase()}`;
        await env.DB.prepare(
          `INSERT INTO guests (id, project_id, user_id, full_name, group_label, max_companions, invite_code, status)
           VALUES (?, ?, ?, ?, 'Partilha QR', 1, ?, 'Convidado')`,
        )
          .bind(id, proj.id, authUser.id, cleanName, inviteCode)
          .run();
        guestRow = { id, full_name: cleanName, invite_code: inviteCode, status: 'Convidado' };
      }

      let safeOrigin = url.origin;
      if (parsed.data.origin) {
        try {
          const parsedOrigin = new URL(parsed.data.origin);
          if (parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:') {
            safeOrigin = parsedOrigin.origin;
          }
        } catch {
          // keep url.origin
        }
      }

      const sharePath = `/i/${encodeURIComponent(proj.slug)}?convidado=${encodeURIComponent(
        guestRow.full_name,
      )}&c=${encodeURIComponent(guestRow.invite_code)}`;
      const shareUrl = `${safeOrigin}${sharePath}`;
      const qrDataUrl = await qrSvgDataUrl(shareUrl);

      return json({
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
    }

    if (action === 'unpublish' && m === 'POST') {
      const proj = await env.DB.prepare(`SELECT id, slug FROM invitation_projects WHERE id = ? AND user_id = ?`)
        .bind(projectId, authUser.id)
        .first<{ id: string; slug: string }>();
      if (!proj) return json({ error: 'Projecto não encontrado.' }, 404);
      await env.DB.batch([
        env.DB.prepare(`UPDATE invitation_projects SET status = 'unpublished', updated_at = datetime('now') WHERE id = ?`).bind(proj.id),
        env.DB.prepare(`UPDATE invitations SET is_active = 0, updated_at = datetime('now') WHERE project_id = ?`).bind(proj.id),
      ]);
      await env.CACHE_KV?.delete(`inv:${proj.slug}`);
      return json({ ok: true });
    }
  }

  // ========================
  // R2 MEDIA LIBRARY
  // ========================

  if (p === '/api/media' && m === 'GET') {
    const { results } = await env.DB.prepare(`SELECT * FROM invitation_media WHERE user_id = ? ORDER BY created_at DESC`)
      .bind(authUser.id)
      .all();
    return json({ items: results });
  }

  if (p === '/api/media/upload' && m === 'POST') {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return json({ error: 'Nenhum ficheiro enviado.' }, 400);

    const mimeRule = ALLOWED_UPLOAD_MIME[file.type];
    const dotIdx = file.name.lastIndexOf('.');
    const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
    if (!mimeRule || !mimeRule.ext.includes(ext)) {
      return json({ error: 'Tipo ou extensão de ficheiro não permitido.' }, 400);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!verifyUploadMagicBytes(bytes, file.type)) {
      return json({ error: 'O conteúdo real do ficheiro não corresponde ao formato declarado.' }, 400);
    }

    const projectIdVal = form.get('projectId');
    const projectId = typeof projectIdVal === 'string' && projectIdVal ? projectIdVal : null;
    if (projectId) {
      const owns = await env.DB.prepare(`SELECT id FROM invitation_projects WHERE id = ? AND user_id = ?`)
        .bind(projectId, authUser.id)
        .first();
      if (!owns) return json({ error: 'Projecto não autorizado para este carregamento.' }, 403);
    }

    const profile = await loadUserWithPlan(env, authUser.id);
    const maxFileBytes = Number(profile?.plan?.max_file_size_mb || 5) * 1024 * 1024;
    const maxStorageBytes = Number(profile?.plan?.max_storage_mb || 50) * 1024 * 1024;
    const currentBytes = Number(profile?.usage?.storage_bytes || 0);

    if (file.size > maxFileBytes) {
      return json({ error: `O ficheiro excede o limite de ${profile?.plan?.max_file_size_mb || 5} MB do seu plano.` }, 413);
    }
    if (currentBytes + file.size > maxStorageBytes) {
      return json({ error: 'Espaço de armazenamento do plano esgotado.' }, 413);
    }

    const prefixMap: Record<string, string> = {
      image: 'media/images',
      video: 'media/videos',
      audio: 'media/audio',
      proof: 'system',
    };
    const prefix = prefixMap[mimeRule.kind];
    const r2Key = `${prefix}/${crypto.randomUUID()}${ext}`;

    if (env.MEDIA_BUCKET) {
      await env.MEDIA_BUCKET.put(r2Key, bytes, { httpMetadata: { contentType: file.type } });
    } else {
      if (bytes.byteLength > 1.2 * 1024 * 1024) {
        return json({ error: 'Sem Cloudflare R2 configurado, cada ficheiro na base D1 tem limite de 1.2 MB.' }, 413);
      }
      await env.DB.prepare(
        `INSERT INTO media_blobs (r2_key, content_type, data_base64) VALUES (?, ?, ?)`,
      )
        .bind(r2Key, file.type, bytesToBase64(bytes))
        .run();
    }

    const mediaId = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO invitation_media (id, user_id, project_id, bucket_prefix, r2_key, file_name, mime_type, file_size, media_kind, is_public)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(mediaId, authUser.id, projectId, prefix, r2Key, file.name, file.type, file.size, mimeRule.kind, mimeRule.kind === 'proof' ? 0 : 1)
      .run();

    const record = await env.DB.prepare(`SELECT * FROM invitation_media WHERE id = ?`).bind(mediaId).first();
    return json({ item: record, url: `/r2/${r2Key}` }, 201);
  }

  const mediaDeleteMatch = p.match(/^\/api\/media\/([^/]+)$/);
  if (mediaDeleteMatch && m === 'DELETE') {
    const mediaId = decodeURIComponent(mediaDeleteMatch[1]);
    const item = await env.DB.prepare(`SELECT * FROM invitation_media WHERE id = ? AND user_id = ?`)
      .bind(mediaId, authUser.id)
      .first<{ id: string; r2_key: string }>();
    if (!item) return json({ error: 'Ficheiro não encontrado.' }, 404);
    if (env.MEDIA_BUCKET) {
      await env.MEDIA_BUCKET.delete(item.r2_key);
    }
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM media_blobs WHERE r2_key = ?`).bind(item.r2_key),
      env.DB.prepare(`DELETE FROM invitation_media WHERE id = ?`).bind(item.id),
    ]);
    return json({ ok: true });
  }

  // ========================
  // GUESTS & RSVP
  // ========================

  if (p === '/api/guests' && m === 'GET') {
    const projectId = url.searchParams.get('projectId');
    const { results } = projectId
      ? await env.DB.prepare(
          `SELECT g.*, p.title AS project_title, p.slug AS project_slug FROM guests g JOIN invitation_projects p ON p.id = g.project_id WHERE g.user_id = ? AND g.project_id = ? ORDER BY g.created_at DESC`,
        )
          .bind(authUser.id, projectId)
          .all()
      : await env.DB.prepare(
          `SELECT g.*, p.title AS project_title, p.slug AS project_slug FROM guests g JOIN invitation_projects p ON p.id = g.project_id WHERE g.user_id = ? ORDER BY g.created_at DESC`,
        )
          .bind(authUser.id)
          .all();
    return json({ guests: results });
  }

  if (p === '/api/guests' && m === 'POST') {
    const parsed = z
      .object({
        projectId: z.string().min(1),
        fullName: z.string().min(2).max(120),
        email: z.string().email().optional().or(z.literal('')),
        phone: z.string().max(40).optional(),
        groupLabel: z.string().max(60).default('Geral'),
        maxCompanions: z.number().int().min(0).max(20).default(1),
        notes: z.string().max(300).optional(),
      })
      .safeParse(await readJson(request));
    if (!parsed.success) return json({ error: 'Dados do convidado inválidos.' }, 400);

    const owns = await env.DB.prepare(`SELECT id FROM invitation_projects WHERE id = ? AND user_id = ?`)
      .bind(parsed.data.projectId, authUser.id)
      .first();
    if (!owns) return json({ error: 'Projecto não autorizado.' }, 403);

    const id = crypto.randomUUID();
    const code = randomHex(4).toUpperCase();
    await env.DB.prepare(
      `INSERT INTO guests (id, project_id, user_id, full_name, email, phone, group_label, max_companions, invite_code, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Convidado', ?)`,
    )
      .bind(
        id,
        parsed.data.projectId,
        authUser.id,
        parsed.data.fullName.trim(),
        parsed.data.email || null,
        parsed.data.phone || null,
        parsed.data.groupLabel,
        parsed.data.maxCompanions,
        code,
        parsed.data.notes || null,
      )
      .run();
    const created = await env.DB.prepare(`SELECT * FROM guests WHERE id = ?`).bind(id).first();
    return json({ guest: created }, 201);
  }

  const guestIdMatch = p.match(/^\/api\/guests\/([^/]+)$/);
  if (guestIdMatch && guestIdMatch[1] !== 'validate-qr') {
    const guestId = decodeURIComponent(guestIdMatch[1]);
    if (m === 'PATCH') {
      const parsed = z.object({ status: z.enum(['Convidado', 'Confirmado', 'Recusado', 'Pendente']) }).safeParse(await readJson(request));
      if (!parsed.success) return json({ error: 'Estado inválido.' }, 400);
      const res = await env.DB.prepare(`UPDATE guests SET status = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`)
        .bind(parsed.data.status, guestId, authUser.id)
        .run();
      if (!res.meta?.changes) return json({ error: 'Convidado não encontrado.' }, 404);
      return json({ ok: true });
    }
    if (m === 'DELETE') {
      await env.DB.prepare(`DELETE FROM guests WHERE id = ? AND user_id = ?`).bind(guestId, authUser.id).run();
      return json({ ok: true });
    }
  }

  if (p === '/api/guests/validate-qr' && m === 'POST') {
    if (!(await checkRateLimit(env.DB, 'guest_qr_validate', request, 40, 5 * 60 * 1000))) {
      return json({ valid: false, error: 'Demasiadas validações.' }, 429);
    }
    const parsed = z
      .object({
        qrInput: z.string().trim().min(2).max(500),
        projectId: z.string().optional(),
        markCheckedIn: z.boolean().default(true),
      })
      .safeParse(await readJson(request));
    if (!parsed.success) return json({ valid: false, error: 'Leitura QR inválida.' }, 400);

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
        const nParam = parsedUrl.searchParams.get('convidado')?.trim();
        if (nParam) extractedGuestName = nParam;
      }
    } catch {
      // fallback below
    }
    if (!extractedCode) {
      const match = raw.match(/\b(INV-[A-F0-9]{6,12}|[A-F0-9]{8})\b/i);
      extractedCode = match ? match[1].toUpperCase() : null;
    }

    const isPrivileged = ['super_admin', 'admin', 'ticket_operator'].includes(authUser.roleSlug);
    const ownerClause = isPrivileged ? '1=1' : 'p.user_id = ?';
    const baseParams: unknown[] = isPrivileged ? [] : [authUser.id];
    let sql = `SELECT g.id, g.full_name, g.invite_code, g.status, g.max_companions, g.project_id, p.title AS project_title
               FROM guests g JOIN invitation_projects p ON p.id = g.project_id WHERE ${ownerClause}`;
    if (parsed.data.projectId) {
      sql += ` AND g.project_id = ?`;
      baseParams.push(parsed.data.projectId);
    }

    type GuestMatch = {
      id: string;
      full_name: string;
      invite_code: string;
      status: string;
      max_companions: number;
      project_id: string;
      project_title: string;
    };
    let matches: GuestMatch[] = [];
    if (extractedCode) {
      matches = (await env.DB.prepare(`${sql} AND UPPER(g.invite_code) = ?`).bind(...baseParams, extractedCode).all<GuestMatch>()).results;
    }
    if (matches.length === 0) {
      const cleanName = extractedGuestName || raw.replace(/\s*\([^)]*\)\s*$/, '').trim();
      matches = (await env.DB.prepare(`${sql} AND LOWER(TRIM(g.full_name)) = LOWER(?)`).bind(...baseParams, cleanName).all<GuestMatch>()).results;
    }

    if (matches.length === 0) return json({ valid: false, error: 'Passe QR de convidado não encontrado.' }, 404);
    if (matches.length > 1) {
      return json({ valid: false, error: 'Existem vários convidados com esse nome. Leia o QR Code completo ou indique o código.' }, 409);
    }

    const guest = matches[0];
    let finalStatus = guest.status;
    if (parsed.data.markCheckedIn) {
      if (guest.status === 'Convidado' || guest.status === 'Pendente') {
        finalStatus = 'Confirmado';
      }
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE guests SET status = ?, checked_in_at = COALESCE(checked_in_at, datetime('now')), updated_at = datetime('now') WHERE id = ?`,
        ).bind(finalStatus, guest.id),
        env.DB.prepare(
          `INSERT INTO guest_qr_scans (id, guest_id, project_id, operator_user_id, scanned_payload, result)
           VALUES (?, ?, ?, ?, ?, 'accepted')`,
        ).bind(crypto.randomUUID(), guest.id, guest.project_id, authUser.id, raw.slice(0, 400)),
      ]);
    }

    return json({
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
  }

  if (p === '/api/rsvp' && m === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT r.*, p.title AS project_title, p.slug AS project_slug
       FROM rsvp_responses r
       JOIN invitation_projects p ON p.id = r.project_id
       WHERE p.user_id = ?
       ORDER BY r.created_at DESC`,
    )
      .bind(authUser.id)
      .all();
    return json({ responses: results });
  }

  // ========================
  // DIGITAL TICKETS & QR SCANNER
  // ========================

  if (p === '/api/events' && m === 'GET') {
    const { results: events } = await env.DB.prepare(
      `SELECT e.*,
        (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id) AS total_tickets,
        (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id AND t.status = 'used') AS validated_tickets
       FROM events e WHERE e.user_id = ? ORDER BY e.created_at DESC`,
    )
      .bind(authUser.id)
      .all<Record<string, unknown>>();

    const withCategories = await Promise.all(
      events.map(async (ev) => ({
        ...ev,
        categories: (await env.DB.prepare(`SELECT * FROM ticket_categories WHERE event_id = ?`).bind(ev.id).all()).results,
      })),
    );
    return json({ events: withCategories });
  }

  if (p === '/api/events' && m === 'POST') {
    const parsed = z
      .object({
        title: z.string().min(2).max(150),
        organizerName: z.string().min(2).max(120),
        venueName: z.string().min(2).max(120),
        venueAddress: z.string().min(2).max(200),
        eventDate: z.string().min(4),
        capacity: z.number().int().min(1).max(100000).default(200),
        vipPrice: z.number().int().min(0).default(1500000),
        normalPrice: z.number().int().min(0).default(500000),
      })
      .safeParse(await readJson(request));
    if (!parsed.success) return json({ error: 'Dados do evento inválidos.' }, 400);

    const eventId = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO events (id, user_id, title, organizer_name, venue_name, venue_address, event_date, capacity)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        eventId,
        authUser.id,
        parsed.data.title.trim(),
        parsed.data.organizerName.trim(),
        parsed.data.venueName.trim(),
        parsed.data.venueAddress.trim(),
        parsed.data.eventDate,
        parsed.data.capacity,
      ),
      env.DB.prepare(
        `INSERT INTO ticket_categories (id, event_id, name, tier, price, currency, quota, perks)
         VALUES (?, ?, 'Ingresso Normal', 'Normal', ?, 'AOA', ?, 'Acesso geral ao evento')`,
      ).bind(crypto.randomUUID(), eventId, parsed.data.normalPrice, Math.ceil(parsed.data.capacity * 0.7)),
      env.DB.prepare(
        `INSERT INTO ticket_categories (id, event_id, name, tier, price, currency, quota, perks)
         VALUES (?, ?, 'Ingresso VIP', 'VIP', ?, 'AOA', ?, 'Acesso prioritário e área reservada')`,
      ).bind(crypto.randomUUID(), eventId, parsed.data.vipPrice, Math.floor(parsed.data.capacity * 0.3)),
    ]);
    await logActivity(env, authUser.id, 'event_created', 'event', eventId, { title: parsed.data.title });
    return json({ eventId }, 201);
  }

  const eventTicketsMatch = p.match(/^\/api\/events\/([^/]+)\/tickets$/);
  if (eventTicketsMatch) {
    const eventId = decodeURIComponent(eventTicketsMatch[1]);
    if (m === 'GET') {
      const ev = await env.DB.prepare(`SELECT * FROM events WHERE id = ? AND user_id = ?`).bind(eventId, authUser.id).first();
      if (!ev) return json({ error: 'Evento não encontrado.' }, 404);
      const [ticketsRes, scansRes] = await Promise.all([
        env.DB.prepare(
          `SELECT t.*, tc.name AS category_name, tc.tier, q.raw_code
           FROM tickets t JOIN ticket_categories tc ON tc.id = t.category_id JOIN qr_tokens q ON q.ticket_id = t.id
           WHERE t.event_id = ? ORDER BY t.created_at DESC`,
        )
          .bind(eventId)
          .all(),
        env.DB.prepare(
          `SELECT s.*, t.ticket_number, t.participant_name FROM ticket_scans s JOIN tickets t ON t.id = s.ticket_id WHERE s.event_id = ? ORDER BY s.scanned_at DESC LIMIT 50`,
        )
          .bind(eventId)
          .all(),
      ]);
      return json({ event: ev, tickets: ticketsRes.results, scans: scansRes.results });
    }
    if (m === 'POST') {
      const parsed = z
        .object({
          categoryId: z.string().min(1),
          participantName: z.string().min(2).max(120),
          participantEmail: z.string().email().optional().or(z.literal('')),
          participantPhone: z.string().max(40).optional(),
        })
        .safeParse(await readJson(request));
      if (!parsed.success) return json({ error: 'Dados do ingresso inválidos.' }, 400);

      const ev = await env.DB.prepare(`SELECT * FROM events WHERE id = ? AND user_id = ?`).bind(eventId, authUser.id).first();
      if (!ev) return json({ error: 'Evento não encontrado.' }, 404);

      const cat = await env.DB.prepare(`SELECT id, quota, issued_count, tier FROM ticket_categories WHERE id = ? AND event_id = ?`)
        .bind(parsed.data.categoryId, eventId)
        .first<{ id: string; quota: number; issued_count: number; tier: string }>();
      if (!cat) return json({ error: 'Categoria de ingresso inválida.' }, 404);

      const ticketId = crypto.randomUUID();
      const rawCode = `INV-${randomHex(6).toUpperCase()}`;
      const tokenHash = await sha256Hex(rawCode);
      const countRow = await env.DB.prepare(`SELECT COUNT(*) AS c FROM tickets WHERE event_id = ?`).bind(eventId).first<{ c: number }>();
      const seq = String(Number(countRow?.c || 0) + 1).padStart(4, '0');
      const ticketNumber = `${cat.tier === 'VIP' ? 'VIP' : 'NRM'}-${seq}-${randomHex(2).toUpperCase()}`;

      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO tickets (id, event_id, category_id, user_id, ticket_number, participant_name, participant_email, participant_phone)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          ticketId,
          eventId,
          cat.id,
          authUser.id,
          ticketNumber,
          parsed.data.participantName.trim(),
          parsed.data.participantEmail || null,
          parsed.data.participantPhone || null,
        ),
        env.DB.prepare(`INSERT INTO qr_tokens (id, ticket_id, token_hash, raw_code) VALUES (?, ?, ?, ?)`).bind(
          crypto.randomUUID(),
          ticketId,
          tokenHash,
          rawCode,
        ),
        env.DB.prepare(`UPDATE ticket_categories SET issued_count = issued_count + 1 WHERE id = ?`).bind(cat.id),
      ]);

      return json({ ticketId, ticketNumber, rawCode }, 201);
    }
  }

  if (p === '/api/tickets/validate' && m === 'POST') {
    if (!(await checkRateLimit(env.DB, 'ticket_scan', request, 120, 60 * 1000))) {
      return json({ error: 'Demasiados pedidos.' }, 429);
    }
    const parsed = z
      .object({
        code: z.string().min(3).max(120),
        eventId: z.string().optional(),
      })
      .safeParse(await readJson(request));
    if (!parsed.success) return json({ error: 'Código QR inválido.' }, 400);

    const inputCode = parsed.data.code.trim();
    const tokenHash = await sha256Hex(inputCode);
    const row = await env.DB.prepare(
      `SELECT t.id, t.event_id, t.user_id, t.ticket_number, t.participant_name, t.status, t.used_at,
              tc.name AS category_name, tc.tier, e.title AS event_title
       FROM tickets t
       JOIN qr_tokens q ON q.ticket_id = t.id
       JOIN ticket_categories tc ON tc.id = t.category_id
       JOIN events e ON e.id = t.event_id
       WHERE q.token_hash = ? OR q.raw_code = ? OR t.ticket_number = ?`,
    )
      .bind(tokenHash, inputCode, inputCode)
      .first<Record<string, unknown>>();

    if (!row) return json({ valid: false, result: 'invalid', message: 'Código QR não reconhecido no sistema.' }, 404);
    if (parsed.data.eventId && row.event_id !== parsed.data.eventId) {
      return json({ valid: false, result: 'invalid', message: 'Este ingresso pertence a outro evento.' }, 400);
    }

    const canOperate = ['super_admin', 'admin', 'ticket_operator'].includes(authUser.roleSlug);
    if (!canOperate && row.user_id !== authUser.id) {
      return json({ valid: false, result: 'invalid', message: 'Sem permissão para validar ingressos deste evento.' }, 403);
    }

    const ua = request.headers.get('user-agent') || 'web';
    if (row.status === 'cancelled') {
      await env.DB.prepare(
        `INSERT INTO ticket_scans (id, ticket_id, event_id, operator_user_id, result, device_info) VALUES (?, ?, ?, ?, 'cancelled', ?)`,
      )
        .bind(crypto.randomUUID(), row.id, row.event_id, authUser.id, ua)
        .run();
      return json({ valid: false, result: 'cancelled', ticket: row, message: 'Ingresso cancelado.' }, 409);
    }

    const updateRes = await env.DB.prepare(
      `UPDATE tickets SET status = 'used', used_at = datetime('now'), validated_by = ? WHERE id = ? AND status = 'valid'`,
    )
      .bind(authUser.id, row.id)
      .run();

    if (!updateRes.meta?.changes) {
      await env.DB.prepare(
        `INSERT INTO ticket_scans (id, ticket_id, event_id, operator_user_id, result, device_info) VALUES (?, ?, ?, ?, 'already_used', ?)`,
      )
        .bind(crypto.randomUUID(), row.id, row.event_id, authUser.id, ua)
        .run();
      return json(
        {
          valid: false,
          result: 'already_used',
          ticket: row,
          message: `Entrada recusada: ingresso já validado em ${row.used_at || 'registo anterior'}.`,
        },
        409,
      );
    }

    await env.DB.prepare(
      `INSERT INTO ticket_scans (id, ticket_id, event_id, operator_user_id, result, device_info) VALUES (?, ?, ?, ?, 'accepted', ?)`,
    )
      .bind(crypto.randomUUID(), row.id, row.event_id, authUser.id, ua)
      .run();

    return json({
      valid: true,
      result: 'accepted',
      ticket: { ...row, status: 'used', used_at: new Date().toISOString() },
      message: `Entrada autorizada para ${row.participant_name} (${row.tier}).`,
    });
  }

  // ========================
  // BILLING & PAYMENTS
  // ========================

  if (p === '/api/billing/summary' && m === 'GET') {
    const [profile, payRes, planRes, settingsRes] = await Promise.all([
      loadUserWithPlan(env, authUser.id),
      env.DB.prepare(
        `SELECT p.*, pl.name AS plan_name,
          (SELECT pp.r2_key FROM payment_proofs pp WHERE pp.payment_id = p.id ORDER BY pp.uploaded_at DESC LIMIT 1) AS proof_r2_key
         FROM payments p JOIN plans pl ON pl.id = p.plan_id WHERE p.user_id = ? ORDER BY p.created_at DESC`,
      )
        .bind(authUser.id)
        .all(),
      env.DB.prepare(`SELECT * FROM plans WHERE is_active = 1 ORDER BY sort_order ASC`).all(),
      env.DB.prepare(
        `SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('payment_bank_iban', 'payment_multicaixa_entity')`,
      ).all<{ setting_key: string; setting_value: string }>(),
    ]);
    const settingsMap: Record<string, string> = {};
    for (const r of settingsRes.results) settingsMap[r.setting_key] = r.setting_value;
    return json({
      profile,
      payments: payRes.results,
      plans: planRes.results,
      offlinePayment: {
        mode: 'Pagamento Offline',
        iban: settingsMap.payment_bank_iban || '004000004414822210234',
        accountHolder: 'NELOI A.M. CASSUADA',
        express: settingsMap.payment_multicaixa_entity || '942644781',
      },
    });
  }

  if (p === '/api/billing/payments' && m === 'POST') {
    const parsed = z
      .object({
        planId: z.string().min(1),
        method: z.enum(['bank_transfer', 'multicaixa_express', 'card', 'other']),
        idempotencyKey: z.string().min(8).max(80),
        notes: z.string().max(300).optional(),
      })
      .safeParse(await readJson(request));
    if (!parsed.success) return json({ error: 'Pedido de pagamento inválido.' }, 400);

    const existing = await env.DB.prepare(`SELECT * FROM payments WHERE idempotency_key = ?`)
      .bind(parsed.data.idempotencyKey)
      .first();
    if (existing) return json({ payment: existing, deduplicated: true });

    const plan = await env.DB.prepare(`SELECT id, name, price_monthly, currency FROM plans WHERE id = ? AND is_active = 1`)
      .bind(parsed.data.planId)
      .first<{ id: string; name: string; price_monthly: number; currency: string }>();
    if (!plan) return json({ error: 'Plano não encontrado.' }, 404);

    const paymentId = crypto.randomUUID();
    const refCode = `INV-${Date.now().toString().slice(-6)}-${randomHex(2).toUpperCase()}`;
    await env.DB.prepare(
      `INSERT INTO payments (id, user_id, plan_id, amount, currency, method, reference_code, idempotency_key, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Pendente', ?)`,
    )
      .bind(paymentId, authUser.id, plan.id, plan.price_monthly, plan.currency, parsed.data.method, refCode, parsed.data.idempotencyKey, parsed.data.notes || null)
      .run();

    await logActivity(env, authUser.id, 'payment_created', 'payment', paymentId, { plan: plan.name, amount: plan.price_monthly });
    const created = await env.DB.prepare(`SELECT * FROM payments WHERE id = ?`).bind(paymentId).first();
    return json({ payment: created }, 201);
  }

  const payProofMatch = p.match(/^\/api\/billing\/payments\/([^/]+)\/proof$/);
  if (payProofMatch && m === 'POST') {
    const paymentId = decodeURIComponent(payProofMatch[1]);
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return json({ error: 'Envie o comprovativo em PDF, PNG ou JPG.' }, 400);

    const mimeRule = ALLOWED_UPLOAD_MIME[file.type];
    const dotIdx = file.name.lastIndexOf('.');
    const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
    if (!mimeRule || !mimeRule.ext.includes(ext)) return json({ error: 'Formato de comprovativo não suportado.' }, 400);

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!verifyUploadMagicBytes(bytes, file.type)) {
      return json({ error: 'O conteúdo real do comprovativo não corresponde ao formato declarado.' }, 400);
    }

    const payment = await env.DB.prepare(`SELECT id FROM payments WHERE id = ? AND user_id = ?`)
      .bind(paymentId, authUser.id)
      .first<{ id: string }>();
    if (!payment) return json({ error: 'Pagamento não encontrado.' }, 404);

    const r2Key = `system/proof_${crypto.randomUUID()}${ext}`;
    if (env.MEDIA_BUCKET) {
      await env.MEDIA_BUCKET.put(r2Key, bytes, { httpMetadata: { contentType: file.type } });
    } else {
      if (bytes.byteLength > 1.2 * 1024 * 1024) {
        return json({ error: 'Sem Cloudflare R2 configurado, o comprovativo na base D1 tem limite de 1.2 MB.' }, 413);
      }
      await env.DB.prepare(
        `INSERT INTO media_blobs (r2_key, content_type, data_base64) VALUES (?, ?, ?)`,
      )
        .bind(r2Key, file.type, bytesToBase64(bytes))
        .run();
    }
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO payment_proofs (id, payment_id, r2_key, file_name, mime_type, file_size) VALUES (?, ?, ?, ?, ?, ?)`).bind(
        crypto.randomUUID(),
        payment.id,
        r2Key,
        file.name,
        file.type,
        file.size,
      ),
      env.DB.prepare(`UPDATE payments SET status = 'Em análise', updated_at = datetime('now') WHERE id = ? AND status = 'Pendente'`).bind(
        payment.id,
      ),
    ]);
    return json({ ok: true, r2Key });
  }

  // ========================
  // DASHBOARD STATS
  // ========================

  if (p === '/api/dashboard/overview' && m === 'GET') {
    const uid = authUser.id;
    const [stats, logs] = await Promise.all([
      env.DB.prepare(
        `SELECT
          (SELECT COUNT(*) FROM invitation_projects WHERE user_id = ?) AS total_invitations,
          (SELECT COUNT(*) FROM invitation_projects WHERE user_id = ? AND status = 'published') AS published_invitations,
          (SELECT COUNT(*) FROM invitation_projects WHERE user_id = ? AND status = 'draft') AS draft_invitations,
          (SELECT COALESCE(SUM(view_count), 0) FROM invitations WHERE user_id = ?) AS total_views,
          (SELECT COUNT(*) FROM rsvp_responses r JOIN invitation_projects p ON p.id = r.project_id WHERE p.user_id = ? AND r.attendance = 'confirmed') AS confirmed_rsvps,
          (SELECT COUNT(*) FROM tickets WHERE user_id = ?) AS issued_tickets,
          (SELECT COUNT(*) FROM tickets WHERE user_id = ? AND status = 'used') AS validated_tickets,
          (SELECT COALESCE(SUM(file_size), 0) FROM invitation_media WHERE user_id = ?) AS storage_bytes`,
      )
        .bind(uid, uid, uid, uid, uid, uid, uid, uid)
        .first(),
      env.DB.prepare(`SELECT * FROM activity_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 12`).bind(uid).all(),
    ]);
    return json({ stats, recentLogs: logs.results });
  }

  // ========================
  // MASTER ADMIN PANEL
  // ========================

  if (p.startsWith('/api/admin/')) {
    if (!isAdminUser(authUser)) {
      return json({ error: 'Acesso reservado a administradores.' }, 403);
    }

    if (p === '/api/admin/overview' && m === 'GET') {
      const [metrics, recentAudit] = await Promise.all([
        env.DB.prepare(
          `SELECT
            (SELECT COUNT(*) FROM users WHERE status != 'deleted' AND id != 'user_showcase') AS total_users,
            (SELECT COUNT(*) FROM invitations WHERE is_active = 1) AS active_invitations,
            (SELECT COUNT(*) FROM invitation_projects) AS total_projects,
            (SELECT COUNT(*) FROM invitation_templates WHERE is_personal = 0) AS total_templates,
            (SELECT COUNT(*) FROM payments WHERE status IN ('Pendente', 'Em análise')) AS pending_payments,
            (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'Aprovado') AS approved_revenue,
            (SELECT COUNT(*) FROM rsvp_responses) AS total_rsvps,
            (SELECT COUNT(*) FROM tickets) AS total_tickets`,
        ).first(),
        env.DB.prepare(
          `SELECT a.*, u.email AS user_email FROM activity_logs a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.created_at DESC LIMIT 30`,
        ).all(),
      ]);
      return json({ metrics, recentAudit: recentAudit.results });
    }

    if (p === '/api/admin/users' && m === 'GET') {
      const [users, roles] = await Promise.all([
        env.DB.prepare(
          `SELECT u.id, u.email, u.status, u.email_verified, u.created_at, u.last_login_at,
                  r.id AS role_id, r.slug AS role_slug, r.name AS role_name,
                  p.full_name, p.phone,
                  (SELECT pl.name FROM subscriptions s JOIN plans pl ON pl.id = s.plan_id WHERE s.user_id = u.id AND s.status = 'active' ORDER BY s.created_at DESC LIMIT 1) AS plan_name
           FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN user_profiles p ON p.user_id = u.id
           WHERE u.status != 'deleted' AND u.id != 'user_showcase' ORDER BY u.created_at DESC`,
        ).all(),
        env.DB.prepare(`SELECT * FROM roles`).all(),
      ]);
      return json({ users: users.results, roles: roles.results });
    }

    const adminUserMatch = p.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (adminUserMatch) {
      const targetId = decodeURIComponent(adminUserMatch[1]);
      if (m === 'PATCH') {
        const parsed = z.object({ status: z.enum(['active', 'blocked']).optional(), roleId: z.string().min(1).optional() }).safeParse(await readJson(request));
        if (!parsed.success) return json({ error: 'Dados inválidos.' }, 400);
        const targetUser = await env.DB.prepare(
          `SELECT u.id, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND u.status != 'deleted'`,
        )
          .bind(targetId)
          .first<{ id: string; role_slug: string }>();
        if (!targetUser) return json({ error: 'Utilizador não encontrado.' }, 404);
        if (targetUser.role_slug === 'super_admin' && authUser.roleSlug !== 'super_admin') {
          return json({ error: 'Apenas o Super Admin pode alterar contas de Super Admin.' }, 403);
        }
        if (targetId === authUser.id && parsed.data.status === 'blocked') {
          return json({ error: 'Não pode bloquear a sua própria conta.' }, 400);
        }
        if (parsed.data.roleId) {
          const targetRole = await env.DB.prepare(`SELECT id, slug FROM roles WHERE id = ?`).bind(parsed.data.roleId).first<{ id: string; slug: string }>();
          if (!targetRole) return json({ error: 'Perfil de acesso inválido.' }, 400);
          if (targetRole.slug === 'super_admin' && authUser.roleSlug !== 'super_admin') {
            return json({ error: 'Apenas o Super Admin pode atribuir o perfil Super Admin.' }, 403);
          }
          await env.DB.prepare(`UPDATE users SET role_id = ?, updated_at = datetime('now') WHERE id = ?`).bind(targetRole.id, targetId).run();
        }
        if (parsed.data.status) {
          await env.DB.prepare(`UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?`).bind(parsed.data.status, targetId).run();
        }
        await logActivity(env, authUser.id, 'admin_user_updated', 'user', targetId, parsed.data);
        return json({ ok: true });
      }
      if (m === 'DELETE') {
        if (targetId === authUser.id) return json({ error: 'Não pode eliminar a sua própria conta pelo painel admin.' }, 400);
        const targetUser = await env.DB.prepare(
          `SELECT u.id, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND u.status != 'deleted'`,
        )
          .bind(targetId)
          .first<{ id: string; role_slug: string }>();
        if (!targetUser) return json({ error: 'Utilizador não encontrado.' }, 404);
        if (targetUser.role_slug === 'super_admin' && authUser.roleSlug !== 'super_admin') {
          return json({ error: 'Apenas o Super Admin pode eliminar contas de Super Admin.' }, 403);
        }
        await env.DB.prepare(`UPDATE users SET status = 'deleted', updated_at = datetime('now') WHERE id = ?`).bind(targetId).run();
        await logActivity(env, authUser.id, 'admin_user_deleted', 'user', targetId);
        return json({ ok: true });
      }
    }

    if (p === '/api/admin/invitations' && m === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT p.*, u.email AS owner_email, COALESCE(i.view_count, 0) AS view_count
         FROM invitation_projects p JOIN users u ON u.id = p.user_id LEFT JOIN invitations i ON i.project_id = p.id
         ORDER BY p.updated_at DESC`,
      ).all();
      return json({ invitations: results });
    }

    const adminInvDel = p.match(/^\/api\/admin\/invitations\/([^/]+)$/);
    if (adminInvDel && m === 'DELETE') {
      const id = decodeURIComponent(adminInvDel[1]);
      const row = await env.DB.prepare(`SELECT slug FROM invitation_projects WHERE id = ?`).bind(id).first<{ slug: string }>();
      await env.DB.prepare(`DELETE FROM invitation_projects WHERE id = ?`).bind(id).run();
      if (row) await env.CACHE_KV?.delete(`inv:${row.slug}`);
      await logActivity(env, authUser.id, 'admin_invitation_deleted', 'project', id);
      return json({ ok: true });
    }

    if (p === '/api/admin/templates' && m === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT t.*, c.name AS category_name, c.slug AS category_slug FROM invitation_templates t JOIN template_categories c ON c.id = t.category_id ORDER BY t.created_at DESC`,
      ).all();
      return json({ templates: results });
    }

    if (p === '/api/admin/templates' && m === 'POST') {
      const parsed = z
        .object({
          name: z.string().min(2).max(120),
          description: z.string().min(2).max(300),
          categoryId: z.string().min(1),
          styleTag: z.string().min(2).max(60),
          openingType: z.string().min(2),
          isPremium: z.boolean().default(false),
          previewAccent: z.string().default('#C6A769'),
          schemaJson: z.string().min(10),
        })
        .safeParse(await readJson(request));
      if (!parsed.success) return json({ error: 'Dados do modelo inválidos.' }, 400);
      const id = `tpl_${randomHex(4)}`;
      const slug = `${sanitizeSlug(parsed.data.name)}-${randomHex(2)}`;
      await env.DB.prepare(
        `INSERT INTO invitation_templates (id, slug, category_id, name, description, style_tag, palette_json, opening_type, is_premium, is_active, is_personal, schema_json, preview_accent)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
      )
        .bind(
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
          parsed.data.previewAccent,
        )
        .run();
      await logActivity(env, authUser.id, 'admin_template_created', 'template', id, { name: parsed.data.name });
      return json({ id }, 201);
    }

    const adminTplMatch = p.match(/^\/api\/admin\/templates\/([^/]+)(?:\/(duplicate))?$/);
    if (adminTplMatch) {
      const tplId = decodeURIComponent(adminTplMatch[1]);
      if (adminTplMatch[2] === 'duplicate' && m === 'POST') {
        const tpl = await env.DB.prepare(`SELECT * FROM invitation_templates WHERE id = ?`).bind(tplId).first<Record<string, unknown>>();
        if (!tpl) return json({ error: 'Modelo não encontrado.' }, 404);
        const id = `tpl_${randomHex(4)}`;
        const slug = `${String(tpl.slug)}-${randomHex(2)}`;
        await env.DB.prepare(
          `INSERT INTO invitation_templates (id, slug, category_id, name, description, style_tag, palette_json, opening_type, is_premium, is_active, is_personal, schema_json, preview_accent)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
        )
          .bind(
            id,
            slug,
            tpl.category_id,
            `${String(tpl.name)} (Cópia)`,
            tpl.description,
            tpl.style_tag,
            tpl.palette_json,
            tpl.opening_type,
            tpl.is_premium,
            tpl.schema_json,
            tpl.preview_accent,
          )
          .run();
        return json({ id }, 201);
      }
      if (!adminTplMatch[2] && m === 'PATCH') {
        const parsed = z
          .object({ name: z.string().min(2).optional(), isPremium: z.boolean().optional(), isActive: z.boolean().optional(), openingType: z.string().optional() })
          .safeParse(await readJson(request));
        if (!parsed.success) return json({ error: 'Dados inválidos.' }, 400);
        if (parsed.data.name !== undefined) await env.DB.prepare(`UPDATE invitation_templates SET name = ?, updated_at = datetime('now') WHERE id = ?`).bind(parsed.data.name, tplId).run();
        if (parsed.data.isPremium !== undefined) await env.DB.prepare(`UPDATE invitation_templates SET is_premium = ?, updated_at = datetime('now') WHERE id = ?`).bind(parsed.data.isPremium ? 1 : 0, tplId).run();
        if (parsed.data.isActive !== undefined) await env.DB.prepare(`UPDATE invitation_templates SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).bind(parsed.data.isActive ? 1 : 0, tplId).run();
        if (parsed.data.openingType !== undefined) await env.DB.prepare(`UPDATE invitation_templates SET opening_type = ?, updated_at = datetime('now') WHERE id = ?`).bind(parsed.data.openingType, tplId).run();
        return json({ ok: true });
      }
    }

    if (p === '/api/admin/categories' && m === 'POST') {
      const parsed = z.object({ name: z.string().min(2).max(100), description: z.string().min(2).max(240) }).safeParse(await readJson(request));
      if (!parsed.success) return json({ error: 'Dados da categoria inválidos.' }, 400);
      const slug = sanitizeSlug(parsed.data.name);
      const id = `cat_${slug}`;
      await env.DB.prepare(
        `INSERT INTO template_categories (id, slug, name, description, icon_name, default_fields_json, is_active, sort_order) VALUES (?, ?, ?, ?, 'Sparkles', '[]', 1, 99)`,
      )
        .bind(id, slug, parsed.data.name.trim(), parsed.data.description.trim())
        .run();
      return json({ id, slug }, 201);
    }

    const adminCatPatch = p.match(/^\/api\/admin\/categories\/([^/]+)$/);
    if (adminCatPatch && m === 'PATCH') {
      const id = decodeURIComponent(adminCatPatch[1]);
      const parsed = z.object({ isActive: z.boolean().optional(), name: z.string().min(2).max(100).optional() }).safeParse(await readJson(request));
      if (!parsed.success) return json({ error: 'Dados inválidos.' }, 400);
      if (parsed.data.isActive !== undefined) await env.DB.prepare(`UPDATE template_categories SET is_active = ? WHERE id = ?`).bind(parsed.data.isActive ? 1 : 0, id).run();
      if (parsed.data.name) await env.DB.prepare(`UPDATE template_categories SET name = ? WHERE id = ?`).bind(parsed.data.name.trim(), id).run();
      return json({ ok: true });
    }

    const adminPresetPatch = p.match(/^\/api\/admin\/presets\/([^/]+)$/);
    if (adminPresetPatch && m === 'PATCH') {
      const id = decodeURIComponent(adminPresetPatch[1]);
      const parsed = z.object({ minPlanSlug: z.enum(['free', 'essencial', 'premium', 'pro']).optional(), isActive: z.boolean().optional() }).safeParse(await readJson(request));
      if (!parsed.success) return json({ error: 'Dados inválidos.' }, 400);
      if (parsed.data.minPlanSlug) await env.DB.prepare(`UPDATE animation_presets SET min_plan_slug = ? WHERE id = ?`).bind(parsed.data.minPlanSlug, id).run();
      if (parsed.data.isActive !== undefined) await env.DB.prepare(`UPDATE animation_presets SET is_active = ? WHERE id = ?`).bind(parsed.data.isActive ? 1 : 0, id).run();
      return json({ ok: true });
    }

    const adminPlanPatch = p.match(/^\/api\/admin\/plans\/([^/]+)$/);
    if (adminPlanPatch && m === 'PATCH') {
      const id = decodeURIComponent(adminPlanPatch[1]);
      const parsed = z
        .object({
          name: z.string().min(2).optional(),
          priceMonthly: z.number().int().min(0).optional(),
          maxInvitations: z.number().int().min(1).optional(),
          maxStorageMb: z.number().int().min(10).optional(),
          maxFileSizeMb: z.number().int().min(1).optional(),
          removeWatermark: z.boolean().optional(),
          allowTickets: z.boolean().optional(),
        })
        .safeParse(await readJson(request));
      if (!parsed.success) return json({ error: 'Valores de plano inválidos.' }, 400);
      const d = parsed.data;
      if (d.name !== undefined) await env.DB.prepare(`UPDATE plans SET name = ?, updated_at = datetime('now') WHERE id = ?`).bind(d.name, id).run();
      if (d.priceMonthly !== undefined) await env.DB.prepare(`UPDATE plans SET price_monthly = ?, updated_at = datetime('now') WHERE id = ?`).bind(d.priceMonthly, id).run();
      if (d.maxInvitations !== undefined) await env.DB.prepare(`UPDATE plans SET max_invitations = ?, updated_at = datetime('now') WHERE id = ?`).bind(d.maxInvitations, id).run();
      if (d.maxStorageMb !== undefined) await env.DB.prepare(`UPDATE plans SET max_storage_mb = ?, updated_at = datetime('now') WHERE id = ?`).bind(d.maxStorageMb, id).run();
      if (d.maxFileSizeMb !== undefined) await env.DB.prepare(`UPDATE plans SET max_file_size_mb = ?, updated_at = datetime('now') WHERE id = ?`).bind(d.maxFileSizeMb, id).run();
      if (d.removeWatermark !== undefined) await env.DB.prepare(`UPDATE plans SET remove_watermark = ?, updated_at = datetime('now') WHERE id = ?`).bind(d.removeWatermark ? 1 : 0, id).run();
      if (d.allowTickets !== undefined) await env.DB.prepare(`UPDATE plans SET allow_tickets = ?, updated_at = datetime('now') WHERE id = ?`).bind(d.allowTickets ? 1 : 0, id).run();
      await logActivity(env, authUser.id, 'admin_plan_updated', 'plan', id, d);
      return json({ ok: true });
    }

    if (p === '/api/admin/payments' && m === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT p.*, u.email AS user_email, pr.full_name AS user_name, pl.name AS plan_name,
                (SELECT pp.r2_key FROM payment_proofs pp WHERE pp.payment_id = p.id ORDER BY pp.uploaded_at DESC LIMIT 1) AS proof_r2_key
         FROM payments p JOIN users u ON u.id = p.user_id LEFT JOIN user_profiles pr ON pr.user_id = p.user_id JOIN plans pl ON pl.id = p.plan_id
         ORDER BY p.created_at DESC`,
      ).all();
      return json({ payments: results });
    }

    const adminPayReview = p.match(/^\/api\/admin\/payments\/([^/]+)\/review$/);
    if (adminPayReview && m === 'POST') {
      const paymentId = decodeURIComponent(adminPayReview[1]);
      const parsed = z
        .object({ status: z.enum(['Aprovado', 'Recusado', 'Reembolsado', 'Expirado']), notes: z.string().max(300).optional() })
        .safeParse(await readJson(request));
      if (!parsed.success) return json({ error: 'Estado inválido.' }, 400);

      const payment = await env.DB.prepare(`SELECT id, user_id, plan_id, status FROM payments WHERE id = ?`)
        .bind(paymentId)
        .first<{ id: string; user_id: string; plan_id: string; status: string }>();
      if (!payment) return json({ error: 'Pagamento não encontrado.' }, 404);
      if (payment.status === 'Aprovado' && parsed.data.status === 'Aprovado') {
        return json({ ok: true, idempotent: true, message: 'Pagamento já havia sido aprovado anteriormente.' });
      }

      const stmts = [
        env.DB.prepare(
          `UPDATE payments SET status = ?, notes = COALESCE(?, notes), reviewed_by = ?, reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
        ).bind(parsed.data.status, parsed.data.notes || null, authUser.id, payment.id),
      ];

      if (parsed.data.status === 'Aprovado') {
        const existingSub = await env.DB.prepare(`SELECT id FROM subscriptions WHERE payment_id = ?`).bind(payment.id).first();
        if (!existingSub) {
          const expires = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
          stmts.push(
            env.DB.prepare(`UPDATE subscriptions SET status = 'expired', updated_at = datetime('now') WHERE user_id = ? AND status = 'active'`).bind(
              payment.user_id,
            ),
            env.DB.prepare(`INSERT INTO subscriptions (id, user_id, plan_id, status, expires_at, payment_id) VALUES (?, ?, ?, 'active', ?, ?)`).bind(
              crypto.randomUUID(),
              payment.user_id,
              payment.plan_id,
              expires,
              payment.id,
            ),
          );
        }
        stmts.push(
          env.DB.prepare(`INSERT INTO notifications (id, user_id, title, body) VALUES (?, ?, ?, ?)`).bind(
            crypto.randomUUID(),
            payment.user_id,
            'Subscrição Activada',
            'O seu pagamento foi aprovado e o novo plano encontra-se activo.',
          ),
        );
      }

      await env.DB.batch(stmts);
      await logActivity(env, authUser.id, 'admin_payment_reviewed', 'payment', payment.id, { status: parsed.data.status });
      return json({ ok: true });
    }

    if (p === '/api/admin/subscriptions' && m === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT s.*, u.email AS user_email, pl.name AS plan_name FROM subscriptions s JOIN users u ON u.id = s.user_id JOIN plans pl ON pl.id = s.plan_id ORDER BY s.created_at DESC`,
      ).all();
      return json({ subscriptions: results });
    }

    const adminSubPatch = p.match(/^\/api\/admin\/subscriptions\/([^/]+)$/);
    if (adminSubPatch && m === 'PATCH') {
      const id = decodeURIComponent(adminSubPatch[1]);
      const parsed = z.object({ status: z.enum(['active', 'suspended', 'expired', 'cancelled']) }).safeParse(await readJson(request));
      if (!parsed.success) return json({ error: 'Estado inválido.' }, 400);
      await env.DB.prepare(`UPDATE subscriptions SET status = ?, updated_at = datetime('now') WHERE id = ?`).bind(parsed.data.status, id).run();
      await logActivity(env, authUser.id, 'admin_subscription_updated', 'subscription', id, parsed.data);
      return json({ ok: true });
    }

    if (p === '/api/admin/media' && m === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT m.*, u.email AS owner_email FROM invitation_media m JOIN users u ON u.id = m.user_id ORDER BY m.created_at DESC LIMIT 100`,
      ).all();
      return json({ items: results });
    }

    if (p === '/api/admin/tickets' && m === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT e.*, u.email AS owner_email,
          (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id) AS total_tickets,
          (SELECT COUNT(*) FROM tickets t WHERE t.event_id = e.id AND t.status = 'used') AS validated_tickets
         FROM events e JOIN users u ON u.id = e.user_id ORDER BY e.created_at DESC`,
      ).all();
      return json({ events: results });
    }

    if (p === '/api/admin/settings' && m === 'PATCH') {
      const parsed = z.record(z.string(), z.string().max(1000)).safeParse(await readJson(request));
      if (!parsed.success) return json({ error: 'Configurações inválidas.' }, 400);
      const invalidKey = Object.keys(parsed.data).find((k) => !ALLOWED_SETTING_KEYS.has(k));
      if (invalidKey) return json({ error: `Chave de configuração não permitida: ${invalidKey}` }, 400);

      const stmts = Object.entries(parsed.data).map(([k, v]) =>
        env.DB.prepare(
          `INSERT INTO system_settings (setting_key, setting_value, updated_by, updated_at)
           VALUES (?, ?, ?, datetime('now'))
           ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_by = excluded.updated_by, updated_at = datetime('now')`,
        ).bind(k, v, authUser.id),
      );
      if (stmts.length > 0) await env.DB.batch(stmts);
      await env.CACHE_KV?.delete('public_settings');
      await logActivity(env, authUser.id, 'admin_settings_updated', 'system_settings', 'global');
      return json({ ok: true });
    }
  }

  return json({ error: `Endpoint não encontrado: ${m} ${p}` }, 404);
}
