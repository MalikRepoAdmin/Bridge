# DFD Level 2: Proses 1.0 Autentikasi Akun

Registrasi, login, dan penerbitan token sesi berdasarkan peran.

Ini adalah uraian proses 1.0 dari DFD Level 1. Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di Level 1.

```mermaid
flowchart LR
  E1["Pencari Kerja"]
  P1_1(("1.1<br/>Registrasi Akun"))
  E2["Perusahaan / HR"]
  D1[("D1 Akun")]
  P1_2(("1.2<br/>Verifikasi Kredensial"))
  E3["Admin"]
  P1_3(("1.3<br/>Terbitkan Token Sesi"))
  D8[("D8 Audit")]
  E1 -->|"data registrasi dan persetujuan data pribadi"| P1_1
  E2 -->|"data registrasi dan persetujuan data pribadi"| P1_1
  D1 -->|"data email yang sudah terdaftar"| P1_1
  P1_1 -->|"akun baru"| D1
  P1_1 -->|"konfirmasi registrasi"| E1
  P1_1 -->|"konfirmasi registrasi"| E2
  E1 -->|"kredensial login"| P1_2
  E2 -->|"kredensial login"| P1_2
  E3 -->|"kredensial login"| P1_2
  D1 -->|"hash kata sandi dan peran"| P1_2
  P1_2 -->|"identitas dan peran terverifikasi"| P1_3
  P1_3 -->|"token sesi"| E1
  P1_3 -->|"token sesi"| E2
  P1_3 -->|"token sesi"| E3
  P1_3 -->|"catatan login"| D8
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E1,E2,E3 ent
  class P1_1,P1_2,P1_3 proc
```

## Alur

1. Pengguna mengisi data registrasi dan menyetujui pemrosesan data pribadi. Data ini masuk ke 1.1.
2. 1.1 mengecek di D1 apakah email sudah terdaftar. Jika belum, akun disimpan beserta hash kata sandi, peran, dan waktu persetujuan, lalu konfirmasi dikirim ke pengguna.
3. Saat login, pencari kerja, perusahaan, atau admin mengirim kredensial ke 1.2. Proses ini membandingkannya dengan hash dan peran di D1.
4. Jika cocok, 1.2 meneruskan identitas dan peran ke 1.3. Proses 1.3 menerbitkan token sesi dan mencatat login ke D8.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 1.1 Registrasi Akun | Memeriksa email agar tidak ganda, lalu menyimpan akun beserta hash kata sandi, peran, dan waktu persetujuan data pribadi. |
| 1.2 Verifikasi Kredensial | Mencocokkan kredensial dengan hash dan peran yang tersimpan. |
| 1.3 Terbitkan Token Sesi | Menerbitkan token sesi berisi peran pengguna dan mencatat login ke audit. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 1.1 Registrasi Akun | data registrasi dan persetujuan data pribadi (dari Pencari Kerja)<br>data registrasi dan persetujuan data pribadi (dari Perusahaan / HR)<br>data email yang sudah terdaftar (dari D1 Akun) | akun baru (ke D1 Akun)<br>konfirmasi registrasi (ke Pencari Kerja)<br>konfirmasi registrasi (ke Perusahaan / HR) |
| 1.2 Verifikasi Kredensial | kredensial login (dari Pencari Kerja)<br>kredensial login (dari Perusahaan / HR)<br>kredensial login (dari Admin)<br>hash kata sandi dan peran (dari D1 Akun) | identitas dan peran terverifikasi (ke 1.3 Terbitkan Token Sesi) |
| 1.3 Terbitkan Token Sesi | identitas dan peran terverifikasi (dari 1.2 Verifikasi Kredensial) | token sesi (ke Pencari Kerja)<br>token sesi (ke Perusahaan / HR)<br>token sesi (ke Admin)<br>catatan login (ke D8 Audit) |

## Entitas eksternal

- Pencari Kerja
- Perusahaan / HR
- Admin

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D1 | Akun | users |
| D8 | Audit | audit_logs |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | Pencari Kerja | 1.1 Registrasi Akun | data registrasi dan persetujuan data pribadi |
| F2 | Perusahaan / HR | 1.1 Registrasi Akun | data registrasi dan persetujuan data pribadi |
| F3 | D1 Akun | 1.1 Registrasi Akun | data email yang sudah terdaftar |
| F4 | 1.1 Registrasi Akun | D1 Akun | akun baru |
| F5 | 1.1 Registrasi Akun | Pencari Kerja | konfirmasi registrasi |
| F6 | 1.1 Registrasi Akun | Perusahaan / HR | konfirmasi registrasi |
| F7 | Pencari Kerja | 1.2 Verifikasi Kredensial | kredensial login |
| F8 | Perusahaan / HR | 1.2 Verifikasi Kredensial | kredensial login |
| F9 | Admin | 1.2 Verifikasi Kredensial | kredensial login |
| F10 | D1 Akun | 1.2 Verifikasi Kredensial | hash kata sandi dan peran |
| F11 | 1.2 Verifikasi Kredensial | 1.3 Terbitkan Token Sesi | identitas dan peran terverifikasi |
| F12 | 1.3 Terbitkan Token Sesi | Pencari Kerja | token sesi |
| F13 | 1.3 Terbitkan Token Sesi | Perusahaan / HR | token sesi |
| F14 | 1.3 Terbitkan Token Sesi | Admin | token sesi |
| F15 | 1.3 Terbitkan Token Sesi | D8 Audit | catatan login |

## Diurai di Level 3

| Sub-proses | File |
|---|---|
| 1.1 Registrasi Akun | `dfd-level-3-1-1-registrasi-akun.md` |

## Aturan penting

- Token sesi dipakai semua proses lain untuk memeriksa peran. Aliran itu tidak digambar agar diagram tetap terbaca.
- Akun admin dibuat lewat seed, bukan registrasi publik.

## Keseimbangan dengan Level 1

Aliran yang masuk dan keluar dari proses 1.0 di Level 1 muncul semuanya di diagram ini sebagai aliran dari atau ke entitas, data store, atau proses lain.
