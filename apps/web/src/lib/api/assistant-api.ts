import { ApiError, apiClient } from "@/lib/api/client";
import type { components } from "@/lib/api/openapi";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore } from "@/mocks/mockStore";

type SkillGapResponse = components["schemas"]["SkillGapResponse"];

export const AI_DISCLAIMER_TEXT =
  "Hasil Asisten AI dapat keliru dan tidak menjamin hasil seleksi. Riwayat chat & latihan wawancara tidak disimpan permanen.";

export type SkillGapStatus = "matched" | "level_below_min" | "missing";

export interface SkillGapRow {
  skillId: string;
  name: string;
  isRequired: boolean;
  userLevel: number;
  minLevel: number;
  status: SkillGapStatus;
  learningSuggestion: string;
}

export interface SkillGapAnalysisResult {
  jobId: string;
  jobTitle: string;
  companyName: string;
  readinessPercent: number;
  matchedCount: number;
  gapCount: number;
  rows: SkillGapRow[];
}

export interface CvAnalysisSuggestion {
  id: string;
  category: "Struktur" | "Kelengkapan" | "Relevansi";
  priority: "high" | "recommended";
  title: string;
  issue: string;
  concreteExample: string;
}

export interface CvAnalysisResult {
  cvFileName: string;
  overallScore: number;
  structureScore: number;
  completenessScore: number;
  relevanceScore: number;
  summary: string;
  suggestions: CvAnalysisSuggestion[];
  analyzedAtLabel: string;
}

export type InterviewQuestionCategory = "Campuran" | "Teknis" | "Perilaku";

export interface InterviewQuestionItem {
  id: string;
  category: "Teknis" | "Perilaku";
  question: string;
}

export interface InterviewFeedbackResult {
  score: number;
  feedback: string;
  strengths: string[];
  improvements: string[];
  strongerExample: string;
  disclaimer: string;
}

export interface CareerChatBulletPoint {
  lead: string;
  body: string;
}

export interface CareerChatReply {
  answer: string;
  intro?: string;
  points?: CareerChatBulletPoint[];
  followUps?: string[];
  disclaimer: string;
}

const JOB_SKILL_REQUIREMENTS: Record<
  string,
  Array<{ name: string; isRequired: boolean; minLevel: number; suggestion: string }>
> = {
  job_ggl_101: [
    {
      name: "Node.js",
      isRequired: true,
      minLevel: 4,
      suggestion: "Perkuat pola concurrency, stream handling, dan profiling memori produksi.",
    },
    {
      name: "PostgreSQL",
      isRequired: true,
      minLevel: 4,
      suggestion: "Latih optimasi query EXPLAIN ANALYZE, indexing komposit, dan transaksi terisolasi.",
    },
    {
      name: "TypeScript",
      isRequired: true,
      minLevel: 4,
      suggestion: "Gunakan strict mode, discriminated unions, dan validasi schema runtime.",
    },
    {
      name: "Docker",
      isRequired: true,
      minLevel: 3,
      suggestion: "Bangun multi-stage Dockerfile & docker-compose untuk API + PostgreSQL lokal.",
    },
    {
      name: "System Design",
      isRequired: true,
      minLevel: 3,
      suggestion: "Pelajari caching Redis, rate limiting, dan arsitektur antrean asinkron.",
    },
    {
      name: "gRPC",
      isRequired: false,
      minLevel: 2,
      suggestion: "Buat layanan proto sederhana untuk komunikasi antar-microservice.",
    },
  ],
  job_aws_102: [
    {
      name: "Node.js",
      isRequired: true,
      minLevel: 3,
      suggestion: "Siapkan pola handler serverless dan logging terstruktur.",
    },
    {
      name: "REST API",
      isRequired: true,
      minLevel: 4,
      suggestion: "Terapkan idempotency key, pagination cursor, dan OpenAPI contract-first.",
    },
    {
      name: "AWS Lambda",
      isRequired: true,
      minLevel: 3,
      suggestion: "Ikuti lab AWS Skill Builder untuk deployment Lambda + API Gateway.",
    },
    {
      name: "Docker",
      isRequired: true,
      minLevel: 3,
      suggestion: "Latih containerisasi layanan backend dan image minimal Alpine.",
    },
    {
      name: "CI/CD",
      isRequired: false,
      minLevel: 2,
      suggestion: "Siapkan pipeline GitHub Actions untuk lint, unit test, dan build otomatis.",
    },
  ],
  job_kd_204: [
    {
      name: "Node.js",
      isRequired: true,
      minLevel: 3,
      suggestion: "Pastikan penguasaan Express middleware dan manajemen error terpusat.",
    },
    {
      name: "React",
      isRequired: true,
      minLevel: 4,
      suggestion: "Perdalam manajemen state asinkron dan komposisi komponen modular.",
    },
    {
      name: "PostgreSQL",
      isRequired: true,
      minLevel: 3,
      suggestion: "Latih migrasi skema dan relasi many-to-many.",
    },
    {
      name: "Kubernetes",
      isRequired: false,
      minLevel: 2,
      suggestion: "Pelajari konsep dasar Pod, Deployment, dan Service dengan Minikube.",
    },
  ],
  job_nlm_104: [
    {
      name: "Analisis Data",
      isRequired: true,
      minLevel: 3,
      suggestion: "Latih penyusunan dashboard metrik penjualan dan funnel konversi.",
    },
    {
      name: "Komunikasi",
      isRequired: true,
      minLevel: 4,
      suggestion: "Siapkan presentasi studi kasus bernilai bisnis yang ringkas untuk klien.",
    },
    {
      name: "B2B Sales",
      isRequired: true,
      minLevel: 3,
      suggestion: "Pelajari tahapan prospecting, discovery call, dan penyusunan proposal B2B.",
    },
    {
      name: "CRM",
      isRequired: true,
      minLevel: 3,
      suggestion: "Coba simulasi manajemen pipeline prospek memakai HubSpot Free CRM.",
    },
    {
      name: "Negosiasi",
      isRequired: false,
      minLevel: 3,
      suggestion: "Latih skenario negosiasi SLA dan skema harga kontrak logistik.",
    },
  ],
};

function createRateLimitError(): ApiError {
  return new ApiError({
    status: 429,
    code: "RATE_LIMITED",
    message: "Kuota harian Asisten AI (20 permintaan/hari) telah habis. Direset pukul 00:00 WIB.",
    details: [{ reset_at: "00:00 WIB" }],
  });
}

function assertAndConsumeQuota(): void {
  const ok = useMockStore.getState().consumeAssistantQuota();
  if (!ok) {
    throw createRateLimitError();
  }
}

/**
 * FR-AST-02: Analisis Skill Gap deterministik berbasis data profil vs lowongan.
 * TIDAK memotong kuota AI dan tetap berjalan penuh meskipun kuota AI 0/20 (429).
 */
export async function analyzeSkillGapApi(jobId: string): Promise<SkillGapAnalysisResult> {
  if (!IS_MOCK_MODE) {
    const res = await apiClient.post<SkillGapResponse>("/assistant/skill-gap", { job_id: jobId });
    const rows: SkillGapRow[] = (res.gaps ?? []).map((g) => {
      const userLevel = g.user_level ?? 0;
      const minLevel = g.min_level ?? 3;
      const status: SkillGapStatus =
        g.gap_type === "missing"
          ? "missing"
          : g.gap_type === "level_below_min" || g.gap_type === "level_unknown"
            ? "level_below_min"
            : "matched";
      return {
        skillId: g.skill_id,
        name: g.name,
        isRequired: g.is_required,
        userLevel,
        minLevel,
        status,
        learningSuggestion:
          (g.learning_suggestions ?? []).join(" ") ||
          `Perkuat penguasaan ${g.name} sesuai kebutuhan posisi.`,
      };
    });
    const matchedCount = rows.filter((r) => r.status === "matched").length;
    const gapCount = rows.length - matchedCount;
    const totalTarget = rows.reduce((sum, r) => sum + r.minLevel, 0);
    const totalAchieved = rows.reduce((sum, r) => sum + Math.min(r.userLevel, r.minLevel), 0);
    const readinessPercent = totalTarget > 0 ? Math.round((totalAchieved / totalTarget) * 100) : 0;

    return {
      jobId: res.job_id,
      jobTitle: "Lowongan Target",
      companyName: "",
      readinessPercent,
      matchedCount,
      gapCount,
      rows,
    };
  }

  const state = useMockStore.getState();
  const job = state.jobs.find((j) => j.id === jobId) ?? state.jobs[0];
  const requirements = JOB_SKILL_REQUIREMENTS[job.id] ?? [
    ...job.skillsMatched.map((name) => ({
      name,
      isRequired: true,
      minLevel: 3,
      suggestion: `Pertahankan dan dokumentasikan proyek nyata menggunakan ${name}.`,
    })),
    ...job.skillsMissing.map((name) => ({
      name,
      isRequired: true,
      minLevel: 3,
      suggestion: `Pelajari dasar hingga proyek mini menggunakan ${name} selama 1–2 minggu.`,
    })),
  ];

  const rows: SkillGapRow[] = requirements.map((req, idx) => {
    const levelEntry = Object.entries(state.seekerSkillLevels).find(
      ([k]) => k.toLowerCase() === req.name.toLowerCase(),
    );
    const hasInCvSkills = state.cvData.skills.some(
      (s) => s.toLowerCase() === req.name.toLowerCase() || s.toLowerCase().startsWith(req.name.toLowerCase()),
    );
    const userLevel = levelEntry ? levelEntry[1] : hasInCvSkills ? 3 : 0;

    let status: SkillGapStatus = "matched";
    if (userLevel === 0) status = "missing";
    else if (userLevel < req.minLevel) status = "level_below_min";

    return {
      skillId: `sk_${job.id}_${idx}`,
      name: req.name,
      isRequired: req.isRequired,
      userLevel,
      minLevel: req.minLevel,
      status,
      learningSuggestion: req.suggestion,
    };
  });

  const matchedCount = rows.filter((r) => r.status === "matched").length;
  const gapCount = rows.length - matchedCount;
  const totalTarget = rows.reduce((sum, r) => sum + r.minLevel, 0);
  const totalAchieved = rows.reduce((sum, r) => sum + Math.min(r.userLevel, r.minLevel), 0);
  const readinessPercent = totalTarget > 0 ? Math.round((totalAchieved / totalTarget) * 100) : 0;

  return {
    jobId: job.id,
    jobTitle: job.title,
    companyName: job.company,
    readinessPercent,
    matchedCount,
    gapCount,
    rows,
  };
}

/**
 * FR-AST-01: Analisis Kualitas CV asinkron (202 Accepted + polling GET /tasks/{id}).
 */
export async function requestCvAnalysisApi(params: {
  cvId: string;
  cvFileName: string;
  simulateFail?: boolean;
}): Promise<{ task_id: string }> {
  if (!IS_MOCK_MODE) {
    try {
      const res = await apiClient.post<{ task_id: string }>("/assistant/cv-analysis", {
        cv_id: params.cvId,
      });
      useMockStore.getState().setAssistantCvTask({
        taskId: res.task_id,
        cvId: params.cvId,
        cvFileName: params.cvFileName,
      });
      return res;
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        useMockStore.getState().setAssistantQuotaRemaining(0);
        throw err;
      }
      // Fallback ke mock async pipeline
    }
  }

  assertAndConsumeQuota();

  const taskId = `tsk_cv_ast_${Date.now()}`;
  const store = useMockStore.getState();
  store.setAssistantCvTask({
    taskId,
    cvId: params.cvId,
    cvFileName: params.cvFileName,
  });
  store.setTaskState({
    task_id: taskId,
    status: "pending",
    result: null,
    error: null,
  });

  window.setTimeout(() => {
    useMockStore.getState().setTaskState({
      task_id: taskId,
      status: "processing",
      result: null,
      error: null,
    });
  }, 800);

  window.setTimeout(() => {
    if (params.simulateFail) {
      useMockStore.getState().setTaskState({
        task_id: taskId,
        status: "failed",
        result: null,
        error: "Layanan analisis AI sedang sibuk (timeout). Silakan coba ulangi beberapa saat lagi.",
      });
      return;
    }

    const result: CvAnalysisResult = {
      cvFileName: params.cvFileName,
      overallScore: 84,
      structureScore: 90,
      completenessScore: 78,
      relevanceScore: 85,
      summary:
        "Struktur CV sudah bersih dan ramah ATS, namun beberapa pencapaian kuantitatif serta keahlian infrastruktur cloud masih perlu dilengkapi agar lebih kuat untuk peran Backend Engineer.",
      analyzedAtLabel: "Baru saja selesai",
      suggestions: [
        {
          id: "sug_1",
          category: "Kelengkapan",
          priority: "high",
          title: "Sertakan bukti atau konteks terukur pada klaim konversi checkout 40%",
          issue:
            "Klaim angka besar tanpa penjelasan baseline atau metodologi sering ditahan oleh Claim Guard atau dipertanyakan pewawancara.",
          concreteExample:
            "\"Mengoptimasi query checkout PostgreSQL sehingga waktu respons turun dari 1,4 detik ke 380 ms dan mendukung peningkatan penyelesaian transaksi.\"",
        },
        {
          id: "sug_2",
          category: "Relevansi",
          priority: "high",
          title: "Tambahkan pengalaman kontainerisasi (Docker) atau CI/CD di bagian proyek",
          issue:
            "Sebagian besar lowongan Backend Engineer mensyaratkan pemahaman dasar deployment container, namun belum terlihat jelas di deskripsi proyek.",
          concreteExample:
            "\"Mengemas REST API Node.js dan PostgreSQL menggunakan Docker Compose serta menjalankan pengujian otomatis via GitHub Actions.\"",
        },
        {
          id: "sug_3",
          category: "Struktur",
          priority: "recommended",
          title: "Urutkan keahlian teknis berdasarkan kategori agar cepat dipindai HR",
          issue:
            "Daftar keahlian yang digabung dalam satu baris datar membuat HR membutuhkan waktu lebih lama untuk membedakan bahasa, basis data, dan tools.",
          concreteExample:
            "Bahasa: TypeScript, JavaScript • Backend & DB: Node.js, Express, PostgreSQL • Alat: Git, Docker, REST API.",
        },
      ],
    };

    useMockStore.getState().setTaskState({
      task_id: taskId,
      status: "success",
      result,
      error: null,
    });
  }, 2200);

  return { task_id: taskId };
}

/**
 * FR-AST-03: Buat pertanyaan latihan wawancara (stateless).
 */
export async function generateInterviewQuestionsApi(params: {
  jobId: string;
  positionTitle: string;
  category: InterviewQuestionCategory;
}): Promise<InterviewQuestionItem[]> {
  if (!IS_MOCK_MODE) {
    try {
      const res = await apiClient.post<{ questions: string[] }>(
        "/assistant/interview/questions",
        {
          job_id: params.jobId,
          position_title: params.positionTitle,
          count: 4,
        },
      );
      return res.questions.map((q, idx) => ({
        id: `q_${Date.now()}_${idx}`,
        category: params.category === "Perilaku" ? "Perilaku" : idx % 2 === 0 ? "Teknis" : "Perilaku",
        question: q,
      }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        useMockStore.getState().setAssistantQuotaRemaining(0);
        throw err;
      }
    }
  }

  assertAndConsumeQuota();
  await new Promise((r) => setTimeout(r, 650));

  const technicalPool: InterviewQuestionItem[] = [
    {
      id: `q_t1_${Date.now()}`,
      category: "Teknis",
      question: `Untuk posisi ${params.positionTitle}, bagaimana Anda merancang endpoint pembayaran agar tetap idempotent ketika pengguna menekan tombol bayar dua kali?`,
    },
    {
      id: `q_t2_${Date.now()}`,
      category: "Teknis",
      question:
        "Bagaimana pendekatan Anda dalam mendiagnosis dan mengoptimasi query PostgreSQL yang tiba-tiba melambat di lingkungan produksi?",
    },
    {
      id: `q_t3_${Date.now()}`,
      category: "Teknis",
      question:
        "Kapan Anda memilih pemrosesan asinkron dengan antrean (queue) dibandingkan respons sinkron langsung pada REST API?",
    },
  ];

  const behavioralPool: InterviewQuestionItem[] = [
    {
      id: `q_b1_${Date.now()}`,
      category: "Perilaku",
      question:
        "Ceritakan pengalaman saat Anda menemukan bug kritis menjelang rilis. Langkah konkret apa yang Anda ambil bersama tim?",
    },
    {
      id: `q_b2_${Date.now()}`,
      category: "Perilaku",
      question:
        "Bagaimana cara Anda menjelaskan kendala teknis kepada rekan non-teknis agar prioritas fitur tetap selaras dengan target bisnis?",
    },
    {
      id: `q_b3_${Date.now()}`,
      category: "Perilaku",
      question:
        "Ceritakan situasi ketika Anda harus mempelajari teknologi baru dalam waktu singkat untuk menyelesaikan proyek.",
    },
  ];

  if (params.category === "Teknis") return technicalPool;
  if (params.category === "Perilaku") return behavioralPool;
  return [technicalPool[0], technicalPool[1], behavioralPool[0], behavioralPool[1]];
}

/**
 * FR-AST-03: Evaluasi jawaban latihan wawancara (stateless).
 */
export async function getInterviewFeedbackApi(params: {
  jobId: string;
  positionTitle: string;
  question: string;
  answer: string;
}): Promise<InterviewFeedbackResult> {
  if (!IS_MOCK_MODE) {
    try {
      const res = await apiClient.post<{
        feedback: string;
        strengths: string[];
        improvements: string[];
        disclaimer: string;
      }>("/assistant/interview/feedback", {
        job_id: params.jobId,
        position_title: params.positionTitle,
        question: params.question,
        answer: params.answer,
      });
      return {
        score: 82,
        feedback: res.feedback,
        strengths: res.strengths,
        improvements: res.improvements,
        strongerExample:
          "Mulai dengan konteks singkat (Situation), jelaskan keputusan teknis spesifik (Action), lalu tutup dengan dampak terukur yang bisa diverifikasi (Result).",
        disclaimer: res.disclaimer,
      };
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        useMockStore.getState().setAssistantQuotaRemaining(0);
        throw err;
      }
    }
  }

  assertAndConsumeQuota();
  await new Promise((r) => setTimeout(r, 750));

  const trimmed = params.answer.trim();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  const hasMetric = /\d+/.test(trimmed);

  if (trimmed.length < 25 || wordCount < 5) {
    return {
      score: 25,
      feedback:
        "Jawaban terlalu singkat dan belum menjawab konteks teknis maupun perilaku dari pertanyaan. Pewawancara membutuhkan alur penalaran serta contoh konkret dari pengalaman Anda.",
      strengths: [
        "Anda sudah memulai mencoba merespons pertanyaan latihan.",
      ],
      improvements: [
        "Jelaskan konteks masalah (Situation/Task) sebelum menyebutkan solusi singkat.",
        "Uraikan langkah teknis atau keputusan spesifik yang Anda ambil (Action) beserta dampaknya (Result).",
        "Targetkan minimal 3–4 kalimat terstruktur agar alur berpikir Anda terlihat jelas.",
      ],
      strongerExample:
        "\"Pada proyek magang e-commerce, kami menghadapi risiko transaksi ganda saat koneksi mobile tidak stabil. Saya menambahkan header Idempotency-Key yang disimpan di PostgreSQL dengan unique constraint selama 24 jam, sehingga permintaan ulang mengembalikan respons transaksi awal tanpa memotong saldo dua kali.\"",
      disclaimer: AI_DISCLAIMER_TEXT,
    };
  }

  const score = Math.min(92, Math.max(64, 66 + Math.min(18, Math.floor(wordCount / 3)) + (hasMetric ? 8 : 0)));

  return {
    score,
    feedback:
      wordCount >= 25
        ? "Jawaban Anda sudah terstruktur dan relevan dengan pertanyaan. Menambahkan trade-off teknis serta hasil terukur akan membuatnya lebih meyakinkan di mata pewawancara."
        : "Jawaban sudah menyentuh inti pertanyaan, namun masih terlalu singkat sehingga belum menunjukkan kedalaman proses berpikir Anda.",
    strengths: [
      "Fokus langsung menjawab inti pertanyaan tanpa bertele-tele.",
      hasMetric
        ? "Sudah menyertakan indikator/angka konkret untuk mendukung penjelasan."
        : "Menggunakan istilah teknis yang tepat dan relevan dengan peran target.",
    ],
    improvements: [
      "Uraikan alternatif solusi yang sempat dipertimbangkan beserta alasan memilih solusi akhir.",
      hasMetric
        ? "Jelaskan bagaimana dampak tersebut dipantau setelah rilis (monitoring/logging)."
        : "Tambahkan metrik nyata (misalnya penurunan latensi, waktu pemrosesan, atau cakupan tes).",
    ],
    strongerExample:
      "\"Pada proyek magang e-commerce, kami menghadapi risiko transaksi ganda saat koneksi mobile tidak stabil. Saya menambahkan header Idempotency-Key yang disimpan di PostgreSQL dengan unique constraint selama 24 jam, sehingga permintaan ulang mengembalikan respons transaksi awal tanpa memotong saldo dua kali.\"",
    disclaimer: AI_DISCLAIMER_TEXT,
  };
}

/**
 * FR-AST-04 & FR-AST-07: Chat Karier stateless dengan konteks profil pelamar.
 */
export async function careerChatApi(message: string): Promise<CareerChatReply> {
  if (!IS_MOCK_MODE) {
    try {
      const res = await apiClient.post<{
        answer: string;
        disclaimer: string;
        quota?: { remaining?: number };
      }>("/assistant/chat", { message });
      if (typeof res.quota?.remaining === "number") {
        useMockStore.getState().setAssistantQuotaRemaining(res.quota.remaining);
      }
      return { answer: res.answer, disclaimer: res.disclaimer };
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        useMockStore.getState().setAssistantQuotaRemaining(0);
        throw err;
      }
    }
  }

  assertAndConsumeQuota();
  await new Promise((r) => setTimeout(r, 700));

  const state = useMockStore.getState();
  const skillsSummary = state.cvData.skills.slice(0, 5).join(", ");
  const lower = message.toLowerCase();

  if (lower.includes("gaji") || lower.includes("salary")) {
    const intro = `Untuk profil ${state.cvData.headline} dengan keahlian utama (${skillsSummary}), siapkan rentang gaji berbasis riset pasar fresh graduate di Jakarta (misalnya Rp 10–15 juta untuk perusahaan teknologi besar) dengan strategi berikut:`;
    const points: CareerChatBulletPoint[] = [
      {
        lead: "Sampaikan rentang realistis",
        body: "Gunakan rentang berbasis tanggung jawab posisi dan kompleksitas teknis, bukan angka tunggal yang kaku.",
      },
      {
        lead: "Kaitkan dengan bukti kesiapan",
        body: "Tunjukkan proyek nyata REST API Node.js/PostgreSQL dan kredensial cloud terverifikasi sebagai landasan nilai Anda.",
      },
      {
        lead: "Tanyakan kompensasi total",
        body: "Evaluasi juga tunjangan kesehatan, bonus tahunan, dukungan sertifikasi, dan jalur pembelajaran teknis.",
      },
    ];
    return {
      intro,
      points,
      answer: `${intro}\n\n${points.map((p) => `• ${p.lead}: ${p.body}`).join("\n")}`,
      followUps: [
        "Contoh kalimat menjawab saat HR menanyakan gaji di awal",
        "Cara menanggapi tawaran di bawah ekspektasi dengan sopan",
        "Komponen benefit apa yang perlu ditanyakan saat offering?",
      ],
      disclaimer: AI_DISCLAIMER_TEXT,
    };
  }

  if (lower.includes("cv") || lower.includes("proyek") || lower.includes("backend")) {
    const intro = `Berdasarkan profil Anda (${skillsSummary}), cara paling efektif menonjolkan proyek backend di CV adalah memakai pola Aksi → Teknologi → Dampak Terverifikasi:`;
    const points: CareerChatBulletPoint[] = [
      {
        lead: "Sertakan tautan repositori publik yang rapi",
        body: "Pastikan README menjelaskan arsitektur singkat, skema endpoint, dan cara menjalankan layanan secara lokal.",
      },
      {
        lead: "Tonjolkan tantangan teknis nyata",
        body: "Soroti desain skema PostgreSQL, autentikasi JWT, penanganan error terstruktur, dan keamanan endpoint.",
      },
      {
        lead: "Jaga keterverifikasian klaim angka",
        body: "Hindari persentase tanpa konteks; lengkapi dengan baseline pengukuran atau konfirmasi mentor di Claim Guard.",
      },
    ];
    return {
      intro,
      points,
      answer: `${intro}\n\n${points.map((p) => `• ${p.lead}: ${p.body}`).join("\n")}`,
      followUps: [
        "Buatkan contoh 2 bullet point CV untuk proyek REST API",
        "Apa saja yang wajib ada di README proyek backend?",
        "Bagaimana cara menyusun ringkasan profil untuk fresh graduate?",
      ],
      disclaimer: AI_DISCLAIMER_TEXT,
    };
  }

  if (lower.includes("belajar") || lower.includes("skill") || lower.includes("prioritas")) {
    const intro = `Melihat kesenjangan pada lowongan target Anda, berikut urutan belajar 3 minggu yang paling berdampak untuk kesiapan Backend Engineer:`;
    const points: CareerChatBulletPoint[] = [
      {
        lead: "Minggu 1 — Docker & Docker Compose",
        body: "Kemas proyek Node.js dan PostgreSQL Anda dalam multi-stage Dockerfile agar dapat dijalankan dengan satu perintah.",
      },
      {
        lead: "Minggu 2 — Dasar System Design",
        body: "Pelajari caching Redis, indexing komposit PostgreSQL, rate limiting, dan pola antrean asinkron.",
      },
      {
        lead: "Minggu 3 — Pengujian & Dokumentasi",
        body: "Tambahkan unit/integration test untuk alur inti serta dokumentasi OpenAPI agar siap dibedah saat wawancara teknis.",
      },
    ];
    return {
      intro,
      points,
      answer: `${intro}\n\n${points.map((p) => `• ${p.lead}: ${p.body}`).join("\n")}`,
      followUps: [
        "Proyek mini apa yang cocok untuk latihan Docker & Redis?",
        "Materi PostgreSQL apa yang paling sering ditanya HR teknis?",
      ],
      disclaimer: AI_DISCLAIMER_TEXT,
    };
  }

  if (lower.includes("wawancara") || lower.includes("interview")) {
    const intro = `Untuk mempersiapkan wawancara teknis fresh graduate sesuai profil ${state.cvData.headline}, fokuskan latihan Anda pada tiga area utama:`;
    const points: CareerChatBulletPoint[] = [
      {
        lead: "Bedah mendalam proyek sendiri",
        body: "Siapkan penjelasan trade-off keputusan arsitektur, struktur tabel database, dan bug tersulit yang pernah Anda selesaikan.",
      },
      {
        lead: "Gunakan kerangka STAR secara ringkas",
        body: "Sampaikan Situation, Task, Action, dan Result yang terukur agar jawaban perilaku tidak bertele-tele.",
      },
      {
        lead: "Latih komunikasi saat berpikir",
        body: "Biasakan menjelaskan asumsi dan edge case sebelum menulis kode pada sesi live coding.",
      },
    ];
    return {
      intro,
      points,
      answer: `${intro}\n\n${points.map((p) => `• ${p.lead}: ${p.body}`).join("\n")}`,
      followUps: [
        "Pertanyaan apa yang bagus ditanyakan balik ke pewawancara?",
        "Cara menjawab jika tidak tahu jawaban teknis tertentu",
      ],
      disclaimer: AI_DISCLAIMER_TEXT,
    };
  }

  const intro = `Berdasarkan profil aktif Anda (${state.cvData.headline} dengan ${state.cvData.skills.length} keahlian tercatat termasuk ${skillsSummary}), fokuskan langkah berikutnya pada dua prioritas utama:`;
  const points: CareerChatBulletPoint[] = [
    {
      lead: "Tutup kesenjangan skill wajib",
      body: "Periksa tab Skill Gap untuk memprioritaskan Docker dan System Design agar kesiapan terhadap lowongan target makin kuat.",
    },
    {
      lead: "Latih narasi proyek & bukti terverifikasi",
      body: "Gunakan tab Latihan Wawancara untuk membiasakan diri menjelaskan konteks teknis, keputusan arsitektur, dan hasil nyata.",
    },
  ];
  return {
    intro,
    points,
    answer: `${intro}\n\n${points.map((p) => `• ${p.lead}: ${p.body}`).join("\n")}`,
    followUps: [
      "Bagaimana cara menonjolkan proyek backend di CV?",
      "Urutan belajar skill prioritas untuk target lowongan saya",
    ],
    disclaimer: AI_DISCLAIMER_TEXT,
  };
}
