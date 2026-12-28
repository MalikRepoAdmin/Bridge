-- AlterTable
-- metadata opsional untuk detail aman (mis. status_from/status_to) tanpa PII mentah
-- (TRD-08 §3, NFR-SEC-11).
ALTER TABLE "audit_logs" ADD COLUMN "metadata" JSONB;

-- CreateIndex (idempoten; indeks dasar sudah dibuat pada migrasi init T-ARC-04)
CREATE INDEX IF NOT EXISTS "audit_logs_entity_entity_id_idx" ON "audit_logs"("entity", "entity_id");
CREATE INDEX IF NOT EXISTS "audit_logs_created_at_idx" ON "audit_logs"("created_at");
CREATE INDEX IF NOT EXISTS "audit_logs_user_id_idx" ON "audit_logs"("user_id");

-- Append-only di level database (FR-ANA-07, TRD-08 §3):
-- UPDATE/DELETE/TRUNCATE ditolak. Satu-satunya UPDATE yang diizinkan adalah
-- anonimisasi user_id menjadi NULL (mis. FK ON DELETE SET NULL saat akun dihapus,
-- NFR-PRV-04) dengan seluruh kolom lain wajib tidak berubah.
CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.user_id IS NOT NULL
       AND NEW.user_id IS NULL
       AND NEW.id IS NOT DISTINCT FROM OLD.id
       AND NEW.action IS NOT DISTINCT FROM OLD.action
       AND NEW.entity IS NOT DISTINCT FROM OLD.entity
       AND NEW.entity_id IS NOT DISTINCT FROM OLD.entity_id
       AND NEW.metadata IS NOT DISTINCT FROM OLD.metadata
       AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
    THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'audit_logs is append-only' USING ERRCODE = 'raise_exception';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_audit_append_only" ON "audit_logs";
CREATE TRIGGER "trg_audit_append_only"
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

DROP TRIGGER IF EXISTS "trg_audit_append_only_truncate" ON "audit_logs";
CREATE TRIGGER "trg_audit_append_only_truncate"
  BEFORE TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_mutation();

-- Defensif: cabut hak UPDATE/DELETE dari PUBLIC; role aplikasi juga dicegah trigger.
REVOKE UPDATE, DELETE ON TABLE "audit_logs" FROM PUBLIC;
