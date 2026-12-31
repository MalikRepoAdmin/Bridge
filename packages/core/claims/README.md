# `@bridge/core/claims`

Logika domain Claim Guard Bridge (TRD-11). Modul murni tanpa adapter luar:
tidak mengimpor Prisma, BullMQ, atau layanan eksternal.

## Cakupan saat ini

- **T-CLM-01** — Kontrak data `cv_claims` (`source_quote`, dedup per
  `(cv_id, claim_type, normalized claim_text)`) dan `evidence_requests`
  (`token_hash` unik, status sekali pakai) di `packages/database`.
- **T-CLM-03** — Daftar klaim CV (pemilik/HR pelamar) dan `PUT /claims/{id}/proof`
  dengan validasi URL https tanpa kredensial → status `PROOF_LINK`, audit
  `claim.proof_added`.
- **T-CLM-04** — Draf permintaan bukti (belum ada email), persetujuan membuat
  token acak 32 byte (hanya hash SHA-256 disimpan, masa berlaku 7 hari), status
  `sent`, enqueue `send_evidence_request`, audit `claim.evidence_requested`, dan
  notifikasi in-app pencari kerja.
- **T-CLM-05** — `GET/POST /evidence/{token}` publik: token hash lookup, tolak
  410 bila dipakai/kedaluwarsa, sekali pakai atomik, jawaban disimpan, klaim
  tidak pernah otomatis menjadi `VERIFIED_CREDENTIAL` (maksimal `PROOF_LINK`
  bila ada `evidence_text`).

Tautan bukti dan token mentah tidak pernah dicatat ke audit/log; server tidak
melakukan fetch terhadap URL bukti.
