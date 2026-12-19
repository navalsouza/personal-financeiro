-- Exclusivo do Personal Financeiro. Não aplicar em bancos já em uso.
CREATE TABLE IF NOT EXISTS pf_wa_intake (
  event_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('saved','clarify')),
  cents INTEGER CHECK (cents > 0),
  description TEXT,
  category TEXT,
  payment TEXT,
  purchase_date TEXT,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  pilot INTEGER NOT NULL DEFAULT 0 CHECK (pilot IN (0,1)),
  receipt TEXT NOT NULL DEFAULT 'ready' CHECK (receipt IN ('ready','claimed','sent','unconfirmed')),
  receipt_http INTEGER CHECK (receipt_http BETWEEN 100 AND 599),
  receipt_code INTEGER,
  receipt_subcode INTEGER,
  receipt_outcome TEXT CHECK (receipt_outcome IN ('accepted','provider_http','transport','invalid_response')),
  CHECK (
    (status='saved' AND cents IS NOT NULL AND description IS NOT NULL AND category IS NOT NULL AND payment IS NOT NULL AND purchase_date IS NOT NULL)
    OR (status='clarify' AND cents IS NULL AND description IS NULL AND category IS NULL AND payment IS NULL AND purchase_date IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS pf_wa_month ON pf_wa_intake (purchase_date, recorded_at);
