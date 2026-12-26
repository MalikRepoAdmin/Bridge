# DFD Level 0 (Diagram Konteks)

Seluruh platform digambarkan sebagai satu proses (lingkaran) yang berhubungan dengan empat entitas eksternal. Tidak ada data store di level ini.

Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store.

```mermaid
flowchart LR
  E1["Pencari Kerja"]
  P0(("0<br/>Sistem Rekrutmen AI"))
  E2["Perusahaan / HR"]
  E3["Admin"]
  E4["LLM API"]
  E1 -->|"data registrasi dan login, data profil, CV dan koreksinya, permintaan layanan AI, lamaran yang disetujui"| P0
  P0 -->|"konfirmasi dan token sesi, hasil ekstraksi CV, rekomendasi lowongan, saran AI, draf surat lamaran, status lamaran"| E1
  E2 -->|"data registrasi dan login, profil perusahaan, kebutuhan posisi dan bobot, keputusan seleksi, permintaan laporan"| P0
  P0 -->|"konfirmasi dan token sesi, draf lowongan, peringkat dan detail kandidat, ringkasan rekrutmen"| E2
  E3 -->|"data login, keputusan verifikasi, permintaan log audit"| P0
  P0 -->|"token sesi, pengajuan verifikasi, log audit"| E3
  P0 -->|"teks CV, kebutuhan posisi, dan konteks untuk dianalisis"| E4
  E4 -->|"data terstruktur, nilai indikator, teks hasil AI, dan vektor embedding"| P0
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E1,E2,E3,E4 ent
  class P0 proc
```

## Proses

| Proses | Penjelasan |
|---|---|
| 0 Sistem Rekrutmen AI | Platform rekrutmen dua arah yang membantu pencari kerja membangun profil dan menemukan pekerjaan, serta membantu perusahaan mencocokkan dan mengurutkan kandidat. Diurai menjadi 8 proses di Level 1. |

## Entitas eksternal

| Entitas | Peran |
|---|---|
| Pencari Kerja | Mengelola profil dan CV, melihat rekomendasi, melamar, dan berlatih wawancara. |
| Perusahaan / HR | Menyusun lowongan, melihat peringkat kandidat, dan memutuskan seleksi. |
| Admin | Memverifikasi perusahaan dan memeriksa log audit. |
| LLM API | Sistem eksternal yang mengekstrak CV, menilai indikator, dan menghasilkan teks. |

## Aliran data

| Dari | Ke | Data |
|---|---|---|
| Pencari Kerja | 0 Sistem Rekrutmen AI | data registrasi dan login, data profil, CV dan koreksinya, permintaan layanan AI, lamaran yang disetujui |
| 0 Sistem Rekrutmen AI | Pencari Kerja | konfirmasi dan token sesi, hasil ekstraksi CV, rekomendasi lowongan, saran AI, draf surat lamaran, status lamaran |
| Perusahaan / HR | 0 Sistem Rekrutmen AI | data registrasi dan login, profil perusahaan, kebutuhan posisi dan bobot, keputusan seleksi, permintaan laporan |
| 0 Sistem Rekrutmen AI | Perusahaan / HR | konfirmasi dan token sesi, draf lowongan, peringkat dan detail kandidat, ringkasan rekrutmen |
| Admin | 0 Sistem Rekrutmen AI | data login, keputusan verifikasi, permintaan log audit |
| 0 Sistem Rekrutmen AI | Admin | token sesi, pengajuan verifikasi, log audit |
| 0 Sistem Rekrutmen AI | LLM API | teks CV, kebutuhan posisi, dan konteks untuk dianalisis |
| LLM API | 0 Sistem Rekrutmen AI | data terstruktur, nilai indikator, teks hasil AI, dan vektor embedding |

## Alur singkat

1. Pencari kerja dan perusahaan mendaftar lalu login, dan sistem membalas dengan token sesi.
2. Pencari kerja mengirim profil dan CV. Sistem meminta LLM mengekstraknya, lalu pengguna meninjau hasilnya.
3. Perusahaan mengirim kebutuhan posisi dan bobot. Sistem merapikannya lewat LLM dan mempublikasikannya.
4. Sistem mencocokkan kandidat dan lowongan, lalu mengirim rekomendasi ke pencari kerja dan peringkat ke HR.
5. Pencari kerja melamar, HR memutuskan, dan pencari kerja melihat statusnya.
6. Admin memverifikasi perusahaan dan memeriksa log audit.

## Keseimbangan

Aliran dari dan ke entitas eksternal di Level 1 sama dengan Level 0. Di Level 1 aliran itu dirinci per proses.
