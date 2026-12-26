# DFD Level 2: Proses 2.0 Kelola Profil

Profil pencari kerja dan perusahaan, verifikasi perusahaan oleh admin, serta pengaturan visibilitas profil.

Ini adalah uraian proses 2.0 dari DFD Level 1. Lingkaran adalah proses, kotak adalah entitas eksternal, dan silinder adalah data store. Lingkaran putus-putus abu-abu adalah proses lain di Level 1.

```mermaid
flowchart LR
  E1["Pencari Kerja"]
  P2_1(("2.1<br/>Kelola Profil Pencari"))
  D2[("D2 Profil Pencari")]
  E2["Perusahaan / HR"]
  P2_2(("2.2<br/>Kelola Profil Perusahaan"))
  D3[("D3 Perusahaan")]
  P2_3(("2.3<br/>Verifikasi Perusahaan"))
  E3["Admin"]
  P2_4(("2.4<br/>Atur Visibilitas Profil"))
  D8[("D8 Audit")]
  E1 -->|"data profil pencari"| P2_1
  D2 -->|"profil tersimpan"| P2_1
  P2_1 -->|"profil pencari"| D2
  P2_1 -->|"tampilan profil pencari"| E1
  E2 -->|"data profil perusahaan"| P2_2
  D3 -->|"data perusahaan"| P2_2
  P2_2 -->|"profil perusahaan"| D3
  P2_2 -->|"tampilan profil perusahaan"| E2
  P2_2 -->|"pengajuan verifikasi"| P2_3
  D3 -->|"data perusahaan"| P2_3
  P2_3 -->|"berkas pengajuan verifikasi"| E3
  E3 -->|"keputusan verifikasi"| P2_3
  P2_3 -->|"status verifikasi"| D3
  P2_3 -->|"hasil verifikasi"| E2
  E1 -->|"pengaturan visibilitas dan persetujuan"| P2_4
  P2_4 -->|"status is_searchable"| D2
  P2_4 -->|"catatan perubahan persetujuan"| D8
  classDef ent fill:#e8f1ff,stroke:#3b6fd4
  classDef proc fill:#fff4d6,stroke:#c28a00
  classDef ext fill:#f2f2f2,stroke:#888,stroke-dasharray:5 5
  class E1,E2,E3 ent
  class P2_1,P2_2,P2_3,P2_4 proc
```

## Alur

1. Pencari kerja mengirim data profil ke 2.1. Proses ini menyimpannya ke D2 dan menampilkan profil terbaru.
2. Perusahaan mengirim profil organisasi ke 2.2, yang menyimpannya ke D3 lalu meneruskan pengajuan verifikasi ke 2.3.
3. 2.3 mengirim berkas pengajuan ke admin. Admin membalas dengan keputusan, 2.3 memperbarui status verifikasi di D3 dan memberi tahu perusahaan.
4. Pencari kerja memakai 2.4 untuk mengizinkan atau menarik izin profilnya muncul di pencarian kandidat. Status disimpan ke D2 dan perubahannya dicatat ke D8.

## Sub-proses

| Proses | Penjelasan |
|---|---|
| 2.1 Kelola Profil Pencari | Menyimpan dan menampilkan profil pencari kerja: pendidikan, pengalaman, sertifikasi, dan keterampilan. |
| 2.2 Kelola Profil Perusahaan | Menyimpan dan menampilkan profil perusahaan, lalu mengajukan verifikasi. |
| 2.3 Verifikasi Perusahaan | Admin memeriksa pengajuan dan menetapkan status verifikasi perusahaan. |
| 2.4 Atur Visibilitas Profil | Mengatur apakah profil boleh muncul di pencarian kandidat (is_searchable, awalnya false) dan mencatat persetujuannya. |

## Masukan dan keluaran tiap sub-proses

| Proses | Masukan | Keluaran |
|---|---|---|
| 2.1 Kelola Profil Pencari | data profil pencari (dari Pencari Kerja)<br>profil tersimpan (dari D2 Profil Pencari) | profil pencari (ke D2 Profil Pencari)<br>tampilan profil pencari (ke Pencari Kerja) |
| 2.2 Kelola Profil Perusahaan | data profil perusahaan (dari Perusahaan / HR)<br>data perusahaan (dari D3 Perusahaan) | profil perusahaan (ke D3 Perusahaan)<br>tampilan profil perusahaan (ke Perusahaan / HR)<br>pengajuan verifikasi (ke 2.3 Verifikasi Perusahaan) |
| 2.3 Verifikasi Perusahaan | pengajuan verifikasi (dari 2.2 Kelola Profil Perusahaan)<br>data perusahaan (dari D3 Perusahaan)<br>keputusan verifikasi (dari Admin) | berkas pengajuan verifikasi (ke Admin)<br>status verifikasi (ke D3 Perusahaan)<br>hasil verifikasi (ke Perusahaan / HR) |
| 2.4 Atur Visibilitas Profil | pengaturan visibilitas dan persetujuan (dari Pencari Kerja) | status is_searchable (ke D2 Profil Pencari)<br>catatan perubahan persetujuan (ke D8 Audit) |

## Entitas eksternal

- Pencari Kerja
- Perusahaan / HR
- Admin

## Data store

| Kode | Nama | Isi |
|---|---|---|
| D2 | Profil Pencari | seeker_profiles, educations, experiences, certifications, seeker_skills, skills |
| D3 | Perusahaan | companies |
| D8 | Audit | audit_logs |

## Aliran data

| No | Dari | Ke | Data |
|---|---|---|---|
| F1 | Pencari Kerja | 2.1 Kelola Profil Pencari | data profil pencari |
| F2 | D2 Profil Pencari | 2.1 Kelola Profil Pencari | profil tersimpan |
| F3 | 2.1 Kelola Profil Pencari | D2 Profil Pencari | profil pencari |
| F4 | 2.1 Kelola Profil Pencari | Pencari Kerja | tampilan profil pencari |
| F5 | Perusahaan / HR | 2.2 Kelola Profil Perusahaan | data profil perusahaan |
| F6 | D3 Perusahaan | 2.2 Kelola Profil Perusahaan | data perusahaan |
| F7 | 2.2 Kelola Profil Perusahaan | D3 Perusahaan | profil perusahaan |
| F8 | 2.2 Kelola Profil Perusahaan | Perusahaan / HR | tampilan profil perusahaan |
| F9 | 2.2 Kelola Profil Perusahaan | 2.3 Verifikasi Perusahaan | pengajuan verifikasi |
| F10 | D3 Perusahaan | 2.3 Verifikasi Perusahaan | data perusahaan |
| F11 | 2.3 Verifikasi Perusahaan | Admin | berkas pengajuan verifikasi |
| F12 | Admin | 2.3 Verifikasi Perusahaan | keputusan verifikasi |
| F13 | 2.3 Verifikasi Perusahaan | D3 Perusahaan | status verifikasi |
| F14 | 2.3 Verifikasi Perusahaan | Perusahaan / HR | hasil verifikasi |
| F15 | Pencari Kerja | 2.4 Atur Visibilitas Profil | pengaturan visibilitas dan persetujuan |
| F16 | 2.4 Atur Visibilitas Profil | D2 Profil Pencari | status is_searchable |
| F17 | 2.4 Atur Visibilitas Profil | D8 Audit | catatan perubahan persetujuan |

## Aturan penting

- Hanya perusahaan berstatus terverifikasi yang boleh mempublikasikan lowongan (dicek di 4.4).
- `is_searchable` bernilai false sampai pencari kerja menyetujuinya.

## Keseimbangan dengan Level 1

Aliran yang masuk dan keluar dari proses 2.0 di Level 1 muncul semuanya di diagram ini sebagai aliran dari atau ke entitas, data store, atau proses lain.
