# DFD Level 3: Proses 1.1 Registrasi Akun

Memeriksa email agar tidak ganda, lalu menyimpan akun beserta hash kata sandi, peran, dan waktu persetujuan data pribadi.

Ini adalah uraian proses 1.1 dari DFD Level 2 (bagian dari 1.0 Autentikasi Akun). Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di level yang lebih atas. Proses di level ini sudah primitif, jadi tidak diurai lagi dan dijelaskan dengan pseudocode.

```mermaid
flowchart LR
  E1["Pencari Kerja"]
  P1_1_1(("1.1.1<br/>Validasi Input Registrasi"))
  E2["Perusahaan / HR"]
  P1_1_2(("1.1.2<br/>Cek Duplikasi Email"))
  P1_1_4(("1.1.4<br/>Simpan Akun dan Kirim Konfirmasi"))
  D1[("D1 Akun")]
  P1_1_3(("1.1.3<br/>Hash Kata Sandi"))
  E1 -->|"data registrasi dan persetujuan data pribadi"| P1_1_1
  E2 -->|"data registrasi dan persetujuan data pribadi"| P1_1_1
  P1_1_1 -->|"data registrasi valid"| P1_1_2
  P1_1_1 -->|"alasan penolakan"| P1_1_4
  D1 -->|"data email yang sudah terdaftar"| P1_1_2
  P1_1_2 -->|"data registrasi dengan email baru"| P1_1_3
  P1_1_2 -->|"alasan penolakan"| P1_1_4
  P1_1_3 -->|"data akun dengan hash sandi"| P1_1_4
  P1_1_4 -->|"akun baru"| D1
  P1_1_4 -->|"konfirmasi registrasi"| E1
  P1_1_4 -->|"konfirmasi registrasi"| E2
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E1,E2 ent
  class P1_1_1,P1_1_2,P1_1_4,P1_1_3 proc
```

## Alur

1. Data registrasi dari pencari kerja atau perusahaan masuk ke 1.1.1, yang memeriksa format email, kekuatan sandi, peran, dan persetujuan data pribadi.
2. Jika lolos, 1.1.2 mencari email di D1. Email yang sudah terdaftar ditolak.
3. 1.1.3 mengubah sandi menjadi hash, lalu 1.1.4 menyimpan akun baru ke D1.
4. Setiap penolakan dikirim ke 1.1.4, sehingga pengguna selalu menerima satu konfirmasi, baik berhasil maupun gagal.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 1.1.1 Validasi Input Registrasi | Memeriksa format email, kekuatan sandi, peran, dan persetujuan data pribadi. |
| 1.1.2 Cek Duplikasi Email | Mencari email di data akun. Email yang sudah terdaftar ditolak. |
| 1.1.3 Hash Kata Sandi | Mengubah sandi menjadi hash dan membuang sandi asli. |
| 1.1.4 Simpan Akun dan Kirim Konfirmasi | Menyimpan akun baru, atau menyusun pesan gagal bila ada penolakan, lalu mengirim konfirmasi. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 1.1.1 Validasi Input Registrasi | data registrasi dan persetujuan data pribadi (dari Pencari Kerja)<br>data registrasi dan persetujuan data pribadi (dari Perusahaan / HR) | data registrasi valid (ke 1.1.2 Cek Duplikasi Email)<br>alasan penolakan (ke 1.1.4 Simpan Akun dan Kirim Konfirmasi) |
| 1.1.2 Cek Duplikasi Email | data registrasi valid (dari 1.1.1 Validasi Input Registrasi)<br>data email yang sudah terdaftar (dari D1 Akun) | data registrasi dengan email baru (ke 1.1.3 Hash Kata Sandi)<br>alasan penolakan (ke 1.1.4 Simpan Akun dan Kirim Konfirmasi) |
| 1.1.3 Hash Kata Sandi | data registrasi dengan email baru (dari 1.1.2 Cek Duplikasi Email) | data akun dengan hash sandi (ke 1.1.4 Simpan Akun dan Kirim Konfirmasi) |
| 1.1.4 Simpan Akun dan Kirim Konfirmasi | alasan penolakan (dari 1.1.1 Validasi Input Registrasi)<br>alasan penolakan (dari 1.1.2 Cek Duplikasi Email)<br>data akun dengan hash sandi (dari 1.1.3 Hash Kata Sandi) | akun baru (ke D1 Akun)<br>konfirmasi registrasi (ke Pencari Kerja)<br>konfirmasi registrasi (ke Perusahaan / HR) |

## Entitas eksternal

- Pencari Kerja
- Perusahaan / HR

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D1 | Akun | users |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | Pencari Kerja | 1.1.1 Validasi Input Registrasi | data registrasi dan persetujuan data pribadi |
| F2 | Perusahaan / HR | 1.1.1 Validasi Input Registrasi | data registrasi dan persetujuan data pribadi |
| F3 | 1.1.1 Validasi Input Registrasi | 1.1.2 Cek Duplikasi Email | data registrasi valid |
| F4 | 1.1.1 Validasi Input Registrasi | 1.1.4 Simpan Akun dan Kirim Konfirmasi | alasan penolakan |
| F5 | D1 Akun | 1.1.2 Cek Duplikasi Email | data email yang sudah terdaftar |
| F6 | 1.1.2 Cek Duplikasi Email | 1.1.3 Hash Kata Sandi | data registrasi dengan email baru |
| F7 | 1.1.2 Cek Duplikasi Email | 1.1.4 Simpan Akun dan Kirim Konfirmasi | alasan penolakan |
| F8 | 1.1.3 Hash Kata Sandi | 1.1.4 Simpan Akun dan Kirim Konfirmasi | data akun dengan hash sandi |
| F9 | 1.1.4 Simpan Akun dan Kirim Konfirmasi | D1 Akun | akun baru |
| F10 | 1.1.4 Simpan Akun dan Kirim Konfirmasi | Pencari Kerja | konfirmasi registrasi |
| F11 | 1.1.4 Simpan Akun dan Kirim Konfirmasi | Perusahaan / HR | konfirmasi registrasi |

## Spesifikasi proses primitif

Pseudocode berikut menjelaskan logika tiap proses. Ini panduan implementasi, bukan kode final.

### 1.1.1 Validasi Input Registrasi

```text
jika email tidak berformat benar -> tolak("email tidak valid")
jika sandi kurang dari 8 karakter atau tanpa huruf dan angka -> tolak("sandi lemah")
jika peran bukan seeker atau employer -> tolak("peran tidak valid")
jika persetujuan data pribadi tidak dicentang -> tolak("wajib menyetujui")
selain itu -> teruskan data ke 1.1.2
# tolak = kirim alasan ke 1.1.4
```

### 1.1.2 Cek Duplikasi Email

```text
akun = cari di D1 dengan email huruf kecil
jika akun ada -> tolak("email sudah terdaftar")
selain itu -> teruskan data ke 1.1.3
```

### 1.1.3 Hash Kata Sandi

```text
hash = argon2id(sandi)
hapus sandi asli dari memori
teruskan {email, hash, peran, consent_at = sekarang}
```

### 1.1.4 Simpan Akun dan Kirim Konfirmasi

```text
jika ada penolakan -> konfirmasi = gagal + alasan
selain itu -> simpan akun ke D1; konfirmasi = berhasil
kirim konfirmasi ke pencari kerja atau perusahaan sesuai peran
```

## Aturan penting

- Pesan gagal tidak membocorkan detail berlebih. Tetapi "email sudah terdaftar" tetap perlu ditampilkan agar pengguna bisa login.
- Kata sandi tidak pernah disimpan atau dicatat dalam bentuk asli.

## Keseimbangan dengan Level 2

Aliran masuk dan keluar dari proses 1.1 di Level 2 (lihat `dfd-level-2-1-autentikasi.md`) muncul semuanya di diagram ini, dengan nama data yang sama.
