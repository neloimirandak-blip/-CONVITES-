/**
 * INVITTA STUDIO — Cloudflare Workers Entry Point
 * Conecta nativamente com D1 (DB), R2 (MEDIA_BUCKET), KV (CACHE_KV) e Static Assets (ASSETS).
 */

import { authenticateRequest, handleApiRequest } from './cf/api.ts';
import { ensureD1Ready } from './cf/bootstrap.ts';
import { base64ToBytes, escapeHtml, sanitizeSlug } from './cf/security.ts';
import type { Env } from './cf/types.ts';

export type { Env };

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function handleR2Request(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== 'GET') {
    return new Response('Method Not Allowed', { status: 405 });
  }
  let decodedKey = '';
  try {
    decodedKey = decodeURIComponent(url.pathname.slice(4)).replace(/^\/+/, '');
  } catch {
    return new Response('Caminho inválido', { status: 400 });
  }
  if (!decodedKey || decodedKey.includes('\0') || decodedKey.includes('..')) {
    return new Response('Objecto não encontrado', { status: 404 });
  }

  const mediaRow = await env.DB.prepare(`SELECT user_id, is_public FROM invitation_media WHERE r2_key = ? LIMIT 1`)
    .bind(decodedKey)
    .first<{ user_id: string; is_public: number }>();

  const isPrivate = decodedKey.startsWith('system/') || (mediaRow !== null && mediaRow.is_public === 0);
  if (isPrivate) {
    const auth = await authenticateRequest(request, env, false);
    if (auth.errorResponse || !auth.user) {
      return auth.errorResponse || new Response('Unauthorized', { status: 401 });
    }
    const isAdmin = auth.user.roleSlug === 'super_admin' || auth.user.roleSlug === 'admin';
    const ownsProof = Boolean(
      await env.DB.prepare(
        `SELECT pp.id FROM payment_proofs pp JOIN payments p ON p.id = pp.payment_id WHERE pp.r2_key = ? AND p.user_id = ? LIMIT 1`,
      )
        .bind(decodedKey, auth.user.id)
        .first(),
    );
    const ownsMedia = mediaRow?.user_id === auth.user.id;
    if (!isAdmin && !ownsProof && !ownsMedia) {
      return Response.json({ error: 'Sem permissão para visualizar este documento.' }, { status: 403 });
    }
  }

  const obj = env.MEDIA_BUCKET ? await env.MEDIA_BUCKET.get(decodedKey) : null;
  if (obj) {
    return new Response(obj.body, {
      headers: {
        'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
        'Cache-Control': isPrivate ? 'private, no-store' : 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const blob = await env.DB.prepare(`SELECT content_type, data_base64 FROM media_blobs WHERE r2_key = ? LIMIT 1`)
    .bind(decodedKey)
    .first<{ content_type: string; data_base64: string }>();

  if (!blob) {
    return new Response('Objecto não encontrado', { status: 404 });
  }

  return new Response(base64ToBytes(blob.data_base64), {
    headers: {
      'Content-Type': blob.content_type || 'application/octet-stream',
      'Cache-Control': isPrivate ? 'private, no-store' : 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function handlePublicInvitationHtml(request: Request, env: Env, url: URL, rawSlug: string): Promise<Response> {
  const indexRes = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), { method: 'GET' }));
  let html = await indexRes.text();

  const slug = sanitizeSlug(rawSlug);
  const inv = await env.DB.prepare(`SELECT title, og_title, og_description FROM invitations WHERE slug = ? AND is_active = 1`)
    .bind(slug)
    .first<{ title: string; og_title: string; og_description: string }>();

  if (inv) {
    const guestParam = url.searchParams.get('convidado')?.trim();
    const safeTitle = escapeHtml(
      guestParam ? `${inv.og_title || inv.title} · Para ${guestParam} — INVITTA STUDIO` : `${inv.og_title || inv.title} — INVITTA STUDIO`,
    );
    const safeDesc = escapeHtml(inv.og_description || 'Convite Digital Cinematográfico');
    html = html
      .replace(/<title>.*?<\/title>/, `<title>${safeTitle}</title>`)
      .replace(/<meta name="description" content=".*?" \/>/, `<meta name="description" content="${safeDesc}" />`)
      .replace(/<meta property="og:title" content=".*?" \/>/, `<meta property="og:title" content="${safeTitle}" />`)
      .replace(/<meta property="og:description" content=".*?" \/>/, `<meta property="og:description" content="${safeDesc}" />`);
  }

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    try {
      if (url.pathname.startsWith('/api/')) {
        await ensureD1Ready(env.DB);
        const res = await handleApiRequest(request, env);
        return withSecurityHeaders(res);
      }

      if (url.pathname.startsWith('/r2/')) {
        await ensureD1Ready(env.DB);
        return await handleR2Request(request, env, url);
      }

      const inviteMatch = url.pathname.match(/^\/i\/([^/?#]+)$/);
      if (inviteMatch && request.method === 'GET') {
        await ensureD1Ready(env.DB);
        return await handlePublicInvitationHtml(request, env, url, decodeURIComponent(inviteMatch[1]));
      }

      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status === 404 && request.method === 'GET' && !url.pathname.includes('.')) {
        const fallbackRes = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), { method: 'GET' }));
        return withSecurityHeaders(fallbackRes);
      }
      return withSecurityHeaders(assetRes);
    } catch (err) {
      console.error('Worker unhandled error:', err);
      return Response.json(
        { error: 'Erro interno no servidor Cloudflare Worker.' },
        { status: 500 },
      );
    }
  },
};
