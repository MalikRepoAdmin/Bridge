import { create } from "zustand";
import type { AsyncTaskState } from "@bridge/ui";

export type ClaimStatus = "VERIFIED_CREDENTIAL" | "PROOF_LINK" | "UNVERIFIED_CLAIM";
export type AgentActionState =
  | "PENDING_APPROVAL"
  | "EDIT_AND_APPROVED"
  | "APPROVED"
  | "REJECTED"
  | "FAILED";
export type RiskLevel = "low" | "medium" | "high";
export type ApplicationStage = "submitted" | "screening" | "interview" | "accepted" | "rejected";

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

export interface MockJob {
  id: string;
  title: string;
  company: string;
  companyVerified: boolean;
  location: string;
  workMode: string;
  salaryRange: string;
  fitScore: number;
  coveragePercent: number;
  riskScore: number;
  riskLevel: RiskLevel;
  riskSignals: string[];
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

interface MockStoreState {
  candidate: MockCandidateProfile;
  jobs: MockJob[];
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

  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  updateAgentActionState: (id: string, state: AgentActionState) => void;
  toggleSearchable: (value: boolean) => void;
  setTaskState: (task: MockAsyncTask) => void;
}

export const useMockStore = create<MockStoreState>((set) => ({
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

  jobs: [
    {
      id: "job_ggl_101",
      title: "Software Engineer (Backend)",
      company: "Google",
      companyVerified: true,
      location: "Jakarta",
      workMode: "Hybrid",
      salaryRange: "Rp 14.000.000 – Rp 20.000.000",
      fitScore: 86,
      coveragePercent: 85,
      riskScore: 12,
      riskLevel: "low",
      riskSignals: [
        "Perusahaan terverifikasi resmi",
        "Posting aktif 5 hari dengan respons HR cepat",
      ],
    },
    {
      id: "job_kd_204",
      title: "Fullstack Developer",
      company: "CV Karya Digital",
      companyVerified: false,
      location: "Remote",
      workMode: "Remote",
      salaryRange: "Rp 6.000.000 – Rp 12.000.000",
      fitScore: 81,
      coveragePercent: 78,
      riskScore: 76,
      riskLevel: "high",
      riskSignals: [
        "68 hari • Repost 3x",
        "Pelamar tanpa perubahan status > 30 hari",
        "Deskripsi umum & gaji lebar",
      ],
    },
    {
      id: "job_aws_305",
      title: "Cloud Backend Intern",
      company: "Amazon Web Services",
      companyVerified: true,
      location: "Jakarta",
      workMode: "Hybrid",
      salaryRange: "Rp 9.000.000 – Rp 12.000.000",
      fitScore: 79,
      coveragePercent: 82,
      riskScore: 18,
      riskLevel: "low",
      riskSignals: [
        "Perusahaan terverifikasi resmi",
        "Kriteria teknis & durasi magang terstruktur",
      ],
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
      fallbackNote: "Fallback aman aktif: data profil sebelumnya dipertahankan tanpa kehilangan state.",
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
