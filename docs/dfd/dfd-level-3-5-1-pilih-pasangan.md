# DFD Level 3: Proses 5.1 Pilih Pasangan Kandidat dan Lowongan

Memilih pasangan yang layak dinilai: lowongan terbuka, dan kandidat yang sudah melamar atau profilnya dapat dicari.

Ini adalah uraian proses 5.1 dari DFD Level 2 (bagian dari 5.0 Matching dan Ranking). Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di level yang lebih atas. Proses di level ini sudah primitif, jadi tidak diurai lagi dan dijelaskan dengan pseudocode.

```mermaid
flowchart LR
  P3(("3.0<br/>Kelola CV"))
  P5_1_1(("5.1.1<br/>Tentukan Cakupan Pencocokan"))
  P4(("4.0<br/>Kelola Lowongan"))
  P6(("6.0<br/>Lamaran dan Seleksi"))
  E1["Pencari Kerja"]
  E2["Perusahaan / HR"]
  P5_1_2(("5.1.2<br/>Saring Lowongan Terbuka"))
  P5_1_3(("5.1.3<br/>Saring Kandidat yang Berhak"))
  D5[("D5 Lowongan")]
  P5_1_4(("5.1.4<br/>Pra-seleksi dengan Embedding"))
  D2[("D2 Profil Pencari")]
  D4[("D4 CV")]
  D6[("D6 Lamaran")]
  P5_1_5(("5.1.5<br/>Bentuk Daftar Pasangan"))
  P5_2(("5.2<br/>Nilai Tiap Indikator"))
  P3 -->|"CV siap dicocokkan"| P5_1_1
  P4 -->|"lowongan terbit"| P5_1_1
  P6 -->|"lamaran baru"| P5_1_1
  E1 -->|"permintaan rekomendasi lowongan"| P5_1_1
  E2 -->|"permintaan peringkat kandidat"| P5_1_1
  P5_1_1 -->|"cakupan pencocokan"| P5_1_2
  P5_1_1 -->|"cakupan pencocokan"| P5_1_3
  D5 -->|"syarat dan embedding lowongan"| P5_1_2
  P5_1_2 -->|"lowongan terbuka beserta syaratnya"| P5_1_4
  D2 -->|"profil kandidat"| P5_1_3
  D4 -->|"data dan embedding CV"| P5_1_3
  D6 -->|"daftar pelamar"| P5_1_3
  P5_1_3 -->|"kandidat yang berhak beserta datanya"| P5_1_4
  P5_1_4 -->|"pasangan terpilih"| P5_1_5
  P5_1_5 -->|"pasangan kandidat dan lowongan"| P5_2
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E1,E2 ent
  class P5_1_1,P5_1_2,P5_1_3,P5_1_4,P5_1_5 proc
  class P3,P4,P6,P5_2 ext
```

## Alur

1. Pemicu datang dari empat sumber: CV siap (3.0), lowongan terbit (4.0), lamaran baru (6.0), atau permintaan pencari kerja dan HR.
2. 5.1.1 menentukan cakupan: siapa yang dicocokkan dengan apa.
3. 5.1.2 memilih lowongan terbuka dari D5. 5.1.3 memilih kandidat berhak dari D2, D4, dan D6.
4. 5.1.4 mengambil kandidat paling mirip per lowongan lewat jarak vektor.
5. 5.1.5 membentuk paket per pasangan dan mengirimkannya ke 5.2.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 5.1.1 Tentukan Cakupan Pencocokan | Menentukan siapa dan apa yang dicocokkan, tergantung pemicunya. |
| 5.1.2 Saring Lowongan Terbuka | Memilih lowongan berstatus terbuka sesuai cakupan. |
| 5.1.3 Saring Kandidat yang Berhak | Memilih kandidat yang sudah melamar atau profilnya dapat dicari. |
| 5.1.4 Pra-seleksi dengan Embedding | Memilih kandidat yang paling mirip dengan tiap lowongan lewat jarak vektor. |
| 5.1.5 Bentuk Daftar Pasangan | Menggabungkan data tiap pasangan menjadi satu paket penilaian. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 5.1.1 Tentukan Cakupan Pencocokan | CV siap dicocokkan (dari 3.0 Kelola CV)<br>lowongan terbit (dari 4.0 Kelola Lowongan)<br>lamaran baru (dari 6.0 Lamaran dan Seleksi)<br>permintaan rekomendasi lowongan (dari Pencari Kerja)<br>permintaan peringkat kandidat (dari Perusahaan / HR) | cakupan pencocokan (ke 5.1.2 Saring Lowongan Terbuka)<br>cakupan pencocokan (ke 5.1.3 Saring Kandidat yang Berhak) |
| 5.1.2 Saring Lowongan Terbuka | cakupan pencocokan (dari 5.1.1 Tentukan Cakupan Pencocokan)<br>syarat dan embedding lowongan (dari D5 Lowongan) | lowongan terbuka beserta syaratnya (ke 5.1.4 Pra-seleksi dengan Embedding) |
| 5.1.3 Saring Kandidat yang Berhak | cakupan pencocokan (dari 5.1.1 Tentukan Cakupan Pencocokan)<br>profil kandidat (dari D2 Profil Pencari)<br>data dan embedding CV (dari D4 CV)<br>daftar pelamar (dari D6 Lamaran) | kandidat yang berhak beserta datanya (ke 5.1.4 Pra-seleksi dengan Embedding) |
| 5.1.4 Pra-seleksi dengan Embedding | lowongan terbuka beserta syaratnya (dari 5.1.2 Saring Lowongan Terbuka)<br>kandidat yang berhak beserta datanya (dari 5.1.3 Saring Kandidat yang Berhak) | pasangan terpilih (ke 5.1.5 Bentuk Daftar Pasangan) |
| 5.1.5 Bentuk Daftar Pasangan | pasangan terpilih (dari 5.1.4 Pra-seleksi dengan Embedding) | pasangan kandidat dan lowongan (ke 5.2 Nilai Tiap Indikator) |

## Entitas eksternal

- Pencari Kerja
- Perusahaan / HR

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D2 | Profil Pencari | seeker_profiles, educations, experiences, certifications, seeker_skills, skills |
| D4 | CV | cvs dan file CV di object storage |
| D5 | Lowongan | jobs, job_skills, job_criteria |
| D6 | Lamaran | applications, application_status_history |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | 3.0 Kelola CV | 5.1.1 Tentukan Cakupan Pencocokan | CV siap dicocokkan |
| F2 | 4.0 Kelola Lowongan | 5.1.1 Tentukan Cakupan Pencocokan | lowongan terbit |
| F3 | 6.0 Lamaran dan Seleksi | 5.1.1 Tentukan Cakupan Pencocokan | lamaran baru |
| F4 | Pencari Kerja | 5.1.1 Tentukan Cakupan Pencocokan | permintaan rekomendasi lowongan |
| F5 | Perusahaan / HR | 5.1.1 Tentukan Cakupan Pencocokan | permintaan peringkat kandidat |
| F6 | 5.1.1 Tentukan Cakupan Pencocokan | 5.1.2 Saring Lowongan Terbuka | cakupan pencocokan |
| F7 | 5.1.1 Tentukan Cakupan Pencocokan | 5.1.3 Saring Kandidat yang Berhak | cakupan pencocokan |
| F8 | D5 Lowongan | 5.1.2 Saring Lowongan Terbuka | syarat dan embedding lowongan |
| F9 | 5.1.2 Saring Lowongan Terbuka | 5.1.4 Pra-seleksi dengan Embedding | lowongan terbuka beserta syaratnya |
| F10 | D2 Profil Pencari | 5.1.3 Saring Kandidat yang Berhak | profil kandidat |
| F11 | D4 CV | 5.1.3 Saring Kandidat yang Berhak | data dan embedding CV |
| F12 | D6 Lamaran | 5.1.3 Saring Kandidat yang Berhak | daftar pelamar |
| F13 | 5.1.3 Saring Kandidat yang Berhak | 5.1.4 Pra-seleksi dengan Embedding | kandidat yang berhak beserta datanya |
| F14 | 5.1.4 Pra-seleksi dengan Embedding | 5.1.5 Bentuk Daftar Pasangan | pasangan terpilih |
| F15 | 5.1.5 Bentuk Daftar Pasangan | 5.2 Nilai Tiap Indikator | pasangan kandidat dan lowongan |

## Spesifikasi proses primitif

Pseudocode berikut menjelaskan logika tiap proses. Ini panduan implementasi, bukan kode final.

### 5.1.1 Tentukan Cakupan Pencocokan

```text
jika pemicu = CV siap          -> cakupan = {kandidat itu, semua lowongan terbuka}
jika pemicu = lowongan terbit   -> cakupan = {lowongan itu, semua kandidat berhak}
jika pemicu = lamaran baru      -> cakupan = {pasangan pelamar dan lowongannya}
jika pemicu = permintaan pencari kerja -> cakupan = {kandidat itu, semua lowongan terbuka}
jika pemicu = permintaan HR     -> cakupan = {lowongan itu, semua kandidat berhak}
```

### 5.1.2 Saring Lowongan Terbuka

```text
lowongan = D5 yang status = open dan sesuai cakupan
teruskan lowongan beserta syarat dan embedding ke 5.1.4
```

### 5.1.3 Saring Kandidat yang Berhak

```text
kandidat berhak jika:
  sudah melamar ke lowongan itu
  atau (is_searchable = true dan punya CV dengan parse_status = berhasil)
teruskan kandidat beserta profil dan embedding CV ke 5.1.4
```

### 5.1.4 Pra-seleksi dengan Embedding

```text
untuk tiap lowongan:
  ambil N kandidat dengan jarak vektor terdekat (mis. N = 50)
  buang yang kemiripannya di bawah ambang minimum
  pelamar yang sudah melamar selalu dipertahankan
```

### 5.1.5 Bentuk Daftar Pasangan

```text
untuk tiap pasangan terpilih:
  gabungkan profil, CV, dan syarat lowongan menjadi satu paket
buang pasangan ganda
kirim daftar pasangan ke 5.2
```

## Aturan penting

- Pra-seleksi embedding hanya menyempit daftar agar biaya LLM terkendali. Penilaian sebenarnya ada di 5.2.
- Kandidat yang belum melamar hanya dinilai jika profilnya dapat dicari (`is_searchable`).
- Nilai N dan ambang kemiripan adalah parameter yang perlu dikalibrasi dengan data nyata.

## Keseimbangan dengan Level 2

Aliran masuk dan keluar dari proses 5.1 di Level 2 (lihat `dfd-level-2-5-matching.md`) muncul semuanya di diagram ini, dengan nama data yang sama.
