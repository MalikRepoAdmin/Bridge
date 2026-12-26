# DFD Level 3: Proses 3.3 Tinjau dan Simpan CV

Menampilkan hasil ekstraksi untuk ditinjau, lalu menyimpan data final ke CV dan memperbarui profil.

Ini adalah uraian proses 3.3 dari DFD Level 2 (bagian dari 3.0 Kelola CV). Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di level yang lebih atas. Proses di level ini sudah primitif, jadi tidak diurai lagi dan dijelaskan dengan pseudocode.

```mermaid
flowchart LR
  P3_2(("3.2<br/>Ekstraksi Isi CV"))
  P3_3_1(("3.3.1<br/>Tampilkan Hasil Ekstraksi"))
  E1["Pencari Kerja"]
  P3_3_2(("3.3.2<br/>Terapkan Koreksi Pengguna"))
  P3_3_3(("3.3.3<br/>Simpan Data CV Final"))
  D4[("D4 CV")]
  P3_4(("3.4<br/>Buat Embedding CV"))
  P3_3_4(("3.3.4<br/>Sinkronkan ke Profil"))
  D2[("D2 Profil Pencari")]
  P3_2 -->|"hasil ekstraksi"| P3_3_1
  P3_3_1 -->|"hasil ekstraksi untuk ditinjau"| E1
  P3_3_1 -->|"hasil ekstraksi yang ditampilkan"| P3_3_2
  E1 -->|"koreksi dan persetujuan"| P3_3_2
  P3_3_2 -->|"data CV yang sudah dikoreksi"| P3_3_3
  P3_3_3 -->|"data CV final"| D4
  P3_3_3 -->|"CV disetujui"| P3_4
  P3_3_3 -->|"data CV tersimpan"| P3_3_4
  P3_3_4 -->|"data profil dari CV"| D2
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E1 ent
  class P3_3_1,P3_3_2,P3_3_3,P3_3_4 proc
  class P3_2,P3_4 ext
```

## Alur

1. Hasil ekstraksi dari 3.2 ditampilkan oleh 3.3.1 ke pengguna, dengan bidang kosong ditandai.
2. Pengguna mengoreksi dan menyetujui. 3.3.2 menerapkan koreksi tersebut.
3. 3.3.3 menyimpan data CV final ke D4 dan mengirim sinyal "CV disetujui" ke 3.4.
4. 3.3.4 memperbarui profil di D2 dari data CV final.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 3.3.1 Tampilkan Hasil Ekstraksi | Menampilkan hasil ekstraksi berdampingan dengan teks asli dan menandai bidang kosong. |
| 3.3.2 Terapkan Koreksi Pengguna | Menerapkan koreksi pengguna dan menunggu persetujuan. |
| 3.3.3 Simpan Data CV Final | Menyimpan data CV final dan menandai CV disetujui. |
| 3.3.4 Sinkronkan ke Profil | Memperbarui profil dari data CV final. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 3.3.1 Tampilkan Hasil Ekstraksi | hasil ekstraksi (dari 3.2 Ekstraksi Isi CV) | hasil ekstraksi untuk ditinjau (ke Pencari Kerja)<br>hasil ekstraksi yang ditampilkan (ke 3.3.2 Terapkan Koreksi Pengguna) |
| 3.3.2 Terapkan Koreksi Pengguna | hasil ekstraksi yang ditampilkan (dari 3.3.1 Tampilkan Hasil Ekstraksi)<br>koreksi dan persetujuan (dari Pencari Kerja) | data CV yang sudah dikoreksi (ke 3.3.3 Simpan Data CV Final) |
| 3.3.3 Simpan Data CV Final | data CV yang sudah dikoreksi (dari 3.3.2 Terapkan Koreksi Pengguna) | data CV final (ke D4 CV)<br>CV disetujui (ke 3.4 Buat Embedding CV)<br>data CV tersimpan (ke 3.3.4 Sinkronkan ke Profil) |
| 3.3.4 Sinkronkan ke Profil | data CV tersimpan (dari 3.3.3 Simpan Data CV Final) | data profil dari CV (ke D2 Profil Pencari) |

## Entitas eksternal

- Pencari Kerja

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D2 | Profil Pencari | seeker_profiles, educations, experiences, certifications, seeker_skills, skills |
| D4 | CV | cvs dan file CV di object storage |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | 3.2 Ekstraksi Isi CV | 3.3.1 Tampilkan Hasil Ekstraksi | hasil ekstraksi |
| F2 | 3.3.1 Tampilkan Hasil Ekstraksi | Pencari Kerja | hasil ekstraksi untuk ditinjau |
| F3 | 3.3.1 Tampilkan Hasil Ekstraksi | 3.3.2 Terapkan Koreksi Pengguna | hasil ekstraksi yang ditampilkan |
| F4 | Pencari Kerja | 3.3.2 Terapkan Koreksi Pengguna | koreksi dan persetujuan |
| F5 | 3.3.2 Terapkan Koreksi Pengguna | 3.3.3 Simpan Data CV Final | data CV yang sudah dikoreksi |
| F6 | 3.3.3 Simpan Data CV Final | D4 CV | data CV final |
| F7 | 3.3.3 Simpan Data CV Final | 3.4 Buat Embedding CV | CV disetujui |
| F8 | 3.3.3 Simpan Data CV Final | 3.3.4 Sinkronkan ke Profil | data CV tersimpan |
| F9 | 3.3.4 Sinkronkan ke Profil | D2 Profil Pencari | data profil dari CV |

## Spesifikasi proses primitif

Pseudocode berikut menjelaskan logika tiap proses. Ini panduan implementasi, bukan kode final.

### 3.3.1 Tampilkan Hasil Ekstraksi

```text
tampilkan tiap bidang hasil ekstraksi berdampingan dengan teks asli
tandai bidang yang kosong
kirim tampilan ke pengguna
```

### 3.3.2 Terapkan Koreksi Pengguna

```text
untuk tiap bidang: jika pengguna mengubah -> pakai nilai pengguna
jika pengguna belum menyetujui -> tunggu
teruskan data yang sudah dikoreksi ke 3.3.3
```

### 3.3.3 Simpan Data CV Final

```text
simpan data final ke D4 (parsed_data)
tandai CV sebagai disetujui
kirim sinyal "CV disetujui" ke 3.4
teruskan data tersimpan ke 3.3.4
```

### 3.3.4 Sinkronkan ke Profil

```text
untuk pendidikan, pengalaman, sertifikasi, dan skill dari CV:
  tambahkan ke D2 bila belum ada
  jika sudah ada dan berbeda -> perbarui hanya yang disetujui pengguna
```

## Aturan penting

- Hasil AI tidak pernah masuk ke profil tanpa persetujuan pengguna.

## Keseimbangan dengan Level 2

Aliran masuk dan keluar dari proses 3.3 di Level 2 (lihat `dfd-level-2-3-cv.md`) muncul semuanya di diagram ini, dengan nama data yang sama.
