import { D1_SCHEMA_STATEMENTS, D1_SEED_STATEMENTS, D1_UPGRADE_STATEMENTS } from './schemaAndSeed.ts';
import type { D1Database } from './types.ts';

let readyPromise: Promise<void> | null = null;

async function runBatchesByByteBudget(
  db: D1Database,
  statements: readonly string[],
  maxBatchStatements = 10,
  maxBatchChars = 45_000,
): Promise<void> {
  let batch: ReturnType<D1Database['prepare']>[] = [];
  let currentChars = 0;

  for (const sql of statements) {
    if (batch.length > 0 && (batch.length >= maxBatchStatements || currentChars + sql.length > maxBatchChars)) {
      await db.batch(batch);
      batch = [];
      currentChars = 0;
    }
    batch.push(db.prepare(sql));
    currentChars += sql.length;
  }

  if (batch.length > 0) {
    await db.batch(batch);
  }
}

async function ensureGuestsCheckedInColumn(db: D1Database): Promise<void> {
  try {
    const row = await db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'guests' LIMIT 1`)
      .first<{ sql: string }>();
    if (row?.sql && !/\bchecked_in_at\b/i.test(row.sql)) {
      await db.prepare(`ALTER TABLE guests ADD COLUMN checked_in_at TEXT`).run();
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/duplicate column name/i.test(msg)) {
      throw err;
    }
  }
}

async function bootstrapD1(db: D1Database): Promise<void> {
  const existing = await db
    .prepare(
      `SELECT COUNT(*) AS c FROM sqlite_master
       WHERE type = 'table'
         AND name NOT LIKE '_cf_%'
         AND name NOT LIKE 'd1_%'
         AND name NOT LIKE 'sqlite_%'`,
    )
    .first<{ c: number }>();

  const hasMediaBlobs = await db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'media_blobs' LIMIT 1`)
    .first<{ name: string }>();

  if (Number(existing?.c || 0) < 29 || !hasMediaBlobs) {
    await runBatchesByByteBudget(db, D1_SCHEMA_STATEMENTS, 12, 45_000);
  }

  await ensureGuestsCheckedInColumn(db);

  const counts = await db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM roles) AS roles_count,
        (SELECT COUNT(*) FROM plans) AS plans_count,
        (SELECT COUNT(*) FROM template_categories) AS categories_count,
        (SELECT COUNT(*) FROM invitation_templates WHERE is_personal = 0) AS templates_count`,
    )
    .first<{
      roles_count: number;
      plans_count: number;
      categories_count: number;
      templates_count: number;
    }>();

  if (
    !counts ||
    Number(counts.roles_count) < 5 ||
    Number(counts.plans_count) < 3 ||
    Number(counts.categories_count) < 13 ||
    Number(counts.templates_count) < 29
  ) {
    await runBatchesByByteBudget(db, D1_SEED_STATEMENTS, 8, 45_000);
  }

  const outdated = await db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM plans WHERE currency = 'EUR' OR name = 'Pro / Business') AS old_plans,
        (SELECT COUNT(*) FROM system_settings WHERE setting_key = 'currency' AND setting_value = 'EUR') AS old_currency,
        (SELECT COUNT(*) FROM system_settings WHERE setting_key IN ('payment_bank_iban', 'payment_multicaixa_entity') AND (setting_value LIKE '%Banco Invitta%' OR setting_value LIKE '%10542%' OR setting_value LIKE 'PT50%' OR setting_value LIKE 'AO06 0040 0000 4567%')) AS old_payment_settings,
        (SELECT COUNT(*) FROM invitation_templates WHERE is_personal = 0 AND schema_json LIKE '%Galeria Visual%') AS old_templates,
        (SELECT COUNT(*) FROM invitations WHERE id = 'inv_demo_ana_miguel' AND published_json LIKE '%Galeria Visual%') AS old_demos`,
    )
    .first<{
      old_plans: number;
      old_currency: number;
      old_payment_settings: number;
      old_templates: number;
      old_demos: number;
    }>();

  if (
    outdated &&
    (Number(outdated.old_plans) > 0 ||
      Number(outdated.old_currency) > 0 ||
      Number(outdated.old_payment_settings) > 0 ||
      Number(outdated.old_templates) > 0 ||
      Number(outdated.old_demos) > 0)
  ) {
    await runBatchesByByteBudget(db, D1_UPGRADE_STATEMENTS, 8, 45_000);
  }
}

/**
 * Garante automaticamente que todas as 29 tabelas, índices e dados iniciais
 * existem na base de dados Cloudflare D1 ligada ao Worker (`env.DB`).
 * Executa apenas uma vez por instância/arranque se faltarem tabelas ou seeds.
 */
export async function ensureD1Ready(db: D1Database): Promise<void> {
  if (!readyPromise) {
    readyPromise = bootstrapD1(db).catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}
