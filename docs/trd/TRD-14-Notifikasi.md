# TRD-14: Notifikasi dan Email Transaksional (Brevo)

| Keterangan | Isi |
|---|---|
| Dokumen | TRD Modul Notifikasi |
| Modul SRS | `packages/notifications` (email & notifikasi lain) |
| Proses DFD / SRS | 1.1.4, 2.3, 6.4, FR-LAM-14, O-04 |
| Role utama | `backend-api` |
| Role pendukung | `frontend` (ikon/daftar notifikasi in-app, penanda belum dibaca), `backend-ai` (tidak berperan) |
| Tabel DB | `notifications` (tabel tambahan keputusan O-04; dimiliki `packages/notifications` bersama `backend-api`) |
| Layanan eksternal | Brevo (email transaksional) |
| Kebutuhan | FR-AUT-06, FR-AUT-14, FR-PRF-11, FR-LAM-05, FR-LAM-14, FR-CLM-04, UC-24; NFR-SEC-07, NFR-OBS-01 |
| Status | Draf 1.0 — 26 Desember 2026 |

---

## 1. Tujuan dan ruang lingkup

Menyediakan satu pintu pengiriman **notifikasi in-app** dan **email transaksional** ke pengguna platform, dengan penyedia email **Brevo** (keputusan tim). Pengiriman email tidak boleh memblokir request bisnis utama dan tidak boleh menggagalkan transaksi utama bila layanan email sedang bermasalah.

**Keputusan terkait (O-04):** perlu keduanya — tabel `notifications` (in-app) dan pengiriman email (Brevo).

---

## 2. Pemicu notifikasi

| Kejadian / kebutuhan | Penerima | In-app | Email (Brevo) | Modul pemanggil |
|---|---|---|---|---|
| Registrasi berhasil (FR-AUT-06) | pengguna baru | Ya (opsional) | Ya (konfirmasi) | auth |
| Lupa kata sandi (FR-AUT-14) | pemilik email | Tidak (privasi) | Ya (tautan reset) | auth |
| Hasil verifikasi perusahaan (FR-PRF-11) | pemilik perusahaan | Ya | Ya | profiles |
| Penghapusan akun terkonfirmasi (UC-24) | pengguna | Ya | Ya | auth |
| Lamaran terkirim/ditolak (FR-LAM-05) | pencari kerja | Ya | Ya | applications |
| Status lamaran berubah (FR-LAM-14) | pencari kerja | Ya | Ya | applications |
| Permintaan bukti ke referensi (FR-CLM-04) | referensi (email); pengguna (in-app) | Ya (untuk pengguna) | Ya (ke referensi, tautan sekali pakai) | claims |
| Aksi agen sensitif menunggu persetujuan (FR-AGT-04) | pemilik tindakan | Ya | Tidak (default) | agent |
| Akun dinonaktifkan admin (FR-ADM-01) | pengguna | Ya | Opsional | admin |
| Lowongan ditutup karena pelanggaran/moderasi (FR-ADM-02) | perusahaan & pelamar aktif | Ya | Ya (minimal perusahaan) | admin |

Template & isi mengikuti Bahasa Indonesia (NFR-USA-01); tidak memuat PII berlebih, sandi, token di log.

---

## 3. Model data (`notifications`)

```prisma
model Notification {
  id        String              @id @default(uuid()) @db.Uuid
  userId    String              @map("user_id") @db.Uuid
  type      String              @db.VarChar(100) // mis. application.status_changed, company.verified
  channel   NotificationChannel // in_app | email
  title     String              @db.VarChar(200)
  body      String              @db.Text
  data      Json?               // metadata ringan (entity_id, status, dll.) — tanpa PII sensitif
  status    NotificationStatus  @default(pending) // pending | sent | failed
  readAt    DateTime?           @map("read_at") @db.Timestamptz
  sentAt    DateTime?           @map("sent_at") @db.Timestamptz
  errorMsg  String?             @map("error_message")
  createdAt DateTime            @default(now()) @map("created_at") @db.Timestamptz

  @@index([userId, channel, createdAt(sort: Desc)])
  @@index([status])
  @@map("notifications")
}

enum NotificationChannel { in_app email }
enum NotificationStatus { pending sent failed }
```

- Baris `channel='in_app'` langsung `sent` (readAt null = belum dibaca); baris `channel='email'` mencatat status pengiriman Brevo.
- Referensi email (`reference_email`) dari TRD-11 tidak disimpan di tabel ini; hanya dikirim lewat adapter email.

---

## 4. Arsitektur adapter (`packages/notifications`)

```ts
export interface NotificationPort {
  notifyInApp(input: { userId: string; type: string; title: string; body: string; data?: Record<string, unknown> }): Promise<{ id: string }>;
  sendEmail(input: { to: string; toName?: string; template: EmailTemplate; params: Record<string, unknown>; userId?: string; type: string; idempotencyKey?: string; entityId?: string }): Promise<{ id: string }>;
}
```

- **Email provider:** Brevo HTTP API (`POST https://api.brevo.com/v3/smtp/email`) lewat env `BREVO_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME` (NFR-SEC-07). Alternatif SMTP Brevo (`SMTP_HOST=smtp-relay.brevo.com`) didukung lewat konfigurasi.
- **Template:** file template (HTML + teks) di `packages/notifications/templates/*.ts` (atau `.hbs`), dirender dengan escaping HTML untuk parameter dinamis; tidak ada HTML mentah dari pengguna.
- **Antrean & pengiriman async:** `notifyInApp` sinkron (insert DB cepat). `sendEmail` menyisipkan baris `notifications(channel='email', status='pending')` atau langsung memanggil pengirim di dalam job; pengiriman sebenarnya dilakukan sebagai job/outbox di `backend-api` (antrean hanya di `backend-api`) dengan retry singkat (mis. 3x backoff) dan `idempotencyKey` (`type:entityId:recipient`) untuk mencegah email ganda. Untuk pemicu non-kritis, enqueue job dari `apps/api`/`apps/worker` tanpa menahan respons.
- **Kegagalan email tidak menggagalkan aksi bisnis:** update status `failed` + `errorMsg` + log; transaksi bisnis tetap commit.
- **Dedupe / rate limit:** cegah kirim email berulang untuk event yang sama dalam jendela singkat (mis. 60 dtk) menggunakan `idempotencyKey` / Redis key.

---

## 5. Kontrak API

| Metode | Path | Akses | Ringkasan | Kebutuhan |
|---|---|---|---|---|
| GET | `/me/notifications` | Terautentikasi | Daftar notifikasi in-app milik pengguna (filter `unread_only`, paginasi, urut terbaru) | O-04 |
| PATCH | `/me/notifications/{id}/read` | Pemilik | Tandai satu notifikasi sudah dibaca | O-04 |
| POST | `/me/notifications/read-all` | Terautentikasi | Tandai semua sudah dibaca (opsional) | O-04 |

Tidak ada endpoint publik untuk mengirim email; semua pengiriman berasal dari modul `backend-api` melalui `NotificationPort`. Status pengiriman email tidak diekspos ke frontend (internal), kecuali kegagalan dapat dilacak di log/admin.

---

## 6. Keamanan, privasi, observabilitas

- `BREVO_API_KEY` hanya di env `backend-api` (NFR-SEC-07); tidak pernah dikirim ke frontend.
- Tautan email sensitif (reset sandi, bukti referensi) memakai token acak berumur pendek, bukan data pribadi langsung.
- Email transaksional tidak memuat PII berlebihan; tidak pernah memuat sandi, hash, atau token di log (NFR-SEC-11).
- Log terstruktur dengan `request_id`, `notification_id`, `type`, `channel`, `status`, `provider_message_id` (Brevo) — NFR-OBS-01.
- Metrik: jumlah email terkirim/gagal, latensi kirim; alert bila laju gagal tinggi (NFR-OBS-02/03).

---

## 7. Daftar tiket implementasi

| ID | Judul | Role utama | Role pendukung | Fase | Dependensi | Kriteria selesai |
|---|---|---|---|---|---|---|
| T-NOT-01 | Schema Prisma `notifications` + enum channel/status + index | backend-api | - | 1 | T-ARC-04 | Migrasi jalan; index user/channel/created_at |
| T-NOT-02 | Adapter Brevo (`sendEmail`) + template email inti (registrasi, reset sandi, verifikasi, lamaran, status) + konfigurasi env | backend-api | - | 1–2 | T-NOT-01 | Email terkirim via Brevo; gagal tercatat & tidak memblokir aksi utama |
| T-NOT-03 | Antarmuka `NotificationPort.notifyInApp` + integrasi trigger aplikasi & status lamaran & verifikasi | backend-api | frontend | 2 | T-NOT-01 | Notifikasi in-app tersimpan untuk pemicu terkait |
| T-NOT-04 | Integrasi email permintaan bukti ke referensi (tautan sekali pakai) + konfirmasi akun/hapus akun | backend-api | - | 2–3 | T-NOT-02, TRD-11 | Email referensi terkirim hanya setelah approval; tautan benar |
| T-NOT-05 | API in-app notifications (`GET /me/notifications`, `PATCH .../read`, `read-all`) | backend-api | frontend | 2 | T-NOT-03 | Hanya notifikasi milik pengguna; readAt terisi |
| T-NOT-06 | UI daftar notifikasi in-app (unread badge, tandai dibaca) + penanganan status pengiriman | frontend | backend-api | 2 | T-NOT-05 | Badge & daftar akurat; aksesibilitas OK |

---

## 8. Matriks keterlacakan

| Kebutuhan | Tiket |
|---|---|
| FR-AUT-06, FR-AUT-14 | T-NOT-02, T-NOT-04 |
| FR-PRF-11 | T-NOT-02, T-NOT-03 |
| FR-LAM-05, FR-LAM-14 | T-NOT-02, T-NOT-03 |
| FR-CLM-04 | T-NOT-04, TRD-11 |
| O-04 (tabel notifikasi + email) | T-NOT-01, T-NOT-02, T-NOT-05, T-NOT-06 |
| NFR-SEC-07, 11; NFR-OBS-01 | T-NOT-02, T-NOT-03 |
