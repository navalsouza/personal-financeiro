-- Apply after schema.sql, in a NEW database reserved solely for production WhatsApp.
CREATE TABLE IF NOT EXISTS pf_wa_receipt_reference (
  reference_id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE REFERENCES pf_wa_intake(event_id)
);
CREATE TABLE IF NOT EXISTS pf_wa_reversal (
  event_id TEXT PRIMARY KEY,
  expense_id TEXT NOT NULL UNIQUE REFERENCES pf_wa_intake(event_id),
  reversed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
