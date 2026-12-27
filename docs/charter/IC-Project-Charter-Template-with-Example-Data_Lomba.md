  
**PROJECT CHARTER BRIDGE**  
GENERAL PROJECT INFORMATION

| PROJECT NAME |  |  | PROJECT MANAGER | PROJECT SPONSOR |
| :---- | :---- | ----- | ----- | :---: |
| Platform Job Portal Agentic: Bridge |  |  | Mohamad Malik Fajar Baihaqi | GDGOC |
| EMAIL |  | PHONE | ORGANIZATIONAL UNIT(S) |  |
| mohamadmalikfajarbaihaqi@gmail.com |  | 0859-0441-7152 | Software Engineering and Project Management  |  |
| GREEN BELTS ASSIGNED |   |   | EXPECTED START DATE | EXPECTED COMPLETION DATE |
| Kaawaan Akunang Dios (QA, Testing, Consultant)  |  |  | 12/25/2026 | 01/05/2027 |
| BLACK BELTS ASSIGNED |   |   | EXPECTED SAVINGS | ESTIMATED COSTS |
| Deco Akbar Prasetiya (Backend Programmer) |  |  | \$2 | \$1 |
| Bangkit Cahya Linuwih (Frontend Programmer) |  |  | \$2 | \$1 |
| Mohamad Malik Fajar Baihaqi (Project Management, Agent Orchestration) |  |  | \$2 | \$1 |

PROJECT OVERVIEW

| PROBLEM  OR ISSUE  | Pencari kerja entry-level dan fresh graduate di Indonesia sering kehilangan waktu dan energi karena melamar ke lowongan yang tidak jelas keaktifannya (ghost job / indikasi fiktif) tanpa transparansi sinyal risiko sebelum melamar. Di sisi lain, kepercayaan dua arah pada proses rekrutmen rendah karena klaim di CV mudah dilebih-lebihkan (overclaim), sementara penyesuaian CV, surat lamaran, dan pengisian template lamaran per perusahaan masih rawan salah isi atau halusinasi jika didelegasikan penuh ke LLM tanpa kontrol manusia. Portal kerja konvensional umumnya hanya menyediakan pencarian dan generate teks pasif, belum menyatukan audit risiko lowongan, pelacakan asal bukti klaim (evidence provenance), dan eksekusi agen dengan human-in-the-loop (HITL).  |
| :---- | :---- |
| PURPOSE OF PROJECT | Membangun aplikasi fungsional berbasis agen AI otonom (dengan tool calling terstruktur dan gerbang human-in-the-loop) untuk membantu pencari kerja entry-level/fresh grad mengevaluasi risiko lowongan, menjaga akurasi bukti klaim CV, serta menyiapkan paket lamaran yang terverifikasi. Memastikan seluruh aksi krusial seperti mengubah status klaim CV, mengirim evidence request, mengisi template lamaran, atau mengirim/menolak lamaran, tetap memiliki persetujuan eksplisit manusia dan jejak audit yang dapat dipertanggungjawabkan.    Menjaga ruang lingkup teknis tetap lean (tanpa OCR berat, scraping masif, fine-tuning model, atau integrasi payment gateway) agar siap diuji dan didemonstrasikan dalam siklus kompetisi GDG IPB University. |
| BUSINESS CASE | **Nilai bagi pengguna utama (entry-level/fresh grad):** Mengurangi wasted applications ke lowongan berisiko tinggi dan menurunkan risiko gagal screening akibat klaim yang tidak selaras dengan bukti. **Nilai bagi rekruter/verifier:** Mempercepat penyaringan awal berbasis must-have yang terpetakan buktinya, sambil mencegah auto-reject tanpa kendali manusia. **Keunggulan kompetitif & kelayakan lomba:** Memenuhi syarat inti kompetisi (agen otonom \+ tool calling \+ HITL) dengan diferensiasi yang jelas dibanding job board generik (Ghost-Job Risk Auditor, Claim Guard, dan Safe Template Autofill \+ Diff Review).   **Kesiapan implementasi:** Dapat divalidasi menggunakan seed metadata lowongan, CSV/JSON profil & bukti, serta alur state machine persetujuan yang deterministik tanpa ketergantungan API berbiaya/kompleksitas tinggi. |
| GOALS / METRICS | **Goal 1:** Transparansi Risiko Lowongan: 100% lowongan pada uji coba menampilkan skor/kartu risiko terpisah dari skor fit, lengkap dengan minimal 2 sinyal alasan yang dapat ditelusuri. **Goal 2:** Disiplin Human-in-the-Loop (HITL): 0% aksi krusial (submit lamaran, perubahan klaim final, pengiriman evidence request) dieksekusi tanpa status APPROVED manusia pada audit log.    **Goal 3:** Akurasi & Anti-Overclaim: ≥ 90% klaim UNVERIFIED\_CLAIM terdeteksi dan ditandai sebelum draft paket lamaran difinalisasi dalam skenario uji. **Goal 4:** Keandalan Tool Calling: ≥ 95% eksekusi alur agen melewati validasi skema tool atau masuk ke fallback/escalation terstruktur tanpa crash.   Goal 5 — Kesiapan Artefak Lomba: Seluruh komponen preliminary dan final tuntas tepat waktu dengan reproducible setup di repositori.  |
| EXPECTED DELIVERABLES | **Tahap Preliminary:** Dokumen Proposal (termasuk Project Charter, arsitektur agen, dan state machine HITL).    Repository GitHub berisi kode aplikasi fungsional, tool registry, skema DB, seed data, dan panduan menjalankan lokal.    Link Project (deployment/demo yang dapat diakses sesuai ketentuan panitia).    Video Demo yang memperlihatkan tool calling, flag risiko ghost job, pause HITL (Approve/Edit/Reject), dan audit log.    Poster ringkas menonjolkan masalah, hero feature, dan alur HITL.    Lembar Orisinalitas serta deklarasi batasan scope & guardrail.    **Tahap Final:** Pitch Deck (fokus pada problem-solution fit, trust mechanism, dan trade-off teknis).    Presentasi & Live Demo Aplikasi (skenario happy path, ambiguous claim, dan rejected/fallback flow).  |

PROJECT SCOPE

| WITHIN SCOPE | Aplikasi Inti & Peran Dasar: Satu aplikasi fungsional (web/mobile/desktop) dengan autentikasi dasar, RBAC sederhana (pelamar, verifier/rekruter mini, admin), serta katalog/detail lowongan berbasis seed data atau impor terstruktur.    Ghost-Job Risk Auditor: Agen memanggil tool inspeksi metadata lowongan (usia posting, frekuensi re-post, konsistensi gaji/domain rekruter, kelengkapan jobdesk) untuk menghasilkan kartu risiko terpisah dari skor fit. CV Evidence Provenance & Claim Guard: Pemetaan klaim CV ke status bukti (VERIFIED\_CREDENTIAL, PROOF\_LINK, UNVERIFIED\_CLAIM) dan penandaan klaim meragukan sebelum paket lamaran disusun. Tailored CV, Cover Letter & Safe Template Autofill: Penyusunan draf CV/surat lamaran sesuai jobdesk serta pengisian template lamaran dengan tampilan diff (mana yang terisi otomatis vs butuh input manual). HITL Evidence Request (Versi Ringan): Pembuatan draf permintaan konfirmasi terstruktur ke pembimbing/lead/HR dan pembaruan status bukti setelah ada persetujuan. Orkestrasi Agen & Konsol HITL: Tool registry deterministik, state machine persetujuan (PENDING\_APPROVAL, APPROVED, EDIT\_AND\_APPROVED, REJECTED, FAILED), fallback saat tool gagal, dan audit log yang dapat diekspor.    Artefak Kompetisi: Proposal, repositori GitHub, link project, video demo, poster, lembar orisinalitas, pitch deck, presentasi, dan live demo.  |
| :---- | :---- |
| OUTSIDE OF SCOPE | **Scraping Masif & Aggregator Real-Time:** Crawling otomatis lintas portal kerja besar (LinkedIn, JobStreet, Glints, dll.) atau sinkronisasi lowongan real-time berskala produksi. **OCR Berat & Computer Vision:** Ekstraksi teks kompleks dari foto dokumen/sertifikat rusak atau face/document forgery detection. **Verifikasi Legal / Kredensial Resmi Negara:** Integrasi langsung ke database kementerian, ijazah nasional, lembaga sertifikasi resmi, atau background check hukum. **Pelatihan Model Berat:** Fine-tuning LLM dari nol, pretraining, atau multi-agent swarm terdistribusi lintas node. **Transaksi Finansial & Monetisasi:** Payment gateway, escrow, billing langganan, pencairan dana, atau payout komisi. **Fitur Sosial & ATS Enterprise Penuh:** Messaging real-time skala besar, penjadwalan kalender multi-zona otomatis, interview video bawaan, atau analitik HR enterprise. |

TENTATIVE SCHEDULE

| KEY MILESTONE | START | FINISH |
| :---- | :---: | :---: |
| Form Project Team / Preliminary Review / Scope | 12/23/2026 | 12/25/2026 |
| Finalize Project Plan / Charter / SRS | 12/24/2026 | 12/25/2026 |
| Competition Registration | 12/25/2026 | 12/26/2026 |
| Design Phase | 12/25/2026 | 12/28/2026 |
| Implementation Phase | 12/27/2026 | 01/01/2027 |
| Deployment Phase | 01/01/2027 | 01/01/2027 |
| Testing Phase | 01/02/2027 | 01/02/2027 |
| Improvement Phase | 01/03/2027 | 01/05/2027 |
| Project Demo | 01/05/2027 | 01/05/2027 |
| Project Submission | 01/05/2027 | 01/06/2027 |

RESOURCES

| PROJECT TEAM | Mohamad Malik Fajar Baihaqi \- Project Manager, Agent Orchestration Deco Akbar Prasetiya \- Backend ProgrammerBangkit Cahya Linuwih \- Frontend Programmer | Kaawaan Akunang Dios \- QA, Tester, Consultant |
| :---- | :---- | :---- |
| SUPPORT RESOURCES | Project Management, Engineering, QA, Consultant |  |
| SPECIAL NEEDS | TBD |  |

COSTS

| COST TYPE | VENDOR / LABOR NAMES |  | RATE | QTY | AMOUNT |
| :---- | :---- | :---- | ----- | :---: | :---: |
| **Subscription** | Deepseek Flash |  | Rp84.000 | 1 | Rp84.000 |
| **Registration** | GDGOC Registration |  | Rp81.611 | 1 | Rp81.611 |
|  |  |  |  |  |  |
|  |  |  |  |  |  |
|  |  |  |  |  |  |
|  |  |  |  |  |  |
|  |  |  |  |  |  |
|  |   |   | TOTAL COSTS |  | Rp165.611 |

BENEFITS AND CUSTOMERS

| PROCESS OWNER | Mohamad Malik Fajar Baihaqi \- Project Manager  |  |  |  |  |
| :---- | :---- | :---- | :---- | :---- | :---- |
| KEY STAKEHOLDERS | Kaawaan Akunang Dios |  |  |  |  |
| FINAL CUSTOMER | Kalangan Pencari Kerja dan Penyedia Lowongan Pekerjaan di Indonesia |  |  |  |  |
| EXPECTED BENEFITS | Meningkatkan efisiensi pasar tenaga kerja melalui pencocokan yang lebih relevan, pengurangan pekerjaan administratif, dan penyediaan informasi keterampilan. **Efisiensi biaya rekrutmen:** Otomatisasi pembacaan CV, pengelompokan kandidat, dan pengelolaan data berpotensi mengurangi pekerjaan administratif berulang. **Pengurangan pengangguran friksional:** Informasi lowongan yang lebih relevan dapat membantu mempertemukan pencari kerja dan perusahaan secara lebih efisien. **Pengurangan skills mismatch:** Analisis kesenjangan keterampilan membantu pencari kerja memahami kompetensi yang dibutuhkan industri. **Peningkatan produktivitas:** Kandidat yang lebih sesuai berpotensi mempercepat adaptasi dan meningkatkan efektivitas kerja. **Perluasan akses kesempatan:** Platform web membuka akses terhadap lowongan lintas wilayah dan kategori pekerjaan. **Informasi pasar tenaga kerja:** Data agregat tentang permintaan keterampilan dan lowongan dapat membantu memahami tren kebutuhan tenaga kerja.  |  |  |  |  |
|   |   |   |   |   |   |

RISKS, CONSTRAINTS, AND ASSUMPTIONS

| RISKS | Project ini diInisialisasikan untuk keperluan submission kompetisi GDGOC, sehingga resiko mungkin muncul ada pada pembatasan request/token yang ditetapkan oleh platform deployment dan Provider Model AI.  Project ini juga belum direncanakan untuk tahap Maintenance secara berkelanjutan. |  |  |  |  |  |
| :---- | :---- | :---- | :---- | :---- | :---- | ----- |
| CONSTRAINTS | Kami mengembangkan Software Agentic ini dengan budget yang sangat kecil dan ketersediaan AI Model yang terbatas  |  |  |  |  |  |
| ASSUMPTIONS | Kami mengasumsikan proses SDLC mulai dari planning hingga deployment akan memakan biaya kira-kira  84.000(biaya registrasi lomba tidak dihitung).  Kami juga berasumsi bahwa unit/platform deployment bisa berjalan dan saling berkomunikasi dengan baik, Model AI dapat dikoordinasikan untuk kebutuhan demo. |  |  |  |  |  |
|   |  |   |   |   |   |   |
|   |  |   |   |   |   |   |
| PREPARED BY |  | TITLE |  |  |  | DATE |
| Mohamad Malik Fajar Baihaqi |  | Project Manager |  |  |  | 12/24/2026 |

|  DISCLAIMER  Any articles, templates, or information provided by Smartsheet on the website are for reference only. While we strive to keep the information up to date and correct, we make no representations or warranties of any kind, express or implied, about the completeness, accuracy, reliability, suitability, or availability with respect to the website or the information, articles, templates, or related graphics contained on the website. Any reliance you place on such information is therefore strictly at your own risk. |
| ----- |

