-- T-ADM-01: kolom users.disabled_at untuk penonaktifan akun oleh admin (TRD-09 §1).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "disabled_at" TIMESTAMPTZ(6);
