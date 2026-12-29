# `@bridge/core/audit`

Modul core pencatatan audit append-only sesuai TRD-08 (§3, §3.1, §6), FR-ANA-06, FR-ANA-07, dan NFR-SEC-11.

## Antarmuka publik

```ts
import {
  createAuditLogQueryService,
  createAuditService,
  ListAuditLogsQuerySchema,
  type AuditLogQueryRepository,
  type AuditLogQueryService,
  type AuditRepository,
} from '@bridge/core/audit';

const audit = createAuditService(repository);

await audit.record({
  userId: actorUserId, // opsional, null untuk aksi sistem
  action: 'auth.login',
  entity: 'users',
  entityId: user.id, // opsional
  metadata: { status_from: 'pending', status_to: 'verified' }, // opsional
});

// Baca log audit untuk admin (FR-ANA-05, FR-ANA-07 — hanya SELECT).
const auditQuery = createAuditLogQueryService(queryRepository);
const page = await auditQuery.list(
  ListAuditLogsQuerySchema.parse({ action: 'auth.login', page: 1, limit: 20 }),
);
```

- `action` dan `entity`: teks 1–100 karakter sesuai kolom `audit_logs` (`VarChar(100)`).
- `userId` dan `entityId`: UUID bila diisi.
- `metadata`: objek JSON opsional; `null` bila tidak ada detail.
- Repository tulis **hanya** memiliki operasi `create` (INSERT). Port baca
  `AuditLogQueryRepository` terpisah dan hanya memiliki `list` (SELECT), tanpa
  update/delete (append-only, FR-ANA-07); penegakan tambahan ada di trigger/REVOKE
  PostgreSQL (T-ANA-01).
- `createAuditService()` tetap kompatibel untuk repository tulis-saja; bila repository
  juga mengimplementasikan `AuditLogQueryRepository`, `list()` ikut tersedia.
- `ListAuditLogsQuerySchema` (T-ANA-03): filter `user_id` (UUID), `action` (prefix/persis),
  `entity`, `entity_id` (UUID), `from`/`to` (ISO 8601), `page` (≥1), `limit` (1–100,
  default 20); hasil urut `created_at DESC` dengan `meta: { page, limit, total }`.

## Katalog event minimum (FR-ANA-06)

`AUDIT_ACTIONS` dan `AUDIT_EVENT_CATALOG` di `src/events.ts` memuat seluruh event minimum
TRD-08 §3.1 (auth, profiles, jobs, applications, claims, agent, admin) agar modul pemanggil
memakai nama `action`/`entity` yang konsisten.

## Privasi metadata (NFR-SEC-11, TRD-08 §6)

Sebelum ditulis, `metadata` dibersihkan secara rekursif:

- key sensitif (sandi, token, cookie, authorization, credential, secret, email, telepon,
  nama lengkap, alamat, isi CV/parsed data, prompt/pesan/percakapan AI, dsb.) diganti
  menjadi `"[REDACTED]"`;
- pola email, `Bearer <token>`, dan JWT di dalam string diganti menjadi `"[REDACTED]"`;
- string panjang dipotong (maks. 500 karakter), kedalaman objek dibatasi 5 level,
  array dibatasi 100 item; nilai non-JSON/referensi melingkar ditolak `422 VALIDATION_ERROR`.

Metadata hanya untuk detail aman seperti `status_from`, `status_to`, `reason`, `role`.
Jangan pernah mengirim sandi, token, cookie, isi CV, pesan AI, atau PII mentah.

## Penanganan kegagalan

`record()` meneruskan error validasi ataupun error repository ke pemanggil. Pemanggil aksi
kritis (mis. perubahan status lamaran) harus memasukkan penulisan audit ke transaksi yang
sama atau antrean retry agar kegagalan audit tidak hilang diam-diam (TRD-08 §3.1).

## Adapter

Sesuai SRS §2.7.4 #3, modul core ini tidak bergantung pada database/Prisma. Adapter Prisma
berada di `apps/api/src/modules/audit/prisma-repository.ts` (`createPrismaAuditRepository`),
dan wiring default aplikasi dilakukan di `apps/api/src/app.ts`.
