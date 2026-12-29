# `@bridge/notifications`

Adapter email transaksional **Brevo** + template email inti + pencatatan status pengiriman ke tabel `notifications` + notifikasi **in-app** (`NotificationPort.notifyInApp`, pemicu aplikasi/status lamaran/verifikasi, serta layanan baca/tandai-baca) — T-NOT-02, T-NOT-03, T-NOT-05, TRD-14 §3–§6; FR-AUT-06, FR-AUT-14, FR-PRF-11, FR-LAM-05, FR-LAM-14; NFR-SEC-07, NFR-SEC-11, NFR-OBS-01.

## Antarmuka publik

```ts
import {
  createNotificationService,
  createBrevoEmailAdapterFromEnv,
  createPrismaNotificationRepository,
} from '@bridge/notifications';

const provider = createBrevoEmailAdapterFromEnv(env);
const service = createNotificationService({
  provider,
  repository: createPrismaNotificationRepository(prisma),
  logger: pinoLoggerAdapter,
});

const result = await service.sendEmail({
  to: 'budi@example.com',
  toName: 'Budi',
  template: 'registration_confirmation',
  params: { name: 'Budi', role: 'seeker', loginUrl: 'https://app.bridge.id/login' },
  userId: 'uuid-user',
  type: 'auth.registration_confirmation',
  entityId: 'uuid-user',
  idempotencyKey: 'auth.registration_confirmation:uuid-user:budi@example.com',
  requestId: 'req-123',
});
// { id, status: 'sent' | 'failed', providerMessageId, error }
```

`NotificationPort` dan tipe `EmailTemplate`/`SendEmailInput`/`SendEmailResult`/`NotifyInAppInput`/`NotifyInAppResult` didefinisikan netral di `@bridge/shared` agar modul lain tidak perlu bergantung langsung pada adapter Brevo.

## Notifikasi in-app (`notifyInApp`, T-NOT-03)

```ts
const result = await service.notifyInApp({
  userId: 'uuid-user',
  type: 'application.status_changed', // IN_APP_NOTIFICATION_TYPES
  title: 'Pembaruan Status Lamaran: Wawancara — Backend Engineer',
  body: 'Status lamaran Anda berubah dari Seleksi Berkas menjadi Wawancara.',
  data: { entity_id: 'uuid-application', status_from: 'screening', status_to: 'interview' },
  requestId: 'req-123',
});
// { id: 'uuid-notification' }
```

- `notifyInApp` sinkron: memvalidasi input (`userId` UUID, `type` 1–100 karakter, `title` 1–200 karakter, `body` wajib, `data` objek JSON), menyaring `data` dari sandi/token/email/PII sensitif, lalu menyimpan baris `notifications` (`channel='in_app'`, `status='sent'`, `sent_at=now`, `read_at=null`).
- Log terstruktur `in_app_sent` / `in_app_failed` memuat `request_id`, `notification_id`, `user_id`, `type`, `channel`, `status`, `duration_ms` tanpa PII/token (NFR-OBS-01, NFR-SEC-11).
- Kegagalan validasi melempar `NotificationValidationError` (`INVALID_IN_APP_INPUT`); kegagalan repository melempar `NotificationError` (`NOTIFICATION_REPOSITORY_ERROR`).

### Pemicu siap pakai (TRD-14 §2)

Builder payload in-app murni tersedia di `@bridge/shared` agar modul `packages/core/*` tetap mematuhi aturan dependensi SRS §2.7.4:

- `buildApplicationSubmittedInAppNotification` — FR-LAM-05 (`application.submitted`, terkirim/ditolak + alasan)
- `buildApplicationStatusChangedInAppNotification` — FR-LAM-14 (`application.status_changed`, status asal/tujuan + catatan)
- `buildCompanyVerificationDecidedInAppNotification` — FR-PRF-11 (`company.verification_decided`, `verified`/`rejected` + alasan)

`createNotificationTriggers(notificationPort, { logger })` menyatukan pengiriman notifikasi in-app dan email Brevo (bila `recipientEmail` tersedia) untuk ketiga pemicu tersebut, dengan `idempotencyKey` default `<type>:<entityId>:<recipientEmail>` dan kegagalan yang tidak melempar ke pemanggil (non-blocking, TRD-14 §1 & §4).

## Layanan baca & tandai baca (T-NOT-05)

`createInAppNotificationService(repository, { now? })` menyediakan operasi untuk API `/api/v1/me/notifications`:

- `listForUser(userId, { unreadOnly?, page?, limit? })` → `{ data, meta: { page, limit, total }, unread_count }`; hanya baris `channel='in_app'` milik pengguna, urut terbaru, default `page=1`, `limit=20` (maks 100).
- `markRead(userId, notificationId)` → `PublicNotification` (`read_at` terisi; idempoten; `403 FORBIDDEN` bila bukan pemilik; `404 NOT_FOUND` bila tidak ada atau bukan notifikasi in-app).
- `markAllRead(userId)` → `{ updated }` untuk seluruh notifikasi in-app belum dibaca milik pengguna.

Baris `channel='email'` (status pengiriman Brevo) tetap internal dan tidak pernah diekspos ke frontend.

## Template email inti (`EmailTemplate`)

| Template | Pemicu | Parameter utama |
|---|---|---|
| `registration_confirmation` | Registrasi berhasil (FR-AUT-06) | `name?`, `role?`, `loginUrl?` |
| `password_reset` | Lupa/reset kata sandi (FR-AUT-14) | `name?`, `resetUrl` (wajib, http/https), `expiresMinutes?` (default 30) |
| `password_reset_confirmation` | Konfirmasi kata sandi berhasil diubah (FR-AUT-14) | `name?` |
| `company_verification` | Hasil verifikasi perusahaan (FR-PRF-11) | `companyName`, `status` (`verified`/`rejected`), `reason?`, `dashboardUrl?` |
| `application_submitted` | Lamaran terkirim/ditolak (FR-LAM-05) | `jobTitle`, `companyName?`, `seekerName?`, `status?`, `reason?`, `applicationUrl?` |
| `application_status_changed` | Status lamaran berubah (FR-LAM-14) | `jobTitle`, `newStatus`, `previousStatus?`, `companyName?`, `note?`, `applicationUrl?` |

- Semua parameter dinamis di-escape untuk HTML (`escapeHtml`); tidak ada HTML mentah dari pengguna.
- Subjek dibersihkan dari CR/LF; URL harus `http`/`https` tanpa kredensial tertanam.
- `password_reset` hanya memuat tautan/token di isi email; ringkasan (`summary`) yang disimpan di tabel `notifications`/log tidak memuat token.

## Konfigurasi environment

| Variabel | Default | Keterangan |
|---|---|---|
| `BREVO_API_KEY` | (wajib saat mengirim nyata) | API key Brevo; hanya di env backend-api, tidak pernah dikirim ke frontend/log |
| `EMAIL_FROM_ADDRESS` | (wajib saat mengirim nyata) | Alamat pengirim terverifikasi Brevo |
| `EMAIL_FROM_NAME` | `Bridge` | Nama pengirim |
| `EMAIL_FROM` | - | Alias lama (`email@domain` atau `Nama <email@domain>`) bila `EMAIL_FROM_ADDRESS` tidak diisi |
| `BREVO_API_URL` | `https://api.brevo.com/v3/smtp/email` | Override endpoint Brevo (mis. mock server pengujian) |
| `EMAIL_SEND_TIMEOUT_MS` | `10000` | Batas waktu panggilan HTTP Brevo (ms) |
| `EMAIL_DEDUPE_WINDOW_SECONDS` | `60` | Jendela dedupe email per `idempotencyKey` (detik, TRD-14 §4) |
| `EMAIL_OUTBOX_RETRY_ATTEMPTS` | `4` | Total percobaan outbox email (1 awal + 3 ulang singkat) |
| `EMAIL_OUTBOX_RETRY_BACKOFF_MS` | `500` | Jeda awal backoff eksponensial outbox email (ms) |
| `SMTP_HOST` | - | Alternatif SMTP Brevo (mis. `smtp-relay.brevo.com`); bila diisi, dipakai menggantikan HTTP API |
| `SMTP_PORT` | `587` (di adapter) | Port SMTP |
| `SMTP_SECURE` | `port === 465` | Gunakan TLS langsung untuk SMTP |
| `SMTP_USER` / `SMTP_PASSWORD` | - | Kredensial autentikasi SMTP Brevo (diisi bersamaan) |

Gunakan `createBrevoEmailAdapterFromEnv(env)` untuk adapter HTTP API Brevo nyata (melempar `NotificationConfigError` bila kredensial belum lengkap), `createSmtpEmailAdapterFromEnv(env)` untuk alternatif SMTP Brevo, atau `createEmailProviderFromEnv(env)` yang memilih SMTP bila `SMTP_HOST` diisi, lalu HTTP API Brevo, dan bila keduanya kosong mengembalikan provider "belum dikonfigurasi" agar pengiriman gagal secara tercatat tanpa menjatuhkan aplikasi.

## Dedupe & outbox email asinkron (TRD-14 §4)

- **Dedupe `idempotencyKey`**: bila `dedupe.store` dikonfigurasi (default aplikasi memakai Redis `SET NX EX` lewat `createRedisEmailDedupeStore`, jendela default 60 dtk / `EMAIL_DEDUPE_WINDOW_SECONDS`), `sendEmail()` mengakuisisi key hash SHA-256 (`buildEmailDedupeKey`) sebelum persist/enqueue. Panggilan berikutnya dengan `idempotencyKey` sama dalam jendela tersebut tidak membuat baris/job baru, mengembalikan hasil `{ id, status, deduplicated: true }`, dan mencatat log `email_deduplicated` (tanpa PII). Bila store dedupe bermasalah, dedupe bersifat **fail-open** dan mencatat `email_dedupe_error`.
- **Outbox `bridge-email`**: bila `outbox` diisi (`createLazyEmailDeliveryOutbox` di `apps/api`), `sendEmail()` hanya memvalidasi, merender template, menyimpan baris `notifications(channel='email', status='pending')`, lalu enqueue job `EmailDeliveryJobPayload` ke antrean Redis `bridge-email` dan langsung mengembalikan `{ id, status: 'pending' }`. Kegagalan enqueue menandai baris `failed`, melepas key dedupe, mencatat log `email_failed` (`stage: 'enqueue'`), dan tidak melempar ke pemanggil.
- **Worker & retry singkat**: `apps/worker` menjalankan `createEmailWorkerRuntime` untuk antrean `bridge-email` yang memakai `createEmailDeliveryProcessor({ provider, repository, logger })`. Pengiriman dilakukan worker dengan `attempts = 4` (`EMAIL_OUTBOX_RETRY_ATTEMPTS`, 1 awal + 3 ulang) dan exponential backoff mulai `500ms` (`EMAIL_OUTBOX_RETRY_BACKOFF_MS`). Galat sementara (5xx/429/network/timeout) di-retry dan dicatat sebagai `email_retry_scheduled`; galat permanen (4xx/konfigurasi/validasi) dibungkus `UnrecoverableError` agar tidak diulang. Pada kegagalan permanen atau percobaan terakhir, baris `notifications` ditandai `failed` + `error_message` tersanitasi dan dicatat `email_failed` (`will_retry: false`).
- **Pemicu registrasi (FR-AUT-06)**: `auth.register` ("`POST /api/v1/auth/register`") memanggil `sendEmail({ template: 'registration_confirmation', params: { role, loginUrl }, type: 'auth.registration_confirmation', idempotencyKey: 'auth.registration_confirmation:<userId>:<email>' })`. Kegagalan email/outbox tidak menggagalkan registrasi; status kegagalan tercatat pada tabel `notifications`.
- Jika `outbox` tidak dikonfigurasi (mis. unit test/service langsung), `sendEmail()` fallback sinkron seperti sebelumnya dengan tetap mendukung dedupe.

## Kegagalan & pencatatan

- Sebelum mengirim, bila `userId` diberikan, baris `notifications` (`channel='email'`, `status='pending'`) disimpan dengan judul = subjek email, body = ringkasan aman (tanpa token/PII), dan `data` = `{ template, entity_id?, idempotency_key? }`.
- Sukses → `status='sent'`, `sent_at=now`, log `email_sent` berisi `request_id`, `notification_id`, `type`, `channel`, `status`, `provider_message_id`, `duration_ms`.
- Gagal provider/render pengiriman → `status='failed'`, `error_message` tersanitasi (email/API key diredaksi, maks 300 karakter), log `email_failed`; `sendEmail()` **tidak melempar error** sehingga aksi bisnis utama tetap berjalan (TRD-14 §1, §4).
- Kegagalan repository tidak menggagalkan pengiriman: dicatat via log `notification_persist_failed`/`notification_repository_error`.
- Galat validasi input (mis. alamat `to` tidak valid, template tak dikenal, parameter wajib kosong) dilempar sebagai `NotificationValidationError` sebelum pengiriman.

## Implementasi

- `src/brevo.ts`: adapter HTTP Brevo (`BrevoEmailAdapter`, `fetchImpl` injectable untuk pengujian).
- `src/smtp.ts`: alternatif SMTP Brevo (`SmtpEmailAdapter` berbasis nodemailer, transport injectable).
- `src/provider-factory.ts`: `createEmailProviderFromEnv` (memilih SMTP/HTTP Brevo/belum dikonfigurasi).
- `templates/*.ts`: template HTML + teks Bahasa Indonesia dengan escaping.
- `src/notification-service.ts`: orkestrasi validasi, render, dedupe, persistensi status, enqueue outbox atau fallback kirim sinkron, logging, dan penanganan kegagalan non-blocking (`sendEmail` dan `notifyInApp`).
- `src/dedupe.ts`: `EmailDedupeStore`, `buildEmailDedupeKey`, dan `createInMemoryEmailDedupeStore`.
- `src/delivery.ts`: `createEmailDeliveryProcessor` untuk worker outbox `bridge-email` (sent/retry/failed + sanitasi).
- `src/in-app-service.ts`: layanan daftar/tandai-baca notifikasi in-app (`listForUser`, `markRead`, `markAllRead`).
- `src/triggers.ts`: pemicu `applicationSubmitted`, `applicationStatusChanged`, `companyVerificationDecided` (in-app + opsional email).
- `src/prisma-repository.ts`: `createPrismaNotificationRepository(prisma)` untuk tabel `notifications` (email & in-app).
