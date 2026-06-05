-- Genie tenant + credential store
-- AES-256-GCM encrypted blobs only; no plaintext secrets at rest.

CREATE TABLE IF NOT EXISTS tenants (
  id                TEXT PRIMARY KEY,
  telegram_user_id  TEXT NOT NULL,
  provider          TEXT NOT NULL,
  account_label     TEXT NOT NULL,
  created_at        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tenants_telegram
  ON tenants(telegram_user_id);

CREATE TABLE IF NOT EXISTS credentials (
  tenant_id        TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  provider         TEXT NOT NULL,
  encrypted_blob   BLOB NOT NULL,   -- iv(12) || tag(16) || ciphertext
  created_at       INTEGER NOT NULL
);
