# `@bridge/notifications`

Adapter email transaksional **Brevo** + template email inti + pencatatan status pengiriman ke tabel `notifications` (T-NOT-02, TRD-14 §3–§4, §6; FR-AUT-06, FR-AUT-14, FR-PRF-11, FR-LAM-05, FR-LAM-14; NFR-SEC-07, NFR-SEC-11, NFR-OBS-01).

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

`NotificationPort` dan tipe `EmailTemplate`/`SendEmailInput`/`SendEmailResult` didefinisikan netral di `@bridge/shared` agar modul lain tidak perlu bergantung langsung pada adapter Brevo.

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
| `SMTP_HOST` | - | Alternatif SMTP Brevo (mis. `smtp-relay.brevo.com`); bila diisi, dipakai menggantikan HTTP API |
| `SMTP_PORT` | `587` (di adapter) | Port SMTP |
| `SMTP_SECURE` | `port === 465` | Gunakan TLS langsung untuk SMTP |
| `SMTP_USER` / `SMTP_PASSWORD` | - | Kredensial autentikasi SMTP Brevo (diisi bersamaan) |

Gunakan `createBrevoEmailAdapterFromEnv(env)` untuk adapter HTTP API Brevo nyata (melempar `NotificationConfigError` bila kredensial belum lengkap), `createSmtpEmailAdapterFromEnv(env)` untuk alternatif SMTP Brevo, atau `createEmailProviderFromEnv(env)` yang memilih SMTP bila `SMTP_HOST` diisi, lalu HTTP API Brevo, dan bila keduanya kosong mengembalikan provider "belum dikonfigurasi" agar pengiriman gagal secara tercatat tanpa menjatuhkan aplikasi.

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
- `src/notification-service.ts`: orkestrasi validasi, render, persistensi status, logging, dan penanganan kegagalan non-blocking.
- `src/prisma-repository.ts`: `createPrismaNotificationRepository(prisma)` untuk tabel `notifications`.
