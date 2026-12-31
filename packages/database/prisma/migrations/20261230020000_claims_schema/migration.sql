-- T-CLM-01: kolom source_quote & dedup klaim + token_hash unik pada permintaan bukti (TRD-11 §3).

ALTER TABLE "cv_claims" ADD COLUMN IF NOT EXISTS "source_quote" TEXT;

-- Deduplikasi klaim per (cv_id, claim_type, claim_text ternormalisasi).
-- Bersihkan duplikat lama (simpan baris paling awal) sebelum membuat unique index.
DELETE FROM "cv_claims"
WHERE "id" IN (
    SELECT "id"
    FROM (
        SELECT
            "id",
            row_number() OVER (
                PARTITION BY "cv_id", "claim_type", lower(btrim("claim_text"))
                ORDER BY "created_at" ASC, "id" ASC
            ) AS rn
        FROM "cv_claims"
    ) duplicates
    WHERE duplicates.rn > 1
);

CREATE UNIQUE INDEX IF NOT EXISTS "cv_claims_cv_claim_dedup_key"
    ON "cv_claims"("cv_id", "claim_type", lower(btrim("claim_text")));

-- Satu token_hash hanya untuk satu baris evidence_requests (NULL boleh banyak).
CREATE UNIQUE INDEX IF NOT EXISTS "evidence_requests_token_hash_key"
    ON "evidence_requests"("token_hash");
