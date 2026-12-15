import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { seedDatabase } from '../../database/seeds/seed.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'invitta.db');
export const R2_BASE_DIR = path.resolve(process.cwd(), 'storage', 'r2');

let dbInstance: Database.Database | null = null;

function openAndInitDb(): Database.Database {
  const db = new Database(DB_PATH);
  db.pragma('busy_timeout = 5000');
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');

  const migrationPath = path.resolve(process.cwd(), 'database', 'migrations', '0001_initial.sql');
  const migrationSql = fs.readFileSync(migrationPath, 'utf-8');
  db.exec(migrationSql);

  // Ensure newer columns exist on pre-existing local SQLite databases
  const guestCols = db.prepare(`PRAGMA table_info(guests)`).all() as Array<{ name: string }>;
  if (!guestCols.some((c) => c.name === 'checked_in_at')) {
    db.exec(`ALTER TABLE guests ADD COLUMN checked_in_at TEXT;`);
  }

  seedDatabase(db);
  return db;
}

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(R2_BASE_DIR, { recursive: true });

  const prefixes = [
    'users',
    'invitations',
    'templates',
    'media/images',
    'media/videos',
    'media/audio',
    'media/backgrounds',
    'tickets',
    'system',
  ];
  for (const prefix of prefixes) {
    fs.mkdirSync(path.join(R2_BASE_DIR, prefix), { recursive: true });
  }

  try {
    dbInstance = openAndInitDb();
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'SQLITE_CORRUPT' || code === 'SQLITE_NOTADB') {
      for (const suffix of ['', '-wal', '-shm']) {
        const p = `${DB_PATH}${suffix}`;
        if (fs.existsSync(p)) {
          fs.rmSync(p, { force: true });
        }
      }
      dbInstance = openAndInitDb();
    } else {
      throw err;
    }
  }
  return dbInstance;
}

// In-memory KV-compatible TTL cache (mirrors Cloudflare KV behavior in local Node runtime)
interface CacheEntry {
  value: string;
  expiresAt: number;
}
const kvStore = new Map<string, CacheEntry>();

export const kvCache = {
  get<T = unknown>(key: string): T | null {
    const entry = kvStore.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      kvStore.delete(key);
      return null;
    }
    return JSON.parse(entry.value) as T;
  },
  set(key: string, value: unknown, ttlSeconds = 120): void {
    kvStore.set(key, {
      value: JSON.stringify(value),
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  },
  del(key: string): void {
    kvStore.delete(key);
  },
};
