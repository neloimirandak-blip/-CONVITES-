/**
 * INVITTA STUDIO — Cloudflare Workers Entry Point
 * Conecta nativamente com D1 (DB), R2 (MEDIA_BUCKET), KV (CACHE_KV) e Static Assets (ASSETS).
 */

export interface Env {
  DB: {
    prepare(query: string): {
      bind(...values: unknown[]): {
        first<T = unknown>(): Promise<T | null>;
        all<T = unknown>(): Promise<{ results: T[] }>;
        run(): Promise<{ success: boolean }>;
      };
    };
  };
  MEDIA_BUCKET: {
    get(key: string): Promise<{ body: ReadableStream; httpMetadata?: { contentType?: string } } | null>;
    put(key: string, value: ReadableStream | ArrayBuffer | string, options?: { httpMetadata?: { contentType?: string } }): Promise<void>;
    delete(key: string): Promise<void>;
  };
  CACHE_KV: {
    get(key: string, type?: 'text' | 'json'): Promise<unknown>;
    put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
    delete(key: string): Promise<void>;
  };
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  SESSION_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
  ADMIN_PASSCODE?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Public invitation cache via Cloudflare KV + D1 fallback
    if (url.pathname.startsWith('/api/public/invitations/') && request.method === 'GET') {
      const slug = url.pathname.replace('/api/public/invitations/', '').replace(/[^a-zA-Z0-9-_]/g, '');
      const cacheKey = `inv:${slug}`;
      const cached = await env.CACHE_KV.get(cacheKey, 'json');
      if (cached) {
        return Response.json(cached, {
          headers: { 'Cache-Control': 'public, max-age=60', 'X-Invitta-Cache': 'KV-HIT' },
        });
      }
      const row = await env.DB.prepare(
        `SELECT id, slug, title, category_slug, published_json, visibility, view_count FROM invitations WHERE slug = ? AND is_active = 1`
      )
        .bind(slug)
        .first();
      if (!row) return Response.json({ error: 'Convite não encontrado' }, { status: 404 });
      await env.CACHE_KV.put(cacheKey, JSON.stringify(row), { expirationTtl: 120 });
      return Response.json(row, {
        headers: { 'Cache-Control': 'public, max-age=60', 'X-Invitta-Cache': 'D1-MISS' },
      });
    }

    // Serve R2 objects safely
    if (url.pathname.startsWith('/r2/') && request.method === 'GET') {
      const key = decodeURIComponent(url.pathname.slice(4));
      if (!key || key.includes('..')) return new Response('Invalid key', { status: 400 });
      const obj = await env.MEDIA_BUCKET.get(key);
      if (!obj) return new Response('Not Found', { status: 404 });
      return new Response(obj.body, {
        headers: {
          'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
    }

    return env.ASSETS.fetch(request);
  },
};
