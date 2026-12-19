-- Only for the dedicated homologation database. Additive; no old entries are edited.
ALTER TABLE pf_wa_intake ADD COLUMN receipt_http INTEGER CHECK (receipt_http BETWEEN 100 AND 599);
ALTER TABLE pf_wa_intake ADD COLUMN receipt_code INTEGER;
ALTER TABLE pf_wa_intake ADD COLUMN receipt_subcode INTEGER;
ALTER TABLE pf_wa_intake ADD COLUMN receipt_outcome TEXT CHECK (receipt_outcome IN ('accepted','provider_http','transport','invalid_response'));
