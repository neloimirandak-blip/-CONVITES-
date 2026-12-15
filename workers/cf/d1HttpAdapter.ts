import type { D1Database, D1PreparedStatement, D1Result } from './types.ts';

export interface D1HttpConfig {
  accountId: string;
  databaseId: string;
  apiToken: string;
  email?: string;
}

export interface D1AuthDiagnostic {
  configured: boolean;
  connected: boolean;
  reason?: string;
  tokenLooksLikeGlobalKey?: boolean;
  tokenVerified?: boolean;
  accessibleAccountIds?: string[];
}

interface CloudflareD1ApiResponse<T = Record<string, unknown>> {
  success: boolean;
  errors?: Array<{ code?: number; message?: string }>;
  result?: D1Result<T>[];
}

export function sanitizeCloudflareToken(raw: string): string {
  return raw
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .replace(/^Bearer\s+/i, '')
    .replace(/[\r\n\t]/g, '')
    .trim();
}

function buildAuthHeaders(token: string, email?: string, useGlobalKey = false): Record<string, string> {
  if (useGlobalKey && email) {
    return {
      'X-Auth-Email': email,
      'X-Auth-Key': token,
      'Content-Type': 'application/json',
    };
  }
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

class D1HttpPreparedStatement implements D1PreparedStatement {
  readonly sql: string;
  readonly params: unknown[];
  private readonly executeBatch: <T>(queries: Array<{ sql: string; params: unknown[] }>) => Promise<D1Result<T>[]>;

  constructor(
    sql: string,
    params: unknown[],
    executeBatch: <T>(queries: Array<{ sql: string; params: unknown[] }>) => Promise<D1Result<T>[]>,
  ) {
    this.sql = sql;
    this.params = params;
    this.executeBatch = executeBatch;
  }

  bind(...values: unknown[]): D1PreparedStatement {
    const normalized = values.map((v) => (v === undefined ? null : v));
    return new D1HttpPreparedStatement(this.sql, normalized, this.executeBatch);
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const [res] = await this.executeBatch<Record<string, unknown>>([{ sql: this.sql, params: this.params }]);
    const row = res?.results?.[0];
    if (!row) return null;
    if (colName !== undefined) {
      return (row[colName] as T) ?? null;
    }
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const [res] = await this.executeBatch<T>([{ sql: this.sql, params: this.params }]);
    return res || { results: [], success: true };
  }

  async run(): Promise<D1Result> {
    const [res] = await this.executeBatch<Record<string, unknown>>([{ sql: this.sql, params: this.params }]);
    return res || { results: [], success: true };
  }
}

export function createD1HttpDatabase(config: D1HttpConfig): D1Database {
  const token = sanitizeCloudflareToken(config.apiToken);
  const email = config.email?.trim();
  const looksLikeGlobalKey = /^[a-f0-9]{37}$/i.test(token);
  let preferGlobalKey = Boolean(looksLikeGlobalKey && email);

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
    config.accountId,
  )}/d1/database/${encodeURIComponent(config.databaseId)}/query`;

  async function sendRequest<T>(body: string, useGlobalKey: boolean): Promise<{ ok: boolean; status: number; data: CloudflareD1ApiResponse<T> }> {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: buildAuthHeaders(token, email, useGlobalKey),
      body,
    });
    const data = (await response.json()) as CloudflareD1ApiResponse<T>;
    return { ok: response.ok, status: response.status, data };
  }

  async function executeBatch<T = Record<string, unknown>>(
    queries: Array<{ sql: string; params: unknown[] }>,
  ): Promise<D1Result<T>[]> {
    const body =
      queries.length === 1
        ? JSON.stringify({ sql: queries[0].sql, params: queries[0].params })
        : JSON.stringify({ batch: queries });

    let attempt = await sendRequest<T>(body, preferGlobalKey);

    if ((!attempt.ok || !attempt.data.success) && !preferGlobalKey && email) {
      const globalAttempt = await sendRequest<T>(body, true);
      if (globalAttempt.ok && globalAttempt.data.success) {
        preferGlobalKey = true;
        attempt = globalAttempt;
      }
    }

    if (!attempt.ok || !attempt.data.success) {
      const details =
        attempt.data.errors?.map((e) => `${e.code ?? 'D1'}: ${e.message ?? 'Erro'}`).join('; ') ||
        `HTTP ${attempt.status}`;
      throw new Error(`Cloudflare D1 API error: ${details}`);
    }

    return attempt.data.result || [];
  }

  return {
    prepare(query: string): D1PreparedStatement {
      return new D1HttpPreparedStatement(query, [], executeBatch);
    },

    async batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      if (statements.length === 0) return [];
      const payload = statements.map((stmt) => {
        const s = stmt as D1HttpPreparedStatement;
        return { sql: s.sql, params: s.params };
      });
      return executeBatch<T>(payload);
    },

    async exec(query: string): Promise<{ count: number; duration: number }> {
      const results = await executeBatch([{ sql: query, params: [] }]);
      const duration = results.reduce((acc, r) => acc + Number(r.meta?.duration || 0), 0);
      return { count: results.length, duration };
    },
  };
}

export async function diagnoseCloudflareD1Auth(config: D1HttpConfig, rawError: string): Promise<D1AuthDiagnostic> {
  const token = sanitizeCloudflareToken(config.apiToken);
  const tokenLooksLikeGlobalKey = /^[a-f0-9]{37}$/i.test(token);

  if (!token) {
    return { configured: false, connected: false, reason: 'CLOUDFLARE_API_TOKEN vazio.' };
  }

  if (tokenLooksLikeGlobalKey && !config.email) {
    return {
      configured: true,
      connected: false,
      tokenLooksLikeGlobalKey: true,
      tokenVerified: false,
      reason:
        'O valor em CLOUDFLARE_API_TOKEN parece uma Global API Key (37 hex) em vez de um API Token (Bearer), ou falta definir CLOUDFLARE_EMAIL. Crie um API Token com permissão Account · D1 · Edit.',
    };
  }

  try {
    const [userVerify, accVerify, accList] = await Promise.all([
      fetch('https://api.cloudflare.com/client/v4/user/tokens/verify', {
        headers: { Authorization: `Bearer ${token}` },
      }).then((r) => r.json() as Promise<{ success?: boolean }>),
      fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.accountId)}/tokens/verify`, {
        headers: { Authorization: `Bearer ${token}` },
      }).then((r) => r.json() as Promise<{ success?: boolean }>),
      fetch('https://api.cloudflare.com/client/v4/accounts', {
        headers: { Authorization: `Bearer ${token}` },
      }).then((r) => r.json() as Promise<{ success?: boolean; result?: Array<{ id: string }> }>),
    ]);

    const tokenVerified = Boolean(userVerify?.success || accVerify?.success);
    const accessibleAccountIds = (accList?.result || []).map((a) => a.id);

    if (!tokenVerified) {
      return {
        configured: true,
        connected: false,
        tokenLooksLikeGlobalKey,
        tokenVerified: false,
        reason:
          'O token em CLOUDFLARE_API_TOKEN foi rejeitado pela Cloudflare (inválido, expirado ou revogado). Gere um novo API Token com permissão Account · D1 · Edit.',
      };
    }

    if (accessibleAccountIds.length > 0 && !accessibleAccountIds.includes(config.accountId)) {
      return {
        configured: true,
        connected: false,
        tokenVerified: true,
        accessibleAccountIds,
        reason: `O token é válido, mas pertence à(s) conta(s) [${accessibleAccountIds.join(', ')}] e não tem acesso ao Account ID ${config.accountId}.`,
      };
    }

    return {
      configured: true,
      connected: false,
      tokenVerified: true,
      accessibleAccountIds,
      reason: `O token é válido mas não tem permissão D1:Edit na base ${config.databaseId} (${rawError}). Edite o token na Cloudflare e adicione Account · D1 · Edit.`,
    };
  } catch {
    return {
      configured: true,
      connected: false,
      tokenLooksLikeGlobalKey,
      reason: rawError,
    };
  }
}
