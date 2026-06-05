import Database from 'better-sqlite3';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

import { decrypt, encrypt } from './crypto.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface TenantRow {
  id: string;
  telegram_user_id: string;
  provider: string;
  account_label: string;
  created_at: number;
}

export interface TenantStore {
  createTenant(input: {
    telegramUserId: string;
    provider: string;
    accountLabel: string;
  }): TenantRow;
  getTenantByTelegramUser(telegramUserId: string): TenantRow | null;
  getTenantById(id: string): TenantRow | null;
  saveCredentials(tenantId: string, provider: string, creds: unknown): void;
  loadCredentials<T = unknown>(tenantId: string): T | null;
  deleteTenant(tenantId: string): void;
  close(): void;
}

export function openTenantStore(dbPath: string): TenantStore {
  const dir = dirname(dbPath);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  // Load schema. Schema file is sibling to this compiled module; we also
  // ship it inline for safety when bundled.
  const schemaPath = join(__dirname, 'schema.sql');
  let schemaSql: string;
  try {
    schemaSql = readFileSync(schemaPath, 'utf8');
  } catch {
    schemaSql = INLINE_SCHEMA;
  }
  db.exec(schemaSql);

  const stmts = {
    insertTenant: db.prepare(
      `INSERT INTO tenants (id, telegram_user_id, provider, account_label, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ),
    getByTg: db.prepare(
      `SELECT * FROM tenants WHERE telegram_user_id = ? ORDER BY created_at DESC LIMIT 1`,
    ),
    getById: db.prepare(`SELECT * FROM tenants WHERE id = ?`),
    upsertCreds: db.prepare(
      `INSERT INTO credentials (tenant_id, provider, encrypted_blob, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(tenant_id) DO UPDATE SET
         provider = excluded.provider,
         encrypted_blob = excluded.encrypted_blob,
         created_at = excluded.created_at`,
    ),
    getCreds: db.prepare(`SELECT encrypted_blob FROM credentials WHERE tenant_id = ?`),
    deleteTenant: db.prepare(`DELETE FROM tenants WHERE id = ?`),
  };

  return {
    createTenant({ telegramUserId, provider, accountLabel }) {
      const id = randomUUID();
      const now = Date.now();
      stmts.insertTenant.run(id, telegramUserId, provider, accountLabel, now);
      return {
        id,
        telegram_user_id: telegramUserId,
        provider,
        account_label: accountLabel,
        created_at: now,
      };
    },
    getTenantByTelegramUser(telegramUserId) {
      const row = stmts.getByTg.get(telegramUserId) as TenantRow | undefined;
      return row ?? null;
    },
    getTenantById(id) {
      const row = stmts.getById.get(id) as TenantRow | undefined;
      return row ?? null;
    },
    saveCredentials(tenantId, provider, creds) {
      const blob = encrypt(JSON.stringify(creds));
      stmts.upsertCreds.run(tenantId, provider, blob, Date.now());
    },
    loadCredentials<T = unknown>(tenantId: string): T | null {
      const row = stmts.getCreds.get(tenantId) as { encrypted_blob: Buffer } | undefined;
      if (!row) return null;
      const json = decrypt(row.encrypted_blob);
      return JSON.parse(json) as T;
    },
    deleteTenant(tenantId) {
      stmts.deleteTenant.run(tenantId);
    },
    close() {
      db.close();
    },
  };
}

// Fallback schema — kept in sync with schema.sql; used if the file isn't
// shipped next to the compiled JS (e.g. bundled deployments).
const INLINE_SCHEMA = `
CREATE TABLE IF NOT EXISTS tenants (
  id                TEXT PRIMARY KEY,
  telegram_user_id  TEXT NOT NULL,
  provider          TEXT NOT NULL,
  account_label     TEXT NOT NULL,
  created_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tenants_telegram ON tenants(telegram_user_id);
CREATE TABLE IF NOT EXISTS credentials (
  tenant_id        TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  provider         TEXT NOT NULL,
  encrypted_blob   BLOB NOT NULL,
  created_at       INTEGER NOT NULL
);
`;
