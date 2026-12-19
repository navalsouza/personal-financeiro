-- Executar UMA vez, somente no D1 de homologação criado antes do campo pilot.
ALTER TABLE pf_wa_intake ADD COLUMN pilot INTEGER NOT NULL DEFAULT 0 CHECK (pilot IN (0,1));
