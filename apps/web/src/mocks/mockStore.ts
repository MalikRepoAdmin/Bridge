import { create } from "zustand";
import type { AsyncTaskState } from "@bridge/ui";
import type { components } from "@/lib/api/openapi";

export type ClaimStatus = components["schemas"]["ClaimStatus"];
export type AgentActionState =
  | "PENDING_APPROVAL"
  | "EDIT_AND_APPROVED"
  | "APPROVED"
  | "REJECTED"
  | "FAILED";
export type RiskLevel = components["schemas"]["RiskLevel"];
export type JobType = components["schemas"]["JobType"];
export type ApplicationStage = components["schemas"]["ApplicationStatus"];

export type JobRiskSignalItem = components["schemas"]["RiskSignal"] & {
  /** Judul ringkas faktor risiko untuk ditampilkan di panel audit. */
  label: string;
  /** Menandai sinyal aman/positif pada lowongan berisiko rendah. */
  positive?: boolean;
};

export interface DiscoveryJob {
  id: string;
  company_id: string;
  title: string;
  company: string;
  companyBrand: "google" | "aws" | "nusantara" | "generic";
  verifiedCompany: boolean;
  location: string;
  is_remote: boolean;
  job_type: JobType;
  salary_min: number | null;
  salary_max: number | null;
  salaryLabel: string;
  postedLabel: string;
  daysPosted: number;
  isStaleWarning?: boolean;
  created_at: string;
  /** Fit Score terpisah sepenuhnya dari Risk Score (FR-GJR-01). */
  fitScore: number;
  coverage: number;
  /** Null jika data belum cukup (FR-GJR-03). */
  riskScore: number | null;
  riskLevel: RiskLevel;
  riskSignals: JobRiskSignalItem[];
  riskDisclaimer: string;
  skillsMatched: string[];
  skillsMissing: string[];
  recommendation: string;
  /**
   * State sisi klien (belum ada endpoint bookmark/dismiss di backend.openapi.yaml).
   * Dikelola lokal di Zustand agar tidak memicu 404 saat VITE_USE_MOCK=false.
   */
  saved: boolean;
  dismissed: boolean;
}

export interface MockCandidateProfile {
  id: string;
  name: string;
  email: string;
  education: string;
  cvFileName: string;
  mentorName: string;
  mentorEmail: string;
  isSearchable: boolean;
}

export interface MockCvClaim {
  id: string;
  text: string;
  status: ClaimStatus;
  source: string;
  evidenceUrl?: string;
}

export interface MockCandidateRanking {
  id: string;
  name: string;
  roleTitle: string;
  fitScore: number;
  coveragePercent: number;
  missingInfoCount: number;
  stage: ApplicationStage;
}

export interface MockAgentAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  toolName: string;
  entityId: string;
  summary: string;
  state: AgentActionState;
  fallbackNote?: string;
}

export interface MockNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  createdAt: string;
  readAt: string | null;
}

export interface MockAsyncTask {
  task_id: string;
  status: AsyncTaskState;
  result?: unknown;
  error?: string | null;
}

const DEFAULT_RISK_DISCLAIMER =
  "Skor risiko adalah indikator awal berbasis data publik dan aktivitas lowongan, bukan tuduhan hukum. Lowongan tetap dapat dilihat.";

interface MockStoreState {
  candidate: MockCandidateProfile;
  jobs: DiscoveryJob[];
  /**
   * Peta status simpan/lewati sisi klien per jobId (fallback aman saat mode non-mock
   * karena backend.openapi.yaml belum menyediakan endpoint bookmark/dismiss).
   */
  savedJobIds: Record<string, boolean>;
  dismissedJobIds: Record<string, boolean>;
  cvClaims: MockCvClaim[];
  hrRankings: MockCandidateRanking[];
  hrPipelineSummary: {
    total: number;
    screening: number;
    interview: number;
    submitted: number;
  };
  agentAuditLogs: MockAgentAuditEntry[];
  notifications: MockNotification[];
  tasks: Record<string, MockAsyncTask>;

  toggleSaveJob: (jobId: string) => boolean;
  setJobDismissed: (jobId: string, dismissed: boolean) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  updateAgentActionState: (id: string, state: AgentActionState) => void;
  toggleSearchable: (value: boolean) => void;
  setTaskState: (task: MockAsyncTask) => void;
}

export const useMockStore = create<MockStoreState>((set, get) => ({
  candidate: {
    id: "usr_deco_01",
    name: "Deco Akbar",
    email: "deco.akbar@gmail.com",
    education: "S1 Teknik Informatika — Universitas Indonesia",
    cvFileName: "CV_Deco_Akbar_2026.pdf",
    mentorName: "Mas Bangkit",
    mentorEmail: "bangkit@tokokita.id",
    isSearchable: true,
  },

  savedJobIds: {},
  dismissedJobIds: {},

  jobs: [
    {
      id: "job_ggl_101",
      company_id: "cmp_ggl_01",
      title: "Software Engineer (Backend)",
      company: "Google",
      companyBrand: "google",
      verifiedCompany: true,
      location: "Jakarta / Hybrid",
      is_remote: false,
      job_type: "full_time",
      salary_min: 14_000_000,
      salary_max: 20_000_000,
      salaryLabel: "Rp 14–20 jt / bln",
      postedLabel: "Diposting 2 hari lalu",
      daysPosted: 2,
      created_at: "2026-12-26T08:00:00Z",
      fitScore: 88,
      coverage: 90,
      riskScore: 12,
      riskLevel: "low",
      riskSignals: [
        {
          key: "company_verified",
          label: "Verifikasi Perusahaan",
          points: 0,
          reason: "Entitas & domain rekruter Google terverifikasi resmi",
          positive: true,
        },
        {
          key: "posting_freshness",
          label: "Usia & Aktivitas Posting",
          points: 4,
          reason: "Aktif 2 hari · tidak ada pola repost berulang",
          positive: true,
        },
        {
          key: "applicant_response",
          label: "Respons Pelamar",
          points: 8,
          reason: "Status pelamar diperbarui rutin dalam 7 hari terakhir",
          positive: true,
        },
      ],
      riskDisclaimer: DEFAULT_RISK_DISCLAIMER,
      skillsMatched: ["Node.js", "PostgreSQL", "REST API", "Docker"],
      skillsMissing: ["Kubernetes"],
      recommendation:
        "Risiko rendah dengan kecocokan skill sangat kuat. Prioritaskan lowongan ini untuk melamar.",
      saved: false,
      dismissed: false,
    },
    {
      id: "job_kd_204",
      company_id: "cmp_kd_02",
      title: "Fullstack Developer",
      company: "CV Karya Digital",
      companyBrand: "generic",
      verifiedCompany: false,
      location: "Remote (Indonesia)",
      is_remote: true,
      job_type: "full_time",
      salary_min: 6_000_000,
      salary_max: 12_000_000,
      salaryLabel: "Rp 6–12 jt / bln",
      postedLabel: "68 hari lalu · Repost 3x",
      daysPosted: 68,
      isStaleWarning: true,
      created_at: "2026-10-21T09:00:00Z",
      fitScore: 81,
      coverage: 78,
      riskScore: 76,
      riskLevel: "high",
      riskSignals: [
        {
          key: "posting_age_repost",
          label: "Usia & Repost Posting",
          points: 35,
          reason: "Aktif 68 hari · di-repost 3x tanpa pembaruan",
        },
        {
          key: "stale_applicants",
          label: "Respons Pelamar",
          points: 26,
          reason: "Tidak ada perubahan status pelamar > 30 hari",
        },
        {
          key: "generic_jd_salary",
          label: "Deskripsi Pekerjaan & Gaji",
          points: 15,
          reason: "Spesifikasi sangat umum tanpa rincian tim & gaji lebar",
        },
      ],
      riskDisclaimer: DEFAULT_RISK_DISCLAIMER,
      skillsMatched: ["React", "Node.js", "REST API"],
      skillsMissing: ["MongoDB", "GraphQL"],
      recommendation:
        "Rekomendasi: bandingkan dengan lowongan berisiko rendah seperti Google atau AWS sebelum melamar.",
      saved: false,
      dismissed: false,
    },
    {
      id: "job_aws_305",
      company_id: "cmp_aws_03",
      title: "Cloud Backend Intern",
      company: "Amazon Web Services (AWS)",
      companyBrand: "aws",
      verifiedCompany: true,
      location: "Jakarta / Hybrid",
      is_remote: false,
      job_type: "internship",
      salary_min: 8_000_000,
      salary_max: 11_000_000,
      salaryLabel: "Rp 8–11 jt / bln",
      postedLabel: "Diposting 5 hari lalu",
      daysPosted: 5,
      created_at: "2026-12-23T08:00:00Z",
      fitScore: 79,
      coverage: 82,
      riskScore: 18,
      riskLevel: "low",
      riskSignals: [
        {
          key: "company_verified",
          label: "Verifikasi Perusahaan",
          points: 0,
          reason: "Entitas & program magang AWS terverifikasi resmi",
          positive: true,
        },
        {
          key: "posting_freshness",
          label: "Usia & Aktivitas Posting",
          points: 8,
          reason: "Aktif 5 hari · durasi & lingkup proyek magang jelas",
          positive: true,
        },
        {
          key: "description_clarity",
          label: "Kejelasan Deskripsi & Gaji",
          points: 10,
          reason: "Rentang kompensasi & kriteria teknis terstruktur",
          positive: true,
        },
      ],
      riskDisclaimer: DEFAULT_RISK_DISCLAIMER,
      skillsMatched: ["Go", "SQL", "Git"],
      skillsMissing: ["AWS Lambda"],
      recommendation:
        "Lowongan magang berisiko rendah dari perusahaan terverifikasi. Siapkan bukti proyek Go/SQL Anda.",
      saved: false,
      dismissed: false,
    },
    {
      id: "job_nlm_408",
      company_id: "cmp_nlm_04",
      title: "Business Development Associate",
      company: "PT Nusantara Logistik Mandiri",
      companyBrand: "nusantara",
      verifiedCompany: true,
      location: "Bandung / Hybrid",
      is_remote: false,
      job_type: "full_time",
      salary_min: 7_000_000,
      salary_max: 10_000_000,
      salaryLabel: "Rp 7–10 jt / bln",
      postedLabel: "Diposting 19 hari lalu · Repost 1x",
      daysPosted: 19,
      created_at: "2026-12-09T08:00:00Z",
      fitScore: 64,
      coverage: 68,
      riskScore: 42,
      riskLevel: "medium",
      riskSignals: [
        {
          key: "posting_age_repost",
          label: "Usia & Repost Posting",
          points: 18,
          reason: "Aktif 19 hari dengan 1x repost; masih dalam batas wajar namun perlu dipantau.",
        },
        {
          key: "stale_applicants",
          label: "Respons Pelamar",
          points: 14,
          reason: "Rata-rata pembaruan status pelamar membutuhkan 12–16 hari.",
        },
        {
          key: "generic_jd_salary",
          label: "Kejelasan Deskripsi & Gaji",
          points: 10,
          reason: "Target komisi disebutkan umum tanpa rincian skema bonus.",
        },
      ],
      riskDisclaimer: DEFAULT_RISK_DISCLAIMER,
      skillsMatched: ["Analisis Data", "Komunikasi"],
      skillsMissing: ["B2B Sales", "CRM", "Negosiasi"],
      recommendation:
        "Peran lintas bidang dengan risiko sedang; tonjolkan pengalaman analisis data jika ingin melamar.",
      saved: false,
      dismissed: false,
    },
  ],

  cvClaims: [
    {
      id: "clm_deco_01",
      text: "Google Cloud Associate — Bangkit Academy 2026",
      status: "VERIFIED_CREDENTIAL",
      source: "Sertifikat Terverifikasi",
    },
    {
      id: "clm_deco_02",
      text: "github.com/deco-akbar/bridge-api",
      status: "PROOF_LINK",
      source: "Tautan Repositori Publik",
      evidenceUrl: "https://github.com/deco-akbar/bridge-api",
    },
    {
      id: "clm_deco_03",
      text: "Meningkatkan konversi checkout sebesar 40%",
      status: "UNVERIFIED_CLAIM",
      source: "Pengalaman Magang — perlu konfirmasi Mas Bangkit",
    },
  ],

  hrRankings: [
    {
      id: "usr_deco_01",
      name: "Deco Akbar",
      roleTitle: "Software Engineer (Backend)",
      fitScore: 86,
      coveragePercent: 85,
      missingInfoCount: 1,
      stage: "screening",
    },
    {
      id: "usr_nadia_02",
      name: "Nadia Kusuma",
      roleTitle: "Software Engineer (Backend)",
      fitScore: 84,
      coveragePercent: 92,
      missingInfoCount: 0,
      stage: "interview",
    },
    {
      id: "usr_fajar_03",
      name: "Fajar Ramadhan",
      roleTitle: "Software Engineer (Backend)",
      fitScore: 74,
      coveragePercent: 80,
      missingInfoCount: 1,
      stage: "screening",
    },
    {
      id: "usr_bagas_04",
      name: "Bagas Pratama",
      roleTitle: "Software Engineer (Backend)",
      fitScore: 61,
      coveragePercent: 72,
      missingInfoCount: 2,
      stage: "submitted",
    },
  ],

  hrPipelineSummary: {
    total: 24,
    screening: 8,
    interview: 5,
    submitted: 11,
  },

  agentAuditLogs: [
    {
      id: "act_001",
      timestamp: "2026-12-28T00:42:00Z",
      actor: "usr_deco_01",
      toolName: "prepare_application_diff",
      entityId: "app_deco_101",
      summary: "Menyiapkan draf autofill lamaran Google Backend — menunggu persetujuan",
      state: "PENDING_APPROVAL",
    },
    {
      id: "act_002",
      timestamp: "2026-12-28T00:38:00Z",
      actor: "usr_deco_01",
      toolName: "draft_evidence_request",
      entityId: "clm_deco_03",
      summary: "Draf permintaan bukti klaim checkout 40% ke bangkit@tokokita.id",
      state: "PENDING_APPROVAL",
    },
    {
      id: "act_003",
      timestamp: "2026-12-28T00:25:00Z",
      actor: "usr_deco_01",
      toolName: "submit_application",
      entityId: "app_deco_101",
      summary: "Surat lamaran disunting oleh kandidat lalu disetujui untuk dikirim",
      state: "EDIT_AND_APPROVED",
    },
    {
      id: "act_004",
      timestamp: "2026-12-28T00:15:00Z",
      actor: "usr_deco_01",
      toolName: "verify_cv_claims",
      entityId: "clm_deco_01",
      summary: "Verifikasi kredensial Bangkit Academy 2026 disetujui",
      state: "APPROVED",
    },
    {
      id: "act_005",
      timestamp: "2026-12-27T23:55:00Z",
      actor: "usr_deco_01",
      toolName: "prepare_application_diff",
      entityId: "job_kd_204",
      summary: "Pengajuan ke CV Karya Digital ditolak karena skor risiko 76/100",
      state: "REJECTED",
    },
    {
      id: "act_006",
      timestamp: "2026-12-27T23:40:00Z",
      actor: "system_agent",
      toolName: "extract_cv_structured",
      entityId: "cv_deco_01",
      summary: "Timeout layanan ekstraksi OCR — dialihkan ke fallback terstruktur",
      state: "FAILED",
      fallbackNote:
        "Fallback aman aktif: data profil sebelumnya dipertahankan tanpa kehilangan state.",
    },
  ],

  notifications: [
    {
      id: "notif_01",
      type: "application.status_changed",
      title: "Status lamaran diperbarui",
      body: "Lamaran Software Engineer (Backend) di Google masuk tahap Screening.",
      createdAt: "12 menit lalu",
      readAt: null,
    },
    {
      id: "notif_02",
      type: "claim.evidence_needed",
      title: "1 klaim CV perlu bukti pendukung",
      body: "Klaim peningkatan konversi checkout 40% belum terverifikasi. Siapkan draf ke Mas Bangkit.",
      createdAt: "1 jam lalu",
      readAt: null,
    },
    {
      id: "notif_03",
      type: "risk.high_alert",
      title: "Peringatan risiko lowongan tinggi",
      body: "CV Karya Digital — Fullstack Developer memiliki skor risiko 76/100 (Repost 3x).",
      createdAt: "3 jam lalu",
      readAt: "2026-12-27T22:00:00Z",
    },
  ],

  tasks: {
    task_cv_parse_01: {
      task_id: "task_cv_parse_01",
      status: "success",
      result: { parsed_claims: 3 },
      error: null,
    },
  },

  toggleSaveJob: (jobId) => {
    const current = get().savedJobIds[jobId] ?? get().jobs.find((j) => j.id === jobId)?.saved ?? false;
    const next = !current;
    set((state) => ({
      savedJobIds: { ...state.savedJobIds, [jobId]: next },
      jobs: state.jobs.map((j) => (j.id === jobId ? { ...j, saved: next } : j)),
    }));
    return next;
  },

  setJobDismissed: (jobId, dismissed) =>
    set((state) => ({
      dismissedJobIds: { ...state.dismissedJobIds, [jobId]: dismissed },
      jobs: state.jobs.map((j) => (j.id === jobId ? { ...j, dismissed } : j)),
    })),

  markNotificationRead: (id) =>
    set((state) => ({
      notifications: state.notifications.map((n) =>
        n.id === id && !n.readAt ? { ...n, readAt: new Date().toISOString() } : n,
      ),
    })),

  markAllNotificationsRead: () =>
    set((state) => ({
      notifications: state.notifications.map((n) =>
        n.readAt ? n : { ...n, readAt: new Date().toISOString() },
      ),
    })),

  updateAgentActionState: (id, nextState) =>
    set((state) => ({
      agentAuditLogs: state.agentAuditLogs.map((entry) =>
        entry.id === id ? { ...entry, state: nextState } : entry,
      ),
    })),

  toggleSearchable: (value) =>
    set((state) => ({
      candidate: { ...state.candidate, isSearchable: value },
    })),

  setTaskState: (task) =>
    set((state) => ({
      tasks: { ...state.tasks, [task.task_id]: task },
    })),
}));
