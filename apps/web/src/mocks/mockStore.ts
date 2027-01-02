import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AsyncTaskState } from "@bridge/ui";
import type { components } from "@/lib/api/openapi";

export type ClaimStatus = components["schemas"]["ClaimStatus"];
export type ClaimType = components["schemas"]["ClaimType"];
export type ParseStatus = components["schemas"]["ParseStatus"];
export type EvidenceStatus = components["schemas"]["EvidenceStatus"];
export type EvidenceDecision = "VERIFIED" | "CLARIFIED" | "DECLINED";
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
  companyBrand: "google" | "aws" | "nusantara" | "goto" | "generic";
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
  location: string;
  headline: string;
  preferredJobType: JobType;
  education: string;
  cvFileName: string;
  mentorName: string;
  mentorEmail: string;
  isSearchable: boolean;
  expectedSalary: number | null;
  consentRecordedAt: string;
}

export interface MockCvDocument {
  id: string;
  fileName: string;
  status: "verified" | "draft";
  updatedLabel: string;
  protectedByActiveApps: boolean;
}

export interface MockApplicationHistoryItem {
  id: string;
  status: ApplicationStage;
  actor?: string;
  note: string;
  changedAt: string;
  timeLabel: string;
}

export interface MockApplication {
  id: string;
  jobId: string;
  jobTitle: string;
  company: string;
  companyBrand: DiscoveryJob["companyBrand"];
  location: string;
  cvId: string;
  cvFileName: string;
  coverLetter: string;
  expectedSalary: number;
  fitScore: number | null;
  includedClaims: string[];
  heldClaims: string[];
  status: ApplicationStage;
  approvalMode: "APPROVED" | "EDIT_AND_APPROVED";
  appliedAt: string;
  appliedDateLabel: string;
  history: MockApplicationHistoryItem[];
}

export interface MockCvExperienceItem {
  id: string;
  role: string;
  organization: string;
  period: string;
  description: string;
  hasCheckoutClaim?: boolean;
}

export interface MockCvCertificationItem {
  id: string;
  name: string;
  issuer: string;
  yearOrId: string;
  isVerifiedMock?: boolean;
}

export interface MockCvData {
  id: string;
  fileName: string;
  parseStatus: ParseStatus;
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  linkedin: string;
  summary: string;
  internshipRole: string;
  internshipPeriod: string;
  internshipBullet1: string;
  internshipBullet2Claim: string;
  internshipBullet2Suffix: string;
  experiences: MockCvExperienceItem[];
  certifications: MockCvCertificationItem[];
  projectTitle: string;
  projectPeriod: string;
  projectDescription: string;
  projectProofLink: string;
  certificationTitle: string;
  certificationIssuer: string;
  educationTitle: string;
  educationInstitution: string;
  educationDegree: string;
  educationPeriod: string;
  gpa: number | null;
  skills: string[];
  cvSyncedAt: string | null;
  isManualBlankDraft?: boolean;
}

export interface MockCvClaim {
  id: string;
  cv_id: string;
  claim_type: ClaimType;
  text: string;
  quote: string;
  status: ClaimStatus;
  source: string;
  contextLabel: string;
  credentialId?: string;
  evidenceUrl?: string;
  ignored?: boolean;
  evidenceToken?: string;
  verificationNote?: string;
}

export interface MockEmptyField {
  id: string;
  label: string;
  description: string;
  placeholder: string;
  value: string | null;
  dismissed: boolean;
}

export interface MockEvidenceRequest {
  id: string;
  token: string;
  claimId: string;
  requesterName: string;
  referenceLabel: string;
  referenceName: string;
  referenceEmail: string;
  claimQuote: string;
  message: string;
  status: EvidenceStatus;
  decision?: EvidenceDecision;
  responseNote?: string;
  expiresAt: string;
  sentAt: string;
  respondedAt?: string;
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
  timeLabel?: string;
  actor: string;
  toolName: string;
  entityType?: string;
  entityId: string;
  summary: string;
  state: AgentActionState;
  fallbackNote?: string;
}

export interface MockTraceToolNode {
  id: string;
  name: string;
  durationMs: number;
  subtitle: string;
  status: "success" | "warning" | "pending" | "failed";
  payload: Record<string, unknown>;
}

export interface MockAdminTrace {
  id: string;
  traceCode: string;
  actor: string;
  jobId: string;
  entityType: string;
  entityId: string;
  activeToolName: string;
  totalDurationMs: number;
  status: AgentActionState;
  expiresInLabel: string;
  escalated?: boolean;
  escalationNote?: string;
  nodes: MockTraceToolNode[];
}

export interface MockCompanyVerificationCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
  isMono?: boolean;
}

export interface MockCompanyVerificationItem {
  id: string;
  name: string;
  industry: string;
  location: string;
  website: string;
  corporateEmail: string;
  description: string;
  status: "pending" | "verified" | "rejected";
  submittedDateShort: string;
  submittedAtLabel: string;
  decidedAtLabel?: string;
  decisionNote?: string;
  checks: MockCompanyVerificationCheck[];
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

export interface MockAssistantQuota {
  limit: number;
  remaining: number;
  resetAtLabel: string;
}

export interface MockAssistantCvTaskRef {
  taskId: string | null;
  cvId: string | null;
  cvFileName: string | null;
}

export type EmployerJobLifecycleStatus = "open" | "draft" | "closed";

export interface MockEmployerAnalyticsJob {
  jobId: string;
  title: string;
  location: string;
  jobTypeLabel: string;
  status: EmployerJobLifecycleStatus;
  createdDaysAgo: number;
  applicantsByStatus: {
    submitted: number;
    screening: number;
    interview: number;
    accepted: number;
    rejected: number;
  };
  /** null ≠ 0: null berarti belum ada pelamar yang dinilai */
  averageScore: number | null;
  unscoredApplicants: number;
  avgDays: {
    submittedToScreening: number;
    screeningToInterview: number;
    interviewToAccepted: number;
    totalProcessDays: number;
  };
}

export type MarketSkillCategory = "Backend" | "Frontend" | "Data & AI" | "Cloud & DevOps";

export interface MockMarketSkillRawItem {
  skillId: string;
  name: string;
  category: MarketSkillCategory;
  demandCount: number;
}

export type ModeratedJobReviewStatus = "needs_review" | "reviewed_ok" | "closed";

export interface MockModeratedJob {
  jobId: string;
  title: string;
  companyName: string;
  riskScore: number;
  reportTag: string | null;
  primarySignal: string;
  signals: string[];
  clarification: string | null;
  clarificationDate?: string;
  reviewStatus: ModeratedJobReviewStatus;
  closedReason?: string;
}

export interface MockModeratedAccount {
  id: string;
  name: string;
  email: string;
  role: "seeker" | "employer";
  status: "active" | "disabled";
  note: string;
  joinedDateLabel?: string;
  reportsCount?: number;
}

export type CatalogSkillCategory =
  | "Backend"
  | "Frontend"
  | "Data & AI"
  | "Cloud & DevOps"
  | "Produk & Desain"
  | "Soft Skill";

export interface MockCatalogSkill {
  id: string;
  name: string;
  category: CatalogSkillCategory;
  active: boolean;
  updatedLabel: string;
}

const DEFAULT_RISK_DISCLAIMER =
  "Skor risiko adalah indikator awal berbasis data publik dan aktivitas lowongan, bukan tuduhan hukum. Lowongan tetap dapat dilihat.";

const INITIAL_CV_DATA: MockCvData = {
  id: "cv_deco_01",
  fileName: "CV_Deco_Akbar_2026.pdf",
  parseStatus: "success",
  fullName: "Deco Akbar",
  headline: "Fresh Graduate Teknik Informatika • Backend Engineer",
  email: "deco.akbar@ui.ac.id",
  phone: "+62 812-3456-7890",
  location: "Jakarta Selatan",
  linkedin: "linkedin.com/in/decoakbar",
  summary:
    "Lulusan Teknik Informatika dengan fokus pengembangan backend Node.js, PostgreSQL, dan arsitektur cloud. Berpengalaman membangun layanan REST API serta integrasi pembayaran e-commerce.",
  internshipRole: "Backend Developer Intern — TokoKita E-Commerce",
  internshipPeriod: "Jun 2025 – Des 2025",
  internshipBullet1:
    "Merancang endpoint checkout dan integrasi pembayaran menggunakan Node.js dan PostgreSQL.",
  internshipBullet2Claim: "Meningkatkan konversi checkout sebesar 40%",
  internshipBullet2Suffix: " pada alur mobile.",
  experiences: [
    {
      id: "exp_init_1",
      role: "Backend Developer Intern",
      organization: "TokoKita E-Commerce",
      period: "Jun 2025 – Des 2025",
      description:
        "Merancang endpoint checkout dan integrasi pembayaran menggunakan Node.js dan PostgreSQL.",
      hasCheckoutClaim: true,
    },
  ],
  certifications: [
    {
      id: "cert_init_1",
      name: "Google Cloud Associate",
      issuer: "Bangkit Academy",
      yearOrId: "2026 · ID: GCP-2026-8841",
      isVerifiedMock: true,
    },
  ],
  projectTitle: "REST API Marketplace — Proyek Mandiri",
  projectPeriod: "Jan 2026",
  projectDescription: "Membangun autentikasi JWT & katalog produk — ",
  projectProofLink: "github.com/deco-akbar/bridge-api",
  certificationTitle: "Google Cloud Associate",
  certificationIssuer: "Bangkit Academy 2026 (ID Kredensial: GCP-2026-8841)",
  educationTitle: "S1 Teknik Informatika — Universitas Indonesia",
  educationInstitution: "Universitas Indonesia",
  educationDegree: "S1 Teknik Informatika",
  educationPeriod: "2022 – 2026",
  gpa: null,
  skills: [
    "Node.js",
    "PostgreSQL",
    "Express",
    "TypeScript",
    "REST API",
    "Google Cloud Platform",
    "Git",
    "React (dasar)",
  ],
  cvSyncedAt: null,
  isManualBlankDraft: false,
};

const INITIAL_CV_CLAIMS: MockCvClaim[] = [
  {
    id: "clm_deco_01",
    cv_id: "cv_deco_01",
    claim_type: "certification",
    text: "Google Cloud Associate — Bangkit 2026",
    quote: "Google Cloud Associate — Bangkit Academy 2026 (ID Kredensial: GCP-2026-8841)",
    status: "VERIFIED_CREDENTIAL",
    source: "Sertifikat Terverifikasi",
    contextLabel: "Sertifikasi • Bangkit Academy",
    credentialId: "GCP-2026-8841",
  },
  {
    id: "clm_deco_02",
    cv_id: "cv_deco_01",
    claim_type: "experience",
    text: "Backend REST API Marketplace",
    quote: "github.com/deco-akbar/bridge-api",
    status: "PROOF_LINK",
    source: "Tautan Repositori Publik",
    contextLabel: "Proyek Mandiri • GitHub",
    evidenceUrl: "https://github.com/deco-akbar/bridge-api",
  },
  {
    id: "clm_deco_03",
    cv_id: "cv_deco_01",
    claim_type: "experience",
    text: "Meningkatkan konversi checkout sebesar 40%",
    quote: "Meningkatkan konversi checkout sebesar 40% pada proyek magang e-commerce TokoKita.",
    status: "UNVERIFIED_CLAIM",
    source: "Pengalaman Magang — perlu konfirmasi Mas Bangkit",
    contextLabel: "Pengalaman Magang • TokoKita",
  },
];

const INITIAL_EMPTY_FIELDS: MockEmptyField[] = [
  {
    id: "field_gpa",
    label: "IPK (Indeks Prestasi Kumulatif)",
    description:
      "Tidak ditemukan di berkas CV. Bidang yang belum terisi tidak dianggap nol oleh sistem pencocokan hingga Anda melengkapinya.",
    placeholder: "3,75",
    value: null,
    dismissed: false,
  },
  {
    id: "field_docker",
    label: "Pengalaman / Level Docker",
    description:
      "Sering dibutuhkan pada posisi Backend Engineer, namun belum tercantum di CV Anda.",
    placeholder: "Contoh: Menengah — containerize API & docker-compose",
    value: null,
    dismissed: false,
  },
];

const MANUAL_EMPTY_FIELDS: MockEmptyField[] = [
  {
    id: "field_gpa",
    label: "IPK (Indeks Prestasi Kumulatif)",
    description:
      "Opsional, namun membantu memperkuat profil lulusan baru. Bidang yang belum terisi tidak dianggap nol.",
    placeholder: "3,75",
    value: null,
    dismissed: false,
  },
  {
    id: "field_summary",
    label: "Ringkasan Profesional",
    description:
      "Ringkasan singkat membantu HR memahami fokus keahlian dan pengalaman Anda sejak awal.",
    placeholder: "Contoh: Lulusan D4 TRPL dengan fokus pengembangan web dan layanan API.",
    value: null,
    dismissed: false,
  },
  {
    id: "field_portfolio",
    label: "Tautan LinkedIn / Portofolio",
    description:
      "Tautan publik mempermudah rekruter meninjau proyek dan rekam jejak profesional Anda.",
    placeholder: "Contoh: linkedin.com/in/nama-anda",
    value: null,
    dismissed: false,
  },
];

const INITIAL_CV_DOCUMENTS: MockCvDocument[] = [
  {
    id: "cv_deco_01",
    fileName: "CV_Deco_Akbar_2026.pdf",
    status: "verified",
    updatedLabel: "26 Des 2026",
    protectedByActiveApps: true,
  },
  {
    id: "cv_draft_02",
    fileName: "CV_Draft_Builder.pdf",
    status: "draft",
    updatedLabel: "Diperbarui 24 Des 2026",
    protectedByActiveApps: false,
  },
];

const INITIAL_APPLICATIONS: MockApplication[] = [
  {
    id: "app_deco_101",
    jobId: "job_ggl_101",
    jobTitle: "Software Engineer (Backend)",
    company: "Google",
    companyBrand: "google",
    location: "Jakarta (Hybrid)",
    cvId: "cv_deco_01",
    cvFileName: "CV_Deco_Akbar_2026.pdf",
    coverLetter:
      "Yth. Tim Rekrutmen Google,\n\nSaya Deco Akbar, lulusan S1 Teknik Informatika UI dengan sertifikasi Google Cloud Associate (Bangkit Academy 2026) dan pengalaman membangun layanan REST API Node.js & PostgreSQL (github.com/deco-akbar/bridge-api).",
    expectedSalary: 16_000_000,
    fitScore: 86,
    includedClaims: [
      "Google Cloud Associate (Bangkit 2026)",
      "github.com/deco-akbar/bridge-api",
    ],
    heldClaims: ["Meningkatkan konversi checkout sebesar 40%"],
    status: "screening",
    approvalMode: "APPROVED",
    appliedAt: "2026-12-26T02:42:00Z",
    appliedDateLabel: "26 Des 2026",
    history: [
      {
        id: "hist_ggl_2",
        status: "screening",
        actor: "oleh HR Google",
        note: "Profil teknis kuat di Node.js & PostgreSQL. Klarifikasi metrik konversi 40% saat wawancara teknis.",
        changedAt: "2026-12-26T03:15:00Z",
        timeLabel: "26 Des, 10:15 WIB",
      },
      {
        id: "hist_ggl_1",
        status: "submitted",
        note: "Lamaran disetujui oleh Deco Akbar dan dikirim dengan 1 klaim ditahan untuk verifikasi.",
        changedAt: "2026-12-26T02:42:00Z",
        timeLabel: "26 Des, 09:42 WIB",
      },
    ],
  },
  {
    id: "app_deco_102",
    jobId: "job_aws_305",
    jobTitle: "Cloud Backend Intern",
    company: "Amazon Web Services (AWS)",
    companyBrand: "aws",
    location: "Jakarta (Hybrid)",
    cvId: "cv_deco_01",
    cvFileName: "CV_Deco_Akbar_2026.pdf",
    coverLetter:
      "Yth. Tim Rekrutmen AWS,\n\nSaya tertarik bergabung sebagai Cloud Backend Intern untuk berkontribusi pada pengembangan layanan backend berbasis Go, SQL, dan cloud infrastructure.",
    expectedSalary: 9_500_000,
    fitScore: 79,
    includedClaims: [
      "Google Cloud Associate (Bangkit 2026)",
      "github.com/deco-akbar/bridge-api",
    ],
    heldClaims: ["Meningkatkan konversi checkout sebesar 40%"],
    status: "interview",
    approvalMode: "EDIT_AND_APPROVED",
    appliedAt: "2026-12-22T04:10:00Z",
    appliedDateLabel: "22 Des 2026",
    history: [
      {
        id: "hist_aws_3",
        status: "interview",
        actor: "oleh HR AWS",
        note: "Undangan wawancara teknis sistem terdistribusi dijadwalkan pekan depan.",
        changedAt: "2026-12-25T07:30:00Z",
        timeLabel: "25 Des, 14:30 WIB",
      },
      {
        id: "hist_aws_2",
        status: "screening",
        actor: "oleh HR AWS",
        note: "Portofolio GitHub dan dasar SQL lolos tahap screening awal.",
        changedAt: "2026-12-23T06:00:00Z",
        timeLabel: "23 Des, 13:00 WIB",
      },
      {
        id: "hist_aws_1",
        status: "submitted",
        note: "Lamaran disunting dan disetujui oleh Deco Akbar melalui Diff Review HITL.",
        changedAt: "2026-12-22T04:10:00Z",
        timeLabel: "22 Des, 11:10 WIB",
      },
    ],
  },
  {
    id: "app_deco_103",
    jobId: "job_goto_501",
    jobTitle: "Junior Backend Engineer",
    company: "GoTo Financial",
    companyBrand: "goto",
    location: "Jakarta (Hybrid)",
    cvId: "cv_deco_01",
    cvFileName: "CV_Deco_Akbar_2026.pdf",
    coverLetter:
      "Yth. Tim Rekrutmen GoTo Financial,\n\nSaya melamar posisi Junior Backend Engineer dengan pengalaman membangun layanan REST API dan integrasi pembayaran.",
    expectedSalary: 14_000_000,
    fitScore: 82,
    includedClaims: [
      "Google Cloud Associate (Bangkit 2026)",
      "github.com/deco-akbar/bridge-api",
    ],
    heldClaims: ["Meningkatkan konversi checkout sebesar 40%"],
    status: "submitted",
    approvalMode: "APPROVED",
    appliedAt: "2026-12-20T08:20:00Z",
    appliedDateLabel: "20 Des 2026",
    history: [
      {
        id: "hist_goto_1",
        status: "submitted",
        note: "Lamaran disetujui oleh Deco Akbar dan berhasil diterima sistem rekrutmen GoTo Financial.",
        changedAt: "2026-12-20T08:20:00Z",
        timeLabel: "20 Des, 15:20 WIB",
      },
    ],
  },
  {
    id: "app_deco_104",
    jobId: "job_dm_602",
    jobTitle: "Backend Engineer",
    company: "PT Data Mandiri",
    companyBrand: "generic",
    location: "Remote",
    cvId: "cv_deco_01",
    cvFileName: "CV_Deco_Akbar_2026.pdf",
    coverLetter:
      "Yth. Tim Rekrutmen PT Data Mandiri,\n\nSaya mengajukan lamaran untuk posisi Backend Engineer (Remote).",
    expectedSalary: 12_000_000,
    fitScore: 64,
    includedClaims: ["github.com/deco-akbar/bridge-api"],
    heldClaims: ["Meningkatkan konversi checkout sebesar 40%"],
    status: "rejected",
    approvalMode: "APPROVED",
    appliedAt: "2026-12-14T03:00:00Z",
    appliedDateLabel: "14 Des 2026",
    history: [
      {
        id: "hist_dm_2",
        status: "rejected",
        actor: "oleh HR PT Data Mandiri",
        note: "Posisi membutuhkan pengalaman produksi Kubernetes minimal 2 tahun. Terima kasih telah melamar.",
        changedAt: "2026-12-17T09:05:00Z",
        timeLabel: "17 Des, 16:05 WIB",
      },
      {
        id: "hist_dm_1",
        status: "submitted",
        note: "Lamaran disetujui dan dikirim melalui Bridge.",
        changedAt: "2026-12-14T03:00:00Z",
        timeLabel: "14 Des, 10:00 WIB",
      },
    ],
  },
];

export type CompanyVerificationUiStatus = "verified" | "pending" | "unverified";

export interface MockCompanyProfile {
  id: string;
  name: string;
  domain: string;
  industry: string;
  location: string;
  description: string;
  logoDataUrl: string | null;
  verificationStatus: CompanyVerificationUiStatus;
  verifiedAtLabel: string;
  activeJobsCount: number;
  totalApplicantsCount: number;
  verificationSubmission?: {
    domain: string;
    nib: string;
    note?: string;
    submittedAt: string;
  } | null;
}

const INITIAL_COMPANY_PROFILE: MockCompanyProfile = {
  id: "cmp_ggl_01",
  name: "Google",
  domain: "google.com",
  industry: "Teknologi & Layanan Cloud",
  location: "Jakarta Selatan, Indonesia",
  description:
    "Google membangun layanan teknologi, infrastruktur cloud, dan produk kecerdasan buatan yang digunakan jutaan pengguna di Indonesia dan global. Tim Engineering Jakarta berfokus pada skalabilitas sistem backend, layanan data, dan keandalan platform cloud.",
  logoDataUrl: null,
  verificationStatus: "verified",
  verifiedAtLabel: "Disetujui 25 Des 2026 oleh Admin Bridge",
  activeJobsCount: 3,
  totalApplicantsCount: 24,
  verificationSubmission: null,
};

export interface MockJobBuilderSkill {
  id: string;
  name: string;
  required: boolean;
  level: number;
}

export interface MockJobBuilderCriterion {
  id: string;
  name: string;
  type: "skill" | "experience" | "technical" | "education" | "special" | "certification";
  required: boolean;
  weight: number;
}

export interface MockEmployerJobDraft {
  id: string;
  status: "draft" | "open";
  title: string;
  jobType: JobType;
  location: string;
  isRemote: boolean;
  salaryMin: string;
  salaryMax: string;
  responsibilities: string;
  qualifications: string;
  skills: MockJobBuilderSkill[];
  criteria: MockJobBuilderCriterion[];
  updatedAt: string;
}

export const DEFAULT_JOB_CRITERIA: MockJobBuilderCriterion[] = [
  {
    id: "crit_1",
    name: "Keterampilan Utama",
    type: "skill",
    required: true,
    weight: 30,
  },
  {
    id: "crit_2",
    name: "Relevansi Pengalaman Kerja",
    type: "experience",
    required: true,
    weight: 25,
  },
  {
    id: "crit_3",
    name: "Kemampuan Teknis / Perangkat",
    type: "technical",
    required: false,
    weight: 20,
  },
  {
    id: "crit_4",
    name: "Latar Belakang Pendidikan",
    type: "education",
    required: false,
    weight: 10,
  },
  {
    id: "crit_5",
    name: "Persyaratan Khusus Posisi",
    type: "special",
    required: false,
    weight: 10,
  },
  {
    id: "crit_6",
    name: "Sertifikasi Relevan",
    type: "certification",
    required: false,
    weight: 5,
  },
];

const INITIAL_EMPLOYER_JOB_DRAFT: MockEmployerJobDraft = {
  id: "job_draft_hr_01",
  status: "draft",
  title: "Software Engineer (Backend)",
  jobType: "full_time",
  location: "Jakarta (Hybrid)",
  isRemote: false,
  salaryMin: "16.000.000",
  salaryMax: "20.000.000",
  responsibilities:
    "• Merancang dan memelihara layanan REST API Node.js serta skema PostgreSQL.\n• Berkolaborasi dengan tim produk dan infrastruktur dalam tinjauan kode rutin.",
  qualifications:
    "• Lulusan S1 Teknik Informatika / Ilmu Komputer atau bidang relevan.\n• Memahami konsep autentikasi API, basis data relasional, dan dasar cloud.",
  skills: [
    { id: "sk_1", name: "Node.js", required: true, level: 4 },
    { id: "sk_2", name: "PostgreSQL", required: true, level: 3 },
    { id: "sk_3", name: "Docker", required: false, level: 2 },
  ],
  criteria: DEFAULT_JOB_CRITERIA,
  updatedAt: "2026-12-29T09:00:00Z",
};

export interface MockCriterionScore {
  id: string;
  name: string;
  weight: number;
  required: boolean;
  score: number | null;
  evaluation: string;
  quote?: string;
  isCheckoutClaimMetric?: boolean;
}

export interface MockHrCandidateHistoryItem {
  id: string;
  status: ApplicationStage;
  actor: string;
  note?: string;
  timeLabel: string;
}

export interface MockHrCandidateDetail {
  id: string;
  applicationId: string;
  name: string;
  education: string;
  cvFileName: string;
  appliedDateLabel: string;
  fitScore: number;
  coveragePercent: number;
  missingInfoCount: number;
  mandatoryStatus: "all_met" | "not_met";
  stage: ApplicationStage;
  defaultHrNote: string;
  evaluatedAtLabel: string;
  coverLetter: string;
  criteriaScores: MockCriterionScore[];
  interviewRecommendations: string[];
  history: MockHrCandidateHistoryItem[];
}

const INITIAL_HR_CANDIDATES: MockHrCandidateDetail[] = [
  {
    id: "usr_deco_01",
    applicationId: "app_deco_101",
    name: "Deco Akbar",
    education: "S1 Teknik Informatika UI",
    cvFileName: "CV_Deco_Akbar_2026.pdf",
    appliedDateLabel: "Melamar 26 Des 2026",
    fitScore: 86,
    coveragePercent: 85,
    missingInfoCount: 1,
    mandatoryStatus: "all_met",
    stage: "screening",
    defaultHrNote: "Klarifikasi metrik konversi 40% saat wawancara teknis.",
    evaluatedAtLabel: "Dievaluasi otomatis • 26 Des 2026, 09:43 WIB",
    coverLetter:
      "Yth. Tim Rekrutmen Google,\n\nSaya Deco Akbar, lulusan S1 Teknik Informatika UI dengan fokus pengembangan backend Node.js, PostgreSQL, dan arsitektur cloud (Google Cloud Associate — Bangkit Academy 2026). Portofolio API tersedia di github.com/deco-akbar/bridge-api.",
    criteriaScores: [
      {
        id: "crit_be",
        name: "Backend Node.js & PostgreSQL",
        weight: 40,
        required: true,
        score: 88,
        evaluation: "Berpengalaman membangun REST API dan autentikasi JWT dengan repositori aktif.",
        quote: "github.com/deco-akbar/bridge-api — REST API Node.js & PostgreSQL",
      },
      {
        id: "crit_cloud",
        name: "Kompetensi Cloud & Arsitektur",
        weight: 30,
        required: true,
        score: 86,
        evaluation: "Memiliki kredensial cloud terverifikasi yang selaras dengan kebutuhan tim.",
        quote: "Google Cloud Associate — Bangkit Academy 2026 (Terverifikasi)",
      },
      {
        id: "crit_prod",
        name: "Pengalaman Proyek Produksi",
        weight: 15,
        required: false,
        score: 80,
        evaluation: "Terlibat langsung membangun endpoint checkout dan integrasi pembayaran saat magang.",
        quote: "Backend Developer Intern — TokoKita E-Commerce (Jun–Des 2025)",
      },
      {
        id: "crit_impact",
        name: "Dampak Bisnis Terukur",
        weight: 15,
        required: false,
        score: null,
        evaluation:
          "Klaim peningkatan konversi checkout 40% ditahan Claim Guard sambil menunggu konfirmasi referensi (Mas Bangkit).",
        isCheckoutClaimMetric: true,
      },
    ],
    interviewRecommendations: [
      "Klarifikasi sumber data & dampak metrik konversi checkout 40% di TokoKita.",
      "Gali pengalaman Docker & kontainerisasi (belum tercantum di CV).",
    ],
    history: [
      {
        id: "hr_hist_1",
        status: "screening",
        actor: "HR Google",
        note: "Profil teknis kuat di Node.js & PostgreSQL.",
        timeLabel: "26 Des, 10:15",
      },
      {
        id: "hr_hist_0",
        status: "submitted",
        actor: "Terverifikasi",
        timeLabel: "26 Des, 09:42",
      },
    ],
  },
  {
    id: "usr_nadia_02",
    applicationId: "app_nadia_102",
    name: "Nadia Kusuma",
    education: "S1 Ilmu Komputer ITB",
    cvFileName: "CV_Nadia_Kusuma_2026.pdf",
    appliedDateLabel: "Melamar 24 Des 2026",
    fitScore: 84,
    coveragePercent: 100,
    missingInfoCount: 0,
    mandatoryStatus: "all_met",
    stage: "interview",
    defaultHrNote: "Jadwalkan sesi system design bersama Tech Lead Backend.",
    evaluatedAtLabel: "Dievaluasi otomatis • 24 Des 2026, 14:10 WIB",
    coverLetter:
      "Yth. Tim Rekrutmen Google,\n\nSaya Nadia Kusuma dengan pengalaman 1 tahun membangun microservice Node.js, PostgreSQL, dan Docker di startup fintech.",
    criteriaScores: [
      {
        id: "crit_be",
        name: "Backend Node.js & PostgreSQL",
        weight: 40,
        required: true,
        score: 86,
        evaluation: "Mengelola API transaksi harian dengan query optimization PostgreSQL.",
        quote: "Backend Engineer — FinPay Nusantara (2025–2026)",
      },
      {
        id: "crit_cloud",
        name: "Kompetensi Cloud & Arsitektur",
        weight: 30,
        required: true,
        score: 82,
        evaluation: "Berpengalaman deploy layanan kontainer menggunakan Docker & Cloud Run.",
        quote: "Deploy 4 layanan microservice di GCP Cloud Run",
      },
      {
        id: "crit_prod",
        name: "Pengalaman Proyek Produksi",
        weight: 15,
        required: false,
        score: 85,
        evaluation: "Menangani monitoring produksi dan otomatisasi CI/CD.",
        quote: "GitHub Actions CI/CD & Prometheus alerting",
      },
      {
        id: "crit_impact",
        name: "Dampak Bisnis Terukur",
        weight: 15,
        required: false,
        score: 82,
        evaluation: "Penurunan latensi p95 API sebesar 28% terkonfirmasi dari tautan studi kasus.",
        quote: "Studi kasus publik: optimasi index PostgreSQL (p95 -28%)",
      },
    ],
    interviewRecommendations: [],
    history: [
      {
        id: "nadia_h2",
        status: "interview",
        actor: "HR Google",
        note: "Lolos screening; undangan wawancara teknis dikirim.",
        timeLabel: "25 Des, 11:20",
      },
      {
        id: "nadia_h1",
        status: "submitted",
        actor: "Terverifikasi",
        timeLabel: "24 Des, 14:08",
      },
    ],
  },
  {
    id: "usr_fajar_03",
    applicationId: "app_fajar_103",
    name: "Fajar Ramadhan",
    education: "S1 Sistem Informasi UGM",
    cvFileName: "CV_Fajar_Ramadhan.pdf",
    appliedDateLabel: "Melamar 23 Des 2026",
    fitScore: 74,
    coveragePercent: 80,
    missingInfoCount: 0,
    mandatoryStatus: "all_met",
    stage: "submitted",
    defaultHrNote: "Tinjau kedalaman desain skema basis data pada tahap screening.",
    evaluatedAtLabel: "Dievaluasi otomatis • 23 Des 2026, 16:05 WIB",
    coverLetter:
      "Yth. Tim Rekrutmen Google,\n\nSaya Fajar Ramadhan, fresh graduate Sistem Informasi UGM yang berpengalaman membangun REST API Express dan PostgreSQL.",
    criteriaScores: [
      {
        id: "crit_be",
        name: "Backend Node.js & PostgreSQL",
        weight: 40,
        required: true,
        score: 78,
        evaluation: "Membangun beberapa proyek akademik dan magang dengan Express & PostgreSQL.",
        quote: "Backend Intern — EduTech Yogya (2025)",
      },
      {
        id: "crit_cloud",
        name: "Kompetensi Cloud & Arsitektur",
        weight: 30,
        required: true,
        score: 70,
        evaluation: "Pemahaman dasar deployment VPS dan Docker dasar.",
        quote: "Deployment aplikasi tugas akhir pada Linux VM",
      },
      {
        id: "crit_prod",
        name: "Pengalaman Proyek Produksi",
        weight: 15,
        required: false,
        score: 74,
        evaluation: "Terlibat pemeliharaan modul pelaporan pengguna.",
        quote: "Modul pelaporan harian API — 1.200 pengguna aktif",
      },
      {
        id: "crit_impact",
        name: "Dampak Bisnis Terukur",
        weight: 15,
        required: false,
        score: 72,
        evaluation: "Mendokumentasikan pengurangan waktu ekspor laporan secara jelas.",
        quote: "Optimasi query laporan bulanan dari 12 detik ke 3 detik",
      },
    ],
    interviewRecommendations: [
      "Eksplorasi kesiapan mengelola layanan cloud skala produksi.",
    ],
    history: [
      {
        id: "fajar_h1",
        status: "submitted",
        actor: "Terverifikasi",
        timeLabel: "23 Des, 16:04",
      },
    ],
  },
  {
    id: "usr_bagas_04",
    applicationId: "app_bagas_104",
    name: "Bagas Pratama",
    education: "D4 Teknik Komputer PENS",
    cvFileName: "CV_Bagas_Pratama.pdf",
    appliedDateLabel: "Melamar 21 Des 2026",
    fitScore: 61,
    coveragePercent: 90,
    missingInfoCount: 0,
    mandatoryStatus: "not_met",
    stage: "submitted",
    defaultHrNote: "Fokus utama masih di frontend; evaluasi kesesuaian untuk peran backend.",
    evaluatedAtLabel: "Dievaluasi otomatis • 21 Des 2026, 11:30 WIB",
    coverLetter:
      "Yth. Tim Rekrutmen Google,\n\nSaya Bagas Pratama, berfokus pada pengembangan web React dan sedang memperdalam pengembangan backend Node.js.",
    criteriaScores: [
      {
        id: "crit_be",
        name: "Backend Node.js & PostgreSQL",
        weight: 40,
        required: true,
        score: 58,
        evaluation: "Pengalaman PostgreSQL dan desain REST API masih tingkat dasar (1 syarat wajib belum terpenuhi).",
        quote: "Proyek CRUD sederhana menggunakan Express & MySQL",
      },
      {
        id: "crit_cloud",
        name: "Kompetensi Cloud & Arsitektur",
        weight: 30,
        required: true,
        score: 60,
        evaluation: "Belum memiliki pengalaman produksi layanan cloud atau arsitektur terdistribusi.",
        quote: "Hosting statis Vercel & Netlify",
      },
      {
        id: "crit_prod",
        name: "Pengalaman Proyek Produksi",
        weight: 15,
        required: false,
        score: 68,
        evaluation: "Berpengalaman membangun antarmuka web produksi selama magang.",
        quote: "Frontend Intern — Studio Web Surabaya (2025)",
      },
      {
        id: "crit_impact",
        name: "Dampak Bisnis Terukur",
        weight: 15,
        required: false,
        score: 62,
        evaluation: "Mencantumkan hasil peningkatan skor Lighthouse secara terukur.",
        quote: "Meningkatkan Lighthouse Performance dari 62 menjadi 91",
      },
    ],
    interviewRecommendations: [
      "Verifikasi kesiapan beralih dari fokus frontend ke pengembangan backend PostgreSQL.",
    ],
    history: [
      {
        id: "bagas_h1",
        status: "submitted",
        actor: "Terverifikasi",
        timeLabel: "21 Des, 11:28",
      },
    ],
  },
];

const INITIAL_ADMIN_TRACES: MockAdminTrace[] = [
  {
    id: "act_001",
    traceCode: "trace_app_deco_101",
    actor: "usr_deco_01",
    jobId: "job_ggl_101",
    entityType: "application",
    entityId: "app_deco_101",
    activeToolName: "prepare_application_diff",
    totalDurationMs: 642,
    status: "PENDING_APPROVAL",
    expiresInLabel: "Kedaluwarsa dalam 23 jam",
    nodes: [
      {
        id: "node_inspect",
        name: "inspect_job_metadata",
        durationMs: 210,
        subtitle: "job_ggl_101 (Google) • Risiko 12/100 • Terverifikasi",
        status: "success",
        payload: {
          action: "inspect_job_metadata",
          actor_id: "usr_deco_01",
          entity: "job",
          entity_id: "job_ggl_101",
          risk_score: 12,
          company_verified: true,
          model_version: "bridge-agent-v2.1",
          status: "APPROVED",
        },
      },
      {
        id: "node_claims",
        name: "verify_cv_claims",
        durationMs: 248,
        subtitle: "2 terverifikasi • 1 UNVERIFIED_CLAIM (clm_deco_03)",
        status: "warning",
        payload: {
          action: "verify_cv_claims",
          actor_id: "usr_deco_01",
          entity: "cv",
          entity_id: "cv_deco_01",
          verified_claims: ["clm_deco_01", "clm_deco_02"],
          held_claims: ["clm_deco_03"],
          model_version: "bridge-agent-v2.1",
          status: "PENDING_APPROVAL",
        },
      },
      {
        id: "node_diff",
        name: "prepare_application_diff",
        durationMs: 184,
        subtitle: "app_deco_101 • Menunggu persetujuan HITL",
        status: "pending",
        payload: {
          action: "approve_application_submit",
          actor_id: "usr_deco_01",
          entity: "application",
          entity_id: "app_deco_101",
          job_id: "job_ggl_101",
          held_claims: ["clm_deco_03"],
          autofill_verified: 4,
          model_version: "bridge-agent-v2.1",
          status: "PENDING_APPROVAL",
        },
      },
    ],
  },
  {
    id: "act_002",
    traceCode: "trace_clm_deco_03",
    actor: "usr_deco_01",
    jobId: "job_ggl_101",
    entityType: "claim",
    entityId: "clm_deco_03",
    activeToolName: "send_evidence_request",
    totalDurationMs: 412,
    status: "PENDING_APPROVAL",
    expiresInLabel: "Kedaluwarsa dalam 22 jam",
    nodes: [
      {
        id: "node_detect_claim",
        name: "detect_unverified_claim",
        durationMs: 196,
        subtitle: "clm_deco_03 • \"Meningkatkan konversi checkout 40%\"",
        status: "warning",
        payload: {
          action: "detect_unverified_claim",
          actor_id: "usr_deco_01",
          entity: "claim",
          entity_id: "clm_deco_03",
          claim_status: "UNVERIFIED_CLAIM",
          model_version: "bridge-agent-v2.1",
          status: "APPROVED",
        },
      },
      {
        id: "node_evidence_draft",
        name: "send_evidence_request",
        durationMs: 216,
        subtitle: "bangkit@tokokita.id • Menunggu persetujuan kirim HITL",
        status: "pending",
        payload: {
          action: "send_evidence_request",
          actor_id: "usr_deco_01",
          entity: "claim",
          entity_id: "clm_deco_03",
          reference_email: "bangkit@tokokita.id",
          token_ttl_days: 7,
          model_version: "bridge-agent-v2.1",
          status: "PENDING_APPROVAL",
        },
      },
    ],
  },
  {
    id: "act_006",
    traceCode: "trace_job_kd_204",
    actor: "agent_risk",
    jobId: "job_kd_204",
    entityType: "job",
    entityId: "job_kd_204",
    activeToolName: "verify_company_domain",
    totalDurationMs: 5000,
    status: "FAILED",
    expiresInLabel: "Fallback aman aktif • Tinjauan operator",
    nodes: [
      {
        id: "node_domain_timeout",
        name: "verify_company_domain",
        durationMs: 5000,
        subtitle: "job_kd_204 (CV Karya Digital) • Timeout 5000ms",
        status: "failed",
        payload: {
          action: "verify_company_domain",
          actor_id: "agent_risk",
          entity: "job",
          entity_id: "job_kd_204",
          company_name: "CV Karya Digital",
          error: "UPSTREAM_DNS_TIMEOUT_5000MS",
          fallback_action: "route_to_manual_operator_review",
          model_version: "bridge-agent-v2.1",
          status: "FAILED",
        },
      },
    ],
  },
];

const INITIAL_COMPANY_VERIFICATIONS: MockCompanyVerificationItem[] = [
  {
    id: "cmp_fintech_01",
    name: "PT FinTech Nusantara",
    industry: "Finansial Digital",
    location: "Bandung, Indonesia",
    website: "fintechnusantara.co.id",
    corporateEmail: "hr@fintechnusantara.co.id",
    description:
      "Perusahaan teknologi finansial berbasis di Bandung yang menyediakan infrastruktur pembayaran digital dan manajemen kas untuk UMKM Indonesia.",
    status: "pending",
    submittedDateShort: "26 Des 2026",
    submittedAtLabel: "Diajukan 26 Des 2026, 08:15 WIB",
    checks: [
      {
        id: "chk_domain",
        label: "Domain email korporat cocok",
        passed: true,
        detail: "fintechnusantara.co.id",
        isMono: true,
      },
      {
        id: "chk_profile",
        label: "Profil organisasi lengkap",
        passed: true,
        detail: "Industri, lokasi & deskripsi terisi",
      },
      {
        id: "chk_dup",
        label: "Tidak ada duplikasi akun",
        passed: true,
        detail: "Unik di sistem",
      },
    ],
  },
  {
    id: "cmp_logistik_02",
    name: "PT Logistik Prima",
    industry: "Logistik & Rantai Pasok",
    location: "Surabaya, Indonesia",
    website: "logistikprima.co.id",
    corporateEmail: "talent@logistikprima.co.id",
    description:
      "Operator logistik multimoda dan manajemen gudang berbasis data yang melayani distribusi nasional di Pulau Jawa dan Sumatra.",
    status: "pending",
    submittedDateShort: "25 Des 2026",
    submittedAtLabel: "Diajukan 25 Des 2026, 14:40 WIB",
    checks: [
      {
        id: "chk_domain",
        label: "Domain email korporat cocok",
        passed: true,
        detail: "logistikprima.co.id",
        isMono: true,
      },
      {
        id: "chk_profile",
        label: "Profil organisasi lengkap",
        passed: true,
        detail: "Industri, lokasi & deskripsi terisi",
      },
      {
        id: "chk_dup",
        label: "Tidak ada duplikasi akun",
        passed: true,
        detail: "Unik di sistem",
      },
    ],
  },
  {
    id: "cmp_google_01",
    name: "Google",
    industry: "Teknologi & Layanan Cloud",
    location: "Jakarta Selatan, Indonesia",
    website: "google.com",
    corporateEmail: "recruiting-id@google.com",
    description:
      "Perusahaan teknologi global yang mengembangkan layanan pencarian, komputasi awan, sistem operasi, serta kecerdasan buatan untuk ekosistem digital Indonesia.",
    status: "verified",
    submittedDateShort: "25 Des 2026",
    submittedAtLabel: "Disetujui 25 Des 2026, 10:00 WIB",
    decidedAtLabel: "25 Des 2026, 10:00 WIB",
    decisionNote: "Domain korporat dan identitas legal terverifikasi penuh.",
    checks: [
      {
        id: "chk_domain",
        label: "Domain email korporat cocok",
        passed: true,
        detail: "google.com",
        isMono: true,
      },
      {
        id: "chk_profile",
        label: "Profil organisasi lengkap",
        passed: true,
        detail: "Industri, lokasi & deskripsi terisi",
      },
      {
        id: "chk_dup",
        label: "Tidak ada duplikasi akun",
        passed: true,
        detail: "Unik di sistem",
      },
    ],
  },
  {
    id: "cmp_aws_02",
    name: "Amazon Web Services (AWS)",
    industry: "Infrastruktur Cloud",
    location: "Jakarta Selatan, Indonesia",
    website: "aws.amazon.com",
    corporateEmail: "campus-id@amazon.com",
    description:
      "Penyedia layanan komputasi awan global dengan region Jakarta yang berfokus pada pengembangan talenta cloud engineering.",
    status: "verified",
    submittedDateShort: "21 Des 2026",
    submittedAtLabel: "Disetujui 21 Des 2026, 15:20 WIB",
    decidedAtLabel: "21 Des 2026, 15:20 WIB",
    decisionNote: "Terverifikasi melalui domain resmi perusahaan.",
    checks: [
      {
        id: "chk_domain",
        label: "Domain email korporat cocok",
        passed: true,
        detail: "amazon.com",
        isMono: true,
      },
      {
        id: "chk_profile",
        label: "Profil organisasi lengkap",
        passed: true,
        detail: "Industri, lokasi & deskripsi terisi",
      },
      {
        id: "chk_dup",
        label: "Tidak ada duplikasi akun",
        passed: true,
        detail: "Unik di sistem",
      },
    ],
  },
  {
    id: "cmp_karyadigital_99",
    name: "CV Karya Digital",
    industry: "Agensi Digital",
    location: "Jakarta, Indonesia",
    website: "karyadigital-indo.example",
    corporateEmail: "rekrutmen.karyadigital@gmail.com",
    description:
      "Agensi pengembangan web dan pemasaran digital skala kecil dengan kebutuhan tenaga pengembang serba bisa.",
    status: "rejected",
    submittedDateShort: "19 Des 2026",
    submittedAtLabel: "Ditolak 19 Des 2026, 16:05 WIB",
    decidedAtLabel: "19 Des 2026, 16:05 WIB",
    decisionNote:
      "Email korporat menggunakan domain publik (@gmail.com) dan tautan situs web tidak dapat diverifikasi.",
    checks: [
      {
        id: "chk_domain",
        label: "Domain email korporat cocok",
        passed: false,
        detail: "gmail.com ≠ domain usaha",
        isMono: true,
      },
      {
        id: "chk_profile",
        label: "Profil organisasi lengkap",
        passed: true,
        detail: "Industri, lokasi & deskripsi terisi",
      },
      {
        id: "chk_dup",
        label: "Tidak ada duplikasi akun",
        passed: true,
        detail: "Unik di sistem",
      },
    ],
  },
];

const INITIAL_EMPLOYER_ANALYTICS_JOBS: MockEmployerAnalyticsJob[] = [
  {
    jobId: "job_ggl_101",
    title: "Software Engineer (Backend)",
    location: "Jakarta (Hybrid)",
    jobTypeLabel: "Full-time",
    status: "open",
    createdDaysAgo: 14,
    applicantsByStatus: {
      submitted: 11,
      screening: 8,
      interview: 5,
      accepted: 1,
      rejected: 4,
    },
    averageScore: 81.4,
    unscoredApplicants: 2,
    avgDays: {
      submittedToScreening: 2.4,
      screeningToInterview: 4.1,
      interviewToAccepted: 4.9,
      totalProcessDays: 11.4,
    },
  },
  {
    jobId: "job_ggl_102",
    title: "Cloud Infrastructure Engineer",
    location: "Jakarta (Hybrid)",
    jobTypeLabel: "Full-time",
    status: "open",
    createdDaysAgo: 21,
    applicantsByStatus: {
      submitted: 9,
      screening: 6,
      interview: 4,
      accepted: 1,
      rejected: 5,
    },
    averageScore: 76.8,
    unscoredApplicants: 1,
    avgDays: {
      submittedToScreening: 2.9,
      screeningToInterview: 4.8,
      interviewToAccepted: 5.2,
      totalProcessDays: 12.9,
    },
  },
  {
    jobId: "job_ggl_103",
    title: "Frontend Engineer (React & TypeScript)",
    location: "Remote (Indonesia)",
    jobTypeLabel: "Full-time",
    status: "closed",
    createdDaysAgo: 52,
    applicantsByStatus: {
      submitted: 14,
      screening: 10,
      interview: 6,
      accepted: 2,
      rejected: 12,
    },
    averageScore: 79.2,
    unscoredApplicants: 0,
    avgDays: {
      submittedToScreening: 2.1,
      screeningToInterview: 3.6,
      interviewToAccepted: 4.4,
      totalProcessDays: 10.1,
    },
  },
  {
    jobId: "job_ggl_104",
    title: "Data Platform Intern",
    location: "Jakarta (Hybrid)",
    jobTypeLabel: "Internship",
    status: "draft",
    createdDaysAgo: 4,
    applicantsByStatus: {
      submitted: 0,
      screening: 0,
      interview: 0,
      accepted: 0,
      rejected: 0,
    },
    averageScore: null,
    unscoredApplicants: 0,
    avgDays: {
      submittedToScreening: 0,
      screeningToInterview: 0,
      interviewToAccepted: 0,
      totalProcessDays: 0,
    },
  },
  {
    jobId: "job_ggl_105",
    title: "Platform Security Engineer",
    location: "Jakarta Selatan",
    jobTypeLabel: "Full-time",
    status: "closed",
    createdDaysAgo: 118,
    applicantsByStatus: {
      submitted: 8,
      screening: 5,
      interview: 3,
      accepted: 1,
      rejected: 6,
    },
    averageScore: 83.5,
    unscoredApplicants: 0,
    avgDays: {
      submittedToScreening: 3.1,
      screeningToInterview: 5.0,
      interviewToAccepted: 5.8,
      totalProcessDays: 13.9,
    },
  },
];

const INITIAL_MARKET_SKILLS_RAW: MockMarketSkillRawItem[] = [
  { skillId: "sk_ts", name: "TypeScript", category: "Frontend", demandCount: 48 },
  { skillId: "sk_node", name: "Node.js", category: "Backend", demandCount: 42 },
  { skillId: "sk_pg", name: "PostgreSQL", category: "Backend", demandCount: 39 },
  { skillId: "sk_react", name: "React", category: "Frontend", demandCount: 36 },
  { skillId: "sk_docker", name: "Docker", category: "Cloud & DevOps", demandCount: 31 },
  { skillId: "sk_python", name: "Python", category: "Data & AI", demandCount: 28 },
  { skillId: "sk_sql", name: "SQL & Data Modeling", category: "Data & AI", demandCount: 24 },
  { skillId: "sk_aws", name: "AWS / GCP Cloud", category: "Cloud & DevOps", demandCount: 22 },
  { skillId: "sk_k8s", name: "Kubernetes", category: "Cloud & DevOps", demandCount: 14 },
  { skillId: "sk_go", name: "Go (Golang)", category: "Backend", demandCount: 12 },
  // 2 item di bawah ambang minimum (< 5 lowongan) untuk membuktikan guard Lampiran B bekerja
  { skillId: "sk_rust_emb", name: "Rust (Embedded)", category: "Backend", demandCount: 3 },
  { skillId: "sk_elixir", name: "Elixir / Phoenix", category: "Backend", demandCount: 2 },
];

const INITIAL_MODERATED_JOBS: MockModeratedJob[] = [
  {
    jobId: "job_kd_204",
    title: "Fullstack Developer",
    companyName: "CV Karya Digital",
    riskScore: 76,
    reportTag: null,
    primarySignal: "Usia tayang 68 hari • Repost 3x • 0 perubahan status > 30 hari",
    signals: [
      "Lowongan aktif 68 hari dengan 3 kali publikasi ulang tanpa pembaruan posisi.",
      "Pelamar tidak mengalami perubahan status selama lebih dari 30 hari.",
      "Rentang gaji terlalu lebar dan deskripsi tanggung jawab umum.",
    ],
    clarification:
      "Kami sedang menyesuaikan jadwal wawancara tim produk Q1 dan akan memperbarui status seluruh pelamar dalam 5 hari kerja ke depan.",
    clarificationDate: "28 Des 2026",
    reviewStatus: "needs_review",
  },
  {
    jobId: "job_disc_301",
    title: "Admin Operasional Gudang",
    companyName: "PT Sumber Jaya Makmur",
    riskScore: 54,
    reportTag: "Laporan Diskriminatif (O-14)",
    primarySignal: "Memuat syarat usia maksimal 24 tahun & belum menikah (O-14)",
    signals: [
      "Dilaporkan oleh 2 pencari kerja karena mencantumkan batasan status pernikahan.",
      "Persyaratan usia dan penampilan tidak relevan dengan kompetensi inti pekerjaan.",
    ],
    clarification: null,
    reviewStatus: "needs_review",
  },
  {
    jobId: "job_nlm_104",
    title: "Business Development Associate",
    companyName: "PT Nusantara Logistik Mandiri",
    riskScore: 42,
    reportTag: null,
    primarySignal: "Aktif 19 hari • Repost 1x • Skema komisi umum",
    signals: [
      "Target komisi awalnya disebutkan secara umum tanpa rincian skema.",
      "Rata-rata pembaruan status pelamar membutuhkan 12–16 hari.",
    ],
    clarification:
      "Rincian skema bonus komisi sudah kami tambahkan ke deskripsi lowongan dan dijelaskan secara transparan saat tahap screening.",
    clarificationDate: "27 Des 2026",
    reviewStatus: "reviewed_ok",
  },
  {
    jobId: "job_ghost_309",
    title: "Senior Sales Executive",
    companyName: "CV Mitra Abadi",
    riskScore: 84,
    reportTag: "Ghost-Job Terkonfirmasi",
    primarySignal: "Usia tayang 92 hari • Repost 4x • 42 pelamar tanpa respons",
    signals: [
      "Lowongan aktif lebih dari 90 hari tanpa satu pun kandidat yang diproses.",
      "Tidak ada tanggapan klarifikasi dari perusahaan setelah 7 hari pemberitahuan.",
    ],
    clarification: null,
    reviewStatus: "closed",
    closedReason: "Ghost-Job Terkonfirmasi — Tidak ada aktivitas seleksi selama lebih dari 90 hari.",
  },
];

const INITIAL_MODERATED_ACCOUNTS: MockModeratedAccount[] = [
  {
    id: "usr_deco_01",
    name: "Deco Akbar",
    email: "deco.akbar@ui.ac.id",
    role: "seeker",
    status: "active",
    note: "Tidak ada catatan",
  },
  {
    id: "usr_hr_google_01",
    name: "Rina Wijaya (Google)",
    email: "rina.wijaya@google.com",
    role: "employer",
    status: "active",
    note: "Tidak ada catatan",
  },
  {
    id: "usr_hr_kd_02",
    name: "Budi Santoso (CV Karya Digital)",
    email: "rekrutmen.karyadigital@gmail.com",
    role: "employer",
    status: "active",
    note: "2 laporan lowongan tidak responsif > 30 hari",
  },
  {
    id: "usr_spam_09",
    name: "Andi Promosi",
    email: "promo.cepat@mail-example.id",
    role: "seeker",
    status: "disabled",
    note: "Dinonaktifkan — Mengirim tautan promosi eksternal berulang pada lamaran",
  },
];

const INITIAL_CATALOG_SKILLS: MockCatalogSkill[] = [
  { id: "sk_cat_01", name: "TypeScript", category: "Frontend", active: true, updatedLabel: "26 Des 2026" },
  { id: "sk_cat_02", name: "Node.js", category: "Backend", active: true, updatedLabel: "26 Des 2026" },
  { id: "sk_cat_03", name: "PostgreSQL", category: "Backend", active: true, updatedLabel: "25 Des 2026" },
  { id: "sk_cat_04", name: "React", category: "Frontend", active: true, updatedLabel: "25 Des 2026" },
  { id: "sk_cat_05", name: "Docker", category: "Cloud & DevOps", active: true, updatedLabel: "24 Des 2026" },
  { id: "sk_cat_06", name: "Python", category: "Data & AI", active: true, updatedLabel: "23 Des 2026" },
  { id: "sk_cat_07", name: "Figma", category: "Produk & Desain", active: true, updatedLabel: "22 Des 2026" },
  { id: "sk_cat_08", name: "Komunikasi Teknis", category: "Soft Skill", active: true, updatedLabel: "20 Des 2026" },
];

interface MockStoreState {
  candidate: MockCandidateProfile;
  companyProfile: MockCompanyProfile;
  employerJobDraft: MockEmployerJobDraft;
  hrCandidates: MockHrCandidateDetail[];
  employerAnalyticsJobs: MockEmployerAnalyticsJob[];
  marketSkillsRaw: MockMarketSkillRawItem[];
  moderatedJobs: MockModeratedJob[];
  moderatedAccounts: MockModeratedAccount[];
  catalogSkills: MockCatalogSkill[];
  adminTraces: MockAdminTrace[];
  companyVerifications: MockCompanyVerificationItem[];
  verifiedCompanyBaseCount: number;
  assistantQuota: MockAssistantQuota;
  assistantCvTask: MockAssistantCvTaskRef;
  seekerSkillLevels: Record<string, number>;
  isDiscoverable: boolean;
  cvData: MockCvData;
  cvDocuments: MockCvDocument[];
  emptyFields: MockEmptyField[];
  evidenceRequests: Record<string, MockEvidenceRequest>;
  applications: MockApplication[];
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
  setExpectedSalary: (amount: number | null) => void;
  updateProfile: (partial: {
    name?: string;
    location?: string;
    headline?: string;
    preferredJobType?: JobType;
    expectedSalary?: number | null;
  }) => void;
  deleteCvDocument: (id: string) => void;
  deleteAccountAndReset: () => void;
  updateCompanyProfile: (partial: Partial<MockCompanyProfile>) => void;
  setCompanyVerificationStatus: (
    status: CompanyVerificationUiStatus,
    submission?: MockCompanyProfile["verificationSubmission"],
  ) => void;
  saveEmployerJobDraft: (draft: Omit<MockEmployerJobDraft, "updatedAt">) => void;
  publishEmployerJob: (draft: Omit<MockEmployerJobDraft, "updatedAt" | "status">) => void;
  updateCandidateDecision: (
    candidateId: string,
    nextStage: ApplicationStage,
    note: string,
  ) => void;
  rematchCandidate: (candidateId: string) => void;
  escalateAgentAction: (traceId: string, note: string) => void;
  cancelAgentSession: (traceId: string, note: string) => void;
  decideCompanyVerification: (
    companyId: string,
    decision: "verified" | "rejected",
    note: string,
  ) => void;
  markJobRiskReviewed: (jobId: string, actor: string) => void;
  closeJobByAdmin: (jobId: string, category: string, reason: string, actor: string) => void;
  disableUserAccount: (userId: string, reason: string, actor: string) => void;
  enableUserAccount: (userId: string, note: string, actor: string) => void;
  createCatalogSkill: (
    input: { name: string; category: CatalogSkillCategory },
    actor: string,
  ) => void;
  updateCatalogSkill: (
    skillId: string,
    input: { name: string; category: CatalogSkillCategory; active: boolean },
    actor: string,
  ) => void;
  consumeAssistantQuota: () => boolean;
  setAssistantQuotaRemaining: (remaining: number) => void;
  setAssistantCvTask: (ref: MockAssistantCvTaskRef) => void;
  addSkillToProfile: (skillName: string, level?: number) => void;
  setTaskState: (task: MockAsyncTask) => void;

  // Application Diff Review & HITL actions
  submitApplication: (params: {
    jobId: string;
    coverLetter: string;
    expectedSalary: number;
    includedClaims: string[];
    heldClaims: string[];
    approvalMode: "APPROVED" | "EDIT_AND_APPROVED";
  }) => MockApplication;
  recordApplicationRejected: (jobId: string, jobTitle: string, company: string) => void;

  // CV & Claim Guard actions
  updateCvData: (partial: Partial<MockCvData>) => void;
  startManualCvDraft: (mode: "blank" | "from_profile") => void;
  setCvSynced: (timestamp: string) => void;
  toggleIgnoreClaim: (claimId: string, ignored: boolean) => void;
  addProofLinkClaim: (title: string, url: string) => void;
  fillEmptyField: (fieldId: string, value: string) => void;
  dismissEmptyField: (fieldId: string) => void;
  createAndApproveEvidenceRequest: (params: {
    claimId: string;
    referenceLabel: string;
    referenceName: string;
    referenceEmail: string;
    message: string;
  }) => MockEvidenceRequest;
  respondEvidenceRequest: (
    token: string,
    decision: EvidenceDecision,
    note?: string,
  ) => MockEvidenceRequest | null;
  resetDemoCvState: () => void;
}

export const useMockStore = create<MockStoreState>()(
  persist(
    (set, get) => ({
      candidate: {
        id: "usr_deco_01",
        name: "Deco Akbar",
        email: "deco.akbar@ui.ac.id",
        location: "Jakarta Selatan",
        headline: "Fresh Graduate Teknik Informatika • Backend Engineer",
        preferredJobType: "full_time",
        education: "S1 Teknik Informatika — Universitas Indonesia",
        cvFileName: "CV_Deco_Akbar_2026.pdf",
        mentorName: "Mas Bangkit",
        mentorEmail: "bangkit@tokokita.id",
        isSearchable: true,
        expectedSalary: 16_000_000,
        consentRecordedAt: "26 Des 2026",
      },
      isDiscoverable: true,
      companyProfile: INITIAL_COMPANY_PROFILE,
      employerJobDraft: INITIAL_EMPLOYER_JOB_DRAFT,
      hrCandidates: INITIAL_HR_CANDIDATES,
      employerAnalyticsJobs: INITIAL_EMPLOYER_ANALYTICS_JOBS,
      marketSkillsRaw: INITIAL_MARKET_SKILLS_RAW,
      moderatedJobs: INITIAL_MODERATED_JOBS,
      moderatedAccounts: INITIAL_MODERATED_ACCOUNTS,
      catalogSkills: INITIAL_CATALOG_SKILLS,
      adminTraces: INITIAL_ADMIN_TRACES,
      companyVerifications: INITIAL_COMPANY_VERIFICATIONS,
      verifiedCompanyBaseCount: 12,
      assistantQuota: {
        limit: 20,
        remaining: 17,
        resetAtLabel: "00:00 WIB",
      },
      assistantCvTask: {
        taskId: null,
        cvId: null,
        cvFileName: null,
      },
      seekerSkillLevels: {
        "Node.js": 4,
        PostgreSQL: 4,
        Express: 4,
        TypeScript: 4,
        "REST API": 4,
        Git: 4,
        React: 2,
        "React (dasar)": 2,
        Docker: 1,
        "Analisis Data": 3,
        Komunikasi: 4,
      },
      cvData: INITIAL_CV_DATA,
      cvDocuments: INITIAL_CV_DOCUMENTS,
      emptyFields: INITIAL_EMPTY_FIELDS,
      evidenceRequests: {},
      applications: INITIAL_APPLICATIONS,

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

      cvClaims: INITIAL_CV_CLAIMS,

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
          timestamp: "2026-12-28T02:42:18Z",
          timeLabel: "09:42:18",
          actor: "usr_deco_01",
          toolName: "prepare_application_diff",
          entityType: "application",
          entityId: "app_deco_101",
          summary: "Menyiapkan draf autofill lamaran Google Backend — menunggu persetujuan",
          state: "PENDING_APPROVAL",
        },
        {
          id: "act_002",
          timestamp: "2026-12-28T02:40:12Z",
          timeLabel: "09:40:12",
          actor: "usr_deco_01",
          toolName: "send_evidence_request",
          entityType: "claim",
          entityId: "clm_deco_03",
          summary: "Draf permintaan bukti klaim checkout 40% ke bangkit@tokokita.id",
          state: "PENDING_APPROVAL",
        },
        {
          id: "act_003",
          timestamp: "2026-12-28T02:38:05Z",
          timeLabel: "09:38:05",
          actor: "usr_deco_01",
          toolName: "sync_cv_profile",
          entityType: "cv",
          entityId: "cv_deco_01",
          summary: "Data ekstraksi CV disunting oleh kandidat lalu disetujui untuk disimpan",
          state: "EDIT_AND_APPROVED",
        },
        {
          id: "act_004",
          timestamp: "2026-12-28T02:36:44Z",
          timeLabel: "09:36:44",
          actor: "hr_ggl_02",
          toolName: "update_application_status",
          entityType: "application",
          entityId: "app_nadia_099",
          summary: "HR Google menyetujui transisi kandidat Nadia Kusuma ke tahap Interview",
          state: "APPROVED",
        },
        {
          id: "act_005",
          timestamp: "2026-12-28T02:35:12Z",
          timeLabel: "09:35:12",
          actor: "usr_deco_01",
          toolName: "reject_high_risk_job",
          entityType: "job",
          entityId: "job_kd_204",
          summary: "Pengajuan ke CV Karya Digital ditolak karena skor risiko 76/100",
          state: "REJECTED",
        },
        {
          id: "act_006",
          timestamp: "2026-12-28T02:34:50Z",
          timeLabel: "09:34:50",
          actor: "agent_risk",
          toolName: "verify_company_domain",
          entityType: "job",
          entityId: "job_kd_204",
          summary: "Timeout 5000ms verifikasi domain — dialihkan ke tinjauan manual operator tanpa crash",
          state: "FAILED",
          fallbackNote:
            "job_kd_204 (CV Karya Digital) • Timeout 5000ms — Dialihkan ke tinjauan manual operator tanpa crash.",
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
        const current =
          get().savedJobIds[jobId] ?? get().jobs.find((j) => j.id === jobId)?.saved ?? false;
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
          isDiscoverable: value,
          candidate: { ...state.candidate, isSearchable: value },
        })),

      setExpectedSalary: (amount) =>
        set((state) => ({
          candidate: { ...state.candidate, expectedSalary: amount },
        })),

      updateProfile: (partial) =>
        set((state) => ({
          candidate: {
            ...state.candidate,
            name: partial.name ?? state.candidate.name,
            location: partial.location ?? state.candidate.location,
            headline: partial.headline ?? state.candidate.headline,
            preferredJobType: partial.preferredJobType ?? state.candidate.preferredJobType,
            expectedSalary:
              partial.expectedSalary !== undefined
                ? partial.expectedSalary
                : state.candidate.expectedSalary,
          },
          cvData: {
            ...state.cvData,
            fullName: partial.name ?? state.cvData.fullName,
            location: partial.location ?? state.cvData.location,
            headline: partial.headline ?? state.cvData.headline,
          },
        })),

      deleteCvDocument: (id) =>
        set((state) => ({
          cvDocuments: state.cvDocuments.filter((doc) => doc.id !== id),
        })),

      updateCompanyProfile: (partial) =>
        set((state) => ({
          companyProfile: { ...state.companyProfile, ...partial },
        })),

      setCompanyVerificationStatus: (status, submission) =>
        set((state) => {
          const domain = submission?.domain || state.companyProfile.domain;
          const nextVerifications =
            status === "pending"
              ? [
                  {
                    id: state.companyProfile.id,
                    name: state.companyProfile.name,
                    industry: state.companyProfile.industry,
                    location: state.companyProfile.location,
                    website: domain,
                    corporateEmail: `hr@${domain}`,
                    description: state.companyProfile.description,
                    status: "pending" as const,
                    submittedDateShort: "29 Des 2026",
                    submittedAtLabel: "Diajukan 29 Des 2026, Baru saja",
                    checks: [
                      {
                        id: "chk_domain",
                        label: "Domain email korporat cocok",
                        passed: true,
                        detail: domain,
                        isMono: true,
                      },
                      {
                        id: "chk_profile",
                        label: "Profil organisasi lengkap",
                        passed: true,
                        detail: "Industri, lokasi & deskripsi terisi",
                      },
                      {
                        id: "chk_dup",
                        label: "Tidak ada duplikasi akun",
                        passed: true,
                        detail: "Unik di sistem",
                      },
                    ],
                  },
                  ...state.companyVerifications.filter((c) => c.id !== state.companyProfile.id),
                ]
              : state.companyVerifications;

          return {
            companyProfile: {
              ...state.companyProfile,
              verificationStatus: status,
              domain,
              verificationSubmission:
                submission !== undefined ? submission : state.companyProfile.verificationSubmission,
            },
            companyVerifications: nextVerifications,
            agentAuditLogs:
              status === "pending"
                ? [
                    {
                      id: `act_cmp_ver_${Date.now()}`,
                      timestamp: new Date().toISOString(),
                      timeLabel: new Date().toTimeString().slice(0, 8),
                      actor: "usr_hr_google_01",
                      toolName: "request_company_verification",
                      entityType: "company",
                      entityId: state.companyProfile.id,
                      summary: `Pengajuan verifikasi perusahaan ${state.companyProfile.name} dikirim ke antrean Admin`,
                      state: "PENDING_APPROVAL",
                    },
                    ...state.agentAuditLogs,
                  ]
                : state.agentAuditLogs,
          };
        }),

      saveEmployerJobDraft: (draft) =>
        set({
          employerJobDraft: {
            ...draft,
            updatedAt: new Date().toISOString(),
          },
        }),

      publishEmployerJob: (draft) =>
        set((state) => {
          const nowIso = new Date().toISOString();
          const wasAlreadyOpen = state.employerJobDraft.status === "open";
          return {
            employerJobDraft: {
              ...draft,
              status: "open",
              updatedAt: nowIso,
            },
            companyProfile: {
              ...state.companyProfile,
              activeJobsCount: wasAlreadyOpen
                ? state.companyProfile.activeJobsCount
                : state.companyProfile.activeJobsCount + 1,
            },
            agentAuditLogs: [
              {
                id: `act_job_pub_${Date.now()}`,
                timestamp: nowIso,
                actor: "usr_hr_google_01",
                toolName: "publish_job",
                entityId: draft.id,
                summary: `Lowongan ${draft.title} (${state.companyProfile.name}) dipublikasikan dengan total bobot 100%`,
                state: "APPROVED",
              },
              ...state.agentAuditLogs,
            ],
          };
        }),

      updateCandidateDecision: (candidateId, nextStage, note) =>
        set((state) => {
          const now = new Date();
          const nowIso = now.toISOString();
          const timeLabel = `${now.toLocaleDateString("id-ID", {
            day: "2-digit",
            month: "short",
          })}, ${now.toLocaleTimeString("id-ID", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })}`;
          const target = state.hrCandidates.find((c) => c.id === candidateId);
          const cleanNote = note.trim() || "Status diperbarui oleh HR perusahaan.";
          const actorLabel = `HR ${state.companyProfile.name}`;

          const nextCandidates = state.hrCandidates.map((c) =>
            c.id === candidateId
              ? {
                  ...c,
                  stage: nextStage,
                  defaultHrNote: cleanNote,
                  history: [
                    {
                      id: `hr_h_${Date.now()}`,
                      status: nextStage,
                      actor: actorLabel,
                      note: cleanNote,
                      timeLabel,
                    },
                    ...c.history,
                  ],
                }
              : c,
          );

          // Sinkronkan 2 arah ke /seeker/applications (05) jika kandidat adalah Deco Akbar
          const nextApplications =
            candidateId === "usr_deco_01"
              ? state.applications.map((app) =>
                  app.id === "app_deco_101" || app.jobId === "job_ggl_101"
                    ? {
                        ...app,
                        status: nextStage,
                        history: [
                          {
                            id: `hist_sync_${Date.now()}`,
                            status: nextStage,
                            actor: `oleh ${actorLabel}`,
                            note: cleanNote,
                            changedAt: nowIso,
                            timeLabel: `${timeLabel} WIB`,
                          },
                          ...app.history,
                        ],
                      }
                    : app,
                )
              : state.applications;

          return {
            hrCandidates: nextCandidates,
            applications: nextApplications,
            agentAuditLogs: [
              {
                id: `act_hr_dec_${Date.now()}`,
                timestamp: nowIso,
                actor: "usr_hr_google_01",
                toolName: "update_applicant_status",
                entityId: target?.applicationId ?? candidateId,
                summary: `${actorLabel} mengubah status ${target?.name ?? candidateId} menjadi ${nextStage}`,
                state: "APPROVED",
              },
              ...state.agentAuditLogs,
            ],
            notifications:
              candidateId === "usr_deco_01"
                ? [
                    {
                      id: `notif_hr_${Date.now()}`,
                      type: "application.status_changed",
                      title: `Status lamaran diperbarui (${state.companyProfile.name})`,
                      body: `Lamaran Anda diperbarui ke tahap ${nextStage}: "${cleanNote}"`,
                      createdAt: "Baru saja",
                      readAt: null,
                    },
                    ...state.notifications,
                  ]
                : state.notifications,
          };
        }),

      rematchCandidate: (candidateId) =>
        set((state) => {
          const now = new Date();
          const label = `Dievaluasi ulang • ${now.toLocaleDateString("id-ID", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })}, ${now.toLocaleTimeString("id-ID", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          })} WIB`;
          return {
            hrCandidates: state.hrCandidates.map((c) =>
              c.id === candidateId ? { ...c, evaluatedAtLabel: label } : c,
            ),
          };
        }),

      deleteAccountAndReset: () =>
        set({
          isDiscoverable: false,
          cvData: INITIAL_CV_DATA,
          cvDocuments: INITIAL_CV_DOCUMENTS,
          cvClaims: INITIAL_CV_CLAIMS,
          emptyFields: INITIAL_EMPTY_FIELDS,
          evidenceRequests: {},
          applications: INITIAL_APPLICATIONS,
        }),

      submitApplication: ({
        jobId,
        coverLetter,
        expectedSalary,
        includedClaims,
        heldClaims,
        approvalMode,
      }) => {
        const state = get();
        const job = state.jobs.find((j) => j.id === jobId) ?? state.jobs[0];
        const now = new Date();
        const nowIso = now.toISOString();
        const appId = `app_${Date.now()}`;
        const dateLabel = now.toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        });
        const timeLabel = `${now.toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
        })}, ${now.toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })} WIB`;

        const newApp: MockApplication = {
          id: appId,
          jobId: job.id,
          jobTitle: job.title,
          company: job.company,
          companyBrand: job.companyBrand,
          location: job.location,
          cvId: state.cvData.id,
          cvFileName: state.cvData.fileName,
          coverLetter,
          expectedSalary,
          fitScore: job.fitScore,
          includedClaims,
          heldClaims,
          status: "submitted",
          approvalMode,
          appliedAt: nowIso,
          appliedDateLabel: dateLabel,
          history: [
            {
              id: `hist_${Date.now()}`,
              status: "submitted",
              note:
                approvalMode === "EDIT_AND_APPROVED"
                  ? "Lamaran disunting dan disetujui kandidat melalui Diff Review HITL."
                  : "Lamaran disetujui dan dikirim melalui Safe Template Autofill HITL.",
              changedAt: nowIso,
              timeLabel,
            },
          ],
        };

        set((prev) => ({
          candidate: { ...prev.candidate, expectedSalary },
          applications: [newApp, ...prev.applications.filter((a) => a.jobId !== job.id)],
          agentAuditLogs: [
            {
              id: `act_app_${Date.now()}`,
              timestamp: nowIso,
              actor: prev.candidate.id,
              toolName: "submit_application",
              entityId: appId,
              summary: `Lamaran ${job.title} ke ${job.company} disetujui (${approvalMode}) dan dikirim`,
              state: approvalMode,
            },
            ...prev.agentAuditLogs,
          ],
          notifications: [
            {
              id: `notif_app_${Date.now()}`,
              type: "application.submitted",
              title: "Lamaran berhasil dikirim",
              body: `Lamaran ${job.title} di ${job.company} telah terkirim dan tercatat di riwayat audit.`,
              createdAt: "Baru saja",
              readAt: null,
            },
            ...prev.notifications,
          ],
        }));

        return newApp;
      },

      recordApplicationRejected: (jobId, jobTitle, company) =>
        set((state) => ({
          agentAuditLogs: [
            {
              id: `act_rej_${Date.now()}`,
              timestamp: new Date().toISOString(),
              actor: state.candidate.id,
              toolName: "prepare_application_diff",
              entityId: jobId,
              summary: `Pengiriman lamaran ${jobTitle} ke ${company} dibatalkan oleh kandidat pada HITL Gate`,
              state: "REJECTED",
            },
            ...state.agentAuditLogs,
          ],
        })),

      setTaskState: (task) =>
        set((state) => ({
          tasks: { ...state.tasks, [task.task_id]: task },
        })),

      consumeAssistantQuota: () => {
        const current = get().assistantQuota;
        if (current.remaining <= 0) return false;
        set({
          assistantQuota: {
            ...current,
            remaining: Math.max(0, current.remaining - 1),
          },
        });
        return true;
      },

      setAssistantQuotaRemaining: (remaining) =>
        set((state) => ({
          assistantQuota: {
            ...state.assistantQuota,
            remaining: Math.max(0, Math.min(state.assistantQuota.limit, remaining)),
          },
        })),

      setAssistantCvTask: (ref) => set({ assistantCvTask: ref }),

      addSkillToProfile: (skillName, level = 2) =>
        set((state) => {
          const normalized = skillName.trim();
          if (!normalized) return state;
          const exists = state.cvData.skills.some(
            (s) => s.toLowerCase() === normalized.toLowerCase(),
          );
          return {
            cvData: {
              ...state.cvData,
              skills: exists ? state.cvData.skills : [...state.cvData.skills, normalized],
            },
            seekerSkillLevels: {
              ...state.seekerSkillLevels,
              [normalized]: Math.max(state.seekerSkillLevels[normalized] ?? 0, level),
            },
          };
        }),

      escalateAgentAction: (traceId, note) => {
        const now = new Date();
        const timeLabel = now.toTimeString().slice(0, 8);
        set((state) => {
          const trace = state.adminTraces.find((t) => t.id === traceId);
          if (!trace) return state;

          return {
            adminTraces: state.adminTraces.map((t) =>
              t.id === traceId
                ? {
                    ...t,
                    escalated: true,
                    escalationNote: note.trim() || "Dieskalasi untuk tinjauan tim operasional.",
                  }
                : t,
            ),
            agentAuditLogs: [
              {
                id: `act_esc_${Date.now()}`,
                timestamp: now.toISOString(),
                timeLabel,
                actor: "admin_op_01",
                toolName: "escalate_hitl_session",
                entityType: trace.entityType,
                entityId: trace.entityId,
                summary:
                  note.trim() ||
                  `Operator menandai eskalasi pada sesi ${trace.traceCode} (${trace.activeToolName})`,
                state: "PENDING_APPROVAL",
              },
              ...state.agentAuditLogs,
            ],
          };
        });
      },

      cancelAgentSession: (traceId, note) => {
        const now = new Date();
        const timeLabel = now.toTimeString().slice(0, 8);
        set((state) => {
          const trace = state.adminTraces.find((t) => t.id === traceId);
          if (!trace) return state;

          return {
            adminTraces: state.adminTraces.map((t) =>
              t.id === traceId
                ? {
                    ...t,
                    status: "REJECTED",
                    expiresInLabel: "Sesi dibatalkan oleh Operator Admin",
                    escalationNote: note.trim() || "Dibatalkan oleh operator.",
                  }
                : t,
            ),
            agentAuditLogs: [
              {
                id: `act_cancel_${Date.now()}`,
                timestamp: now.toISOString(),
                timeLabel,
                actor: "admin_op_01",
                toolName: "cancel_agent_session",
                entityType: trace.entityType,
                entityId: trace.entityId,
                summary:
                  note.trim() ||
                  `Operator membatalkan sesi agen ${trace.traceCode} tanpa mengeksekusi aksi`,
                state: "REJECTED",
              },
              ...state.agentAuditLogs.map((entry) =>
                entry.id === traceId ? { ...entry, state: "REJECTED" as const } : entry,
              ),
            ],
          };
        });
      },

      decideCompanyVerification: (companyId, decision, note) => {
        const now = new Date();
        const timeLabel = now.toTimeString().slice(0, 8);
        const decidedLabel = `29 Des 2026, ${timeLabel.slice(0, 5)} WIB`;
        set((state) => {
          const target = state.companyVerifications.find((c) => c.id === companyId);
          if (!target) return state;

          const trimmedNote = note.trim();
          const nextVerifications = state.companyVerifications.map((c) =>
            c.id === companyId
              ? {
                  ...c,
                  status: decision,
                  decidedAtLabel: decidedLabel,
                  decisionNote:
                    trimmedNote ||
                    (decision === "verified"
                      ? "Seluruh pemeriksaan dasar terpenuhi dan disetujui Admin Bridge."
                      : "Pengajuan verifikasi ditolak oleh Admin Bridge."),
                }
              : c,
          );

          const syncCompanyProfile =
            state.companyProfile.id === companyId
              ? {
                  ...state.companyProfile,
                  verificationStatus:
                    decision === "verified" ? ("verified" as const) : ("unverified" as const),
                  verifiedAtLabel:
                    decision === "verified"
                      ? "Disetujui 29 Des 2026 oleh Admin Bridge"
                      : state.companyProfile.verifiedAtLabel,
                }
              : state.companyProfile;

          return {
            companyVerifications: nextVerifications,
            companyProfile: syncCompanyProfile,
            agentAuditLogs: [
              {
                id: `act_verif_${Date.now()}`,
                timestamp: now.toISOString(),
                timeLabel,
                actor: "admin_op_01",
                toolName:
                  decision === "verified"
                    ? "approve_company_verification"
                    : "reject_company_verification",
                entityType: "company",
                entityId: companyId,
                summary:
                  decision === "verified"
                    ? `Verifikasi perusahaan ${target.name} disetujui Admin${trimmedNote ? ` — ${trimmedNote}` : ""}`
                    : `Verifikasi perusahaan ${target.name} ditolak Admin — ${trimmedNote || "Dokumen tidak memenuhi syarat"}`,
                state: decision === "verified" ? "APPROVED" : "REJECTED",
              },
              ...state.agentAuditLogs,
            ],
            notifications: [
              {
                id: `notif_verif_${Date.now()}`,
                type: "company.verification_decided",
                title:
                  decision === "verified"
                    ? `Verifikasi disetujui: ${target.name}`
                    : `Verifikasi ditolak: ${target.name}`,
                body:
                  trimmedNote ||
                  (decision === "verified"
                    ? `${target.name} kini dapat mempublikasikan lowongan di Bridge.`
                    : `Keputusan penolakan telah dikirim ke ${target.corporateEmail}.`),
                createdAt: "Baru saja",
                readAt: null,
              },
              ...state.notifications,
            ],
          };
        });
      },

      markJobRiskReviewed: (jobId, actor) => {
        const now = new Date();
        set((state) => {
          const target = state.moderatedJobs.find((j) => j.jobId === jobId);
          if (!target) return state;
          return {
            moderatedJobs: state.moderatedJobs.map((j) =>
              j.jobId === jobId ? { ...j, reviewStatus: "reviewed_ok" as const } : j,
            ),
            agentAuditLogs: [
              {
                id: `act_mod_ok_${Date.now()}`,
                timestamp: now.toISOString(),
                timeLabel: now.toTimeString().slice(0, 8),
                actor,
                toolName: "JOB_RISK_REVIEWED",
                entityType: "job",
                entityId: jobId,
                summary: `Lowongan "${target.title}" (${target.companyName}) ditandai wajar setelah tinjauan admin`,
                state: "APPROVED",
              },
              ...state.agentAuditLogs,
            ],
          };
        });
      },

      closeJobByAdmin: (jobId, category, reason, actor) => {
        const now = new Date();
        const fullReason = `${category} — ${reason.trim()}`;
        set((state) => {
          const target = state.moderatedJobs.find((j) => j.jobId === jobId);
          if (!target) return state;
          return {
            moderatedJobs: state.moderatedJobs.map((j) =>
              j.jobId === jobId
                ? { ...j, reviewStatus: "closed" as const, closedReason: fullReason }
                : j,
            ),
            agentAuditLogs: [
              {
                id: `act_mod_close_${Date.now()}`,
                timestamp: now.toISOString(),
                timeLabel: now.toTimeString().slice(0, 8),
                actor,
                toolName: "JOB_CLOSED_BY_ADMIN",
                entityType: "job",
                entityId: jobId,
                summary: `Lowongan "${target.title}" (${target.companyName}) ditutup: ${fullReason}`,
                state: "REJECTED",
              },
              ...state.agentAuditLogs,
            ],
          };
        });
      },

      disableUserAccount: (userId, reason, actor) => {
        const now = new Date();
        const trimmed = reason.trim();
        set((state) => {
          const target = state.moderatedAccounts.find((u) => u.id === userId);
          if (!target) return state;
          return {
            moderatedAccounts: state.moderatedAccounts.map((u) =>
              u.id === userId
                ? { ...u, status: "disabled" as const, note: `Dinonaktifkan — ${trimmed}` }
                : u,
            ),
            agentAuditLogs: [
              {
                id: `act_usr_dis_${Date.now()}`,
                timestamp: now.toISOString(),
                timeLabel: now.toTimeString().slice(0, 8),
                actor,
                toolName: "USER_DEACTIVATED",
                entityType: "user",
                entityId: userId,
                summary: `Akun ${target.name} (${target.email}) dinonaktifkan: ${trimmed}`,
                state: "REJECTED",
              },
              ...state.agentAuditLogs,
            ],
          };
        });
      },

      enableUserAccount: (userId, note, actor) => {
        const now = new Date();
        const trimmed = note.trim() || "Akun dipulihkan setelah peninjauan admin.";
        set((state) => {
          const target = state.moderatedAccounts.find((u) => u.id === userId);
          if (!target) return state;
          return {
            moderatedAccounts: state.moderatedAccounts.map((u) =>
              u.id === userId
                ? { ...u, status: "active" as const, note: `Dipulihkan — ${trimmed}` }
                : u,
            ),
            agentAuditLogs: [
              {
                id: `act_usr_en_${Date.now()}`,
                timestamp: now.toISOString(),
                timeLabel: now.toTimeString().slice(0, 8),
                actor,
                toolName: "USER_REACTIVATED",
                entityType: "user",
                entityId: userId,
                summary: `Akun ${target.name} (${target.email}) diaktifkan kembali: ${trimmed}`,
                state: "APPROVED",
              },
              ...state.agentAuditLogs,
            ],
          };
        });
      },

      createCatalogSkill: (input, actor) => {
        const now = new Date();
        const cleanName = input.name.trim();
        const newId = `sk_cat_${Date.now()}`;
        set((state) => ({
          catalogSkills: [
            {
              id: newId,
              name: cleanName,
              category: input.category,
              active: true,
              updatedLabel: "30 Des 2026",
            },
            ...state.catalogSkills,
          ],
          agentAuditLogs: [
            {
              id: `act_sk_add_${Date.now()}`,
              timestamp: now.toISOString(),
              timeLabel: now.toTimeString().slice(0, 8),
              actor,
              toolName: "SKILL_CREATED",
              entityType: "skill",
              entityId: newId,
              summary: `Skill "${cleanName}" (${input.category}) ditambahkan ke katalog terstandar`,
              state: "APPROVED",
            },
            ...state.agentAuditLogs,
          ],
        }));
      },

      updateCatalogSkill: (skillId, input, actor) => {
        const now = new Date();
        const cleanName = input.name.trim();
        set((state) => ({
          catalogSkills: state.catalogSkills.map((s) =>
            s.id === skillId
              ? {
                  ...s,
                  name: cleanName,
                  category: input.category,
                  active: input.active,
                  updatedLabel: "30 Des 2026",
                }
              : s,
          ),
          agentAuditLogs: [
            {
              id: `act_sk_upd_${Date.now()}`,
              timestamp: now.toISOString(),
              timeLabel: now.toTimeString().slice(0, 8),
              actor,
              toolName: "SKILL_UPDATED",
              entityType: "skill",
              entityId: skillId,
              summary: `Skill "${cleanName}" diperbarui (${input.category}, status: ${input.active ? "Aktif" : "Nonaktif"})`,
              state: "EDIT_AND_APPROVED",
            },
            ...state.agentAuditLogs,
          ],
        }));
      },

      updateCvData: (partial) =>
        set((state) => ({
          cvData: { ...state.cvData, ...partial },
          candidate: {
            ...state.candidate,
            name:
              partial.fullName && partial.fullName.trim().length > 0
                ? partial.fullName
                : state.candidate.name,
            cvFileName: partial.fileName ?? state.candidate.cvFileName,
          },
        })),

      startManualCvDraft: (mode) =>
        set((state) => {
          const isBlank = mode === "blank";
          const [eduDegreeFromProfile, eduInstFromProfile] = state.candidate.education
            .split("—")
            .map((s) => s.trim());

          const nextCv: MockCvData = isBlank
            ? {
                id: `cv_manual_${Date.now()}`,
                fileName: "Draf CV Manual (Tanpa Berkas)",
                parseStatus: "success",
                fullName: "",
                headline: "",
                email: "",
                phone: "",
                location: "",
                linkedin: "",
                summary: "",
                internshipRole: "",
                internshipPeriod: "",
                internshipBullet1: "",
                internshipBullet2Claim: "",
                internshipBullet2Suffix: "",
                experiences: [],
                certifications: [],
                projectTitle: "",
                projectPeriod: "",
                projectDescription: "",
                projectProofLink: "",
                certificationTitle: "",
                certificationIssuer: "",
                educationTitle: "",
                educationInstitution: "",
                educationDegree: "",
                educationPeriod: "",
                gpa: null,
                skills: [],
                cvSyncedAt: null,
                isManualBlankDraft: true,
              }
            : {
                ...state.cvData,
                id: `cv_manual_${Date.now()}`,
                fileName: "Draf CV Manual (Dari Profil)",
                parseStatus: "success",
                fullName: state.candidate.name,
                headline: state.candidate.headline,
                email: state.candidate.email,
                location: state.candidate.location,
                educationTitle: state.candidate.education,
                educationDegree: eduDegreeFromProfile || state.cvData.educationDegree,
                educationInstitution: eduInstFromProfile || state.cvData.educationInstitution,
                experiences:
                  state.cvData.experiences && state.cvData.experiences.length > 0
                    ? state.cvData.experiences
                    : INITIAL_CV_DATA.experiences,
                certifications:
                  state.cvData.certifications && state.cvData.certifications.length > 0
                    ? state.cvData.certifications
                    : INITIAL_CV_DATA.certifications,
                isManualBlankDraft: true,
                cvSyncedAt: null,
              };

          const hasManualDoc = state.cvDocuments.some((d) => d.id === "cv_draft_02");
          const nextDocs: MockCvDocument[] = hasManualDoc
            ? state.cvDocuments.map((d) =>
                d.id === "cv_draft_02"
                  ? {
                      ...d,
                      fileName: nextCv.fileName,
                      updatedLabel: "Diperbarui baru saja",
                    }
                  : d,
              )
            : [
                ...state.cvDocuments,
                {
                  id: "cv_draft_02",
                  fileName: nextCv.fileName,
                  status: "draft",
                  updatedLabel: "Diperbarui baru saja",
                  protectedByActiveApps: false,
                },
              ];

          return {
            cvData: nextCv,
            cvDocuments: nextDocs,
            cvClaims: isBlank ? [] : state.cvClaims.length > 0 ? state.cvClaims : INITIAL_CV_CLAIMS,
            emptyFields: isBlank
              ? MANUAL_EMPTY_FIELDS.map((f) => ({ ...f }))
              : state.emptyFields.length > 0
                ? state.emptyFields
                : INITIAL_EMPTY_FIELDS.map((f) => ({ ...f })),
          };
        }),

      setCvSynced: (timestamp) =>
        set((state) => ({
          cvData: { ...state.cvData, cvSyncedAt: timestamp },
          agentAuditLogs: [
            {
              id: `act_sync_${Date.now()}`,
              timestamp,
              actor: state.candidate.id,
              toolName: "approve_cv_extraction",
              entityId: state.cvData.id,
              summary: `Data ekstraksi ${state.cvData.fileName} disetujui dan disinkronkan ke profil`,
              state: "APPROVED",
            },
            ...state.agentAuditLogs,
          ],
        })),

      toggleIgnoreClaim: (claimId, ignored) =>
        set((state) => ({
          cvClaims: state.cvClaims.map((c) => (c.id === claimId ? { ...c, ignored } : c)),
        })),

      addProofLinkClaim: (title, url) =>
        set((state) => ({
          cvClaims: [
            ...state.cvClaims,
            {
              id: `clm_proof_${Date.now()}`,
              cv_id: state.cvData.id,
              claim_type: "experience",
              text: title,
              quote: url,
              status: "PROOF_LINK",
              source: "Tautan Bukti Tambahan",
              contextLabel: "Portofolio • Tautan Bukti",
              evidenceUrl: url,
            },
          ],
        })),

      fillEmptyField: (fieldId, value) =>
        set((state) => ({
          emptyFields: state.emptyFields.map((f) =>
            f.id === fieldId ? { ...f, value, dismissed: false } : f,
          ),
        })),

      dismissEmptyField: (fieldId) =>
        set((state) => ({
          emptyFields: state.emptyFields.map((f) =>
            f.id === fieldId ? { ...f, dismissed: true } : f,
          ),
        })),

      createAndApproveEvidenceRequest: ({
        claimId,
        referenceLabel,
        referenceName,
        referenceEmail,
        message,
      }) => {
        const state = get();
        const claim = state.cvClaims.find((c) => c.id === claimId);
        const token = `ev_${Math.random().toString(36).slice(2, 10)}`;
        const now = new Date();
        const expires = new Date(now.getTime() + 7 * 86_400_000);

        const req: MockEvidenceRequest = {
          id: `evr_${Date.now()}`,
          token,
          claimId,
          requesterName: state.cvData.fullName,
          referenceLabel,
          referenceName,
          referenceEmail,
          claimQuote:
            claim?.quote ??
            "Meningkatkan konversi checkout sebesar 40% pada proyek magang e-commerce TokoKita.",
          message,
          status: "sent",
          expiresAt: expires.toISOString(),
          sentAt: now.toISOString(),
        };

        set((prev) => ({
          evidenceRequests: { ...prev.evidenceRequests, [token]: req },
          cvClaims: prev.cvClaims.map((c) =>
            c.id === claimId
              ? { ...c, ignored: false, evidenceToken: token, verificationNote: undefined }
              : c,
          ),
          agentAuditLogs: [
            {
              id: `act_ev_${Date.now()}`,
              timestamp: now.toISOString(),
              actor: prev.candidate.id,
              toolName: "approve_evidence_request",
              entityId: claimId,
              summary: `Permintaan bukti disetujui & dikirim ke ${referenceEmail} (tautan 7 hari)`,
              state: "APPROVED",
            },
            ...prev.agentAuditLogs,
          ],
        }));

        return req;
      },

      respondEvidenceRequest: (token, decision, note) => {
        const existing = get().evidenceRequests[token];
        if (!existing || existing.status !== "sent") return null;

        const nowIso = new Date().toISOString();
        const nextStatus: EvidenceStatus = decision === "DECLINED" ? "declined" : "responded";
        const updated: MockEvidenceRequest = {
          ...existing,
          status: nextStatus,
          decision,
          responseNote: note?.trim() || undefined,
          respondedAt: nowIso,
        };

        set((prev) => ({
          evidenceRequests: { ...prev.evidenceRequests, [token]: updated },
          cvClaims: prev.cvClaims.map((c) => {
            if (c.id !== existing.claimId) return c;
            if (decision === "VERIFIED" || decision === "CLARIFIED") {
              return {
                ...c,
                status: "VERIFIED_CREDENTIAL",
                source:
                  decision === "VERIFIED"
                    ? `Dikonfirmasi oleh ${existing.referenceName}`
                    : `Dikonfirmasi dengan catatan oleh ${existing.referenceName}`,
                verificationNote: note?.trim() || undefined,
              };
            }
            return {
              ...c,
              status: "UNVERIFIED_CLAIM",
              verificationNote:
                note?.trim() ||
                `${existing.referenceName} memilih tidak mengonfirmasi klaim ini.`,
            };
          }),
          agentAuditLogs: [
            {
              id: `act_ev_resp_${Date.now()}`,
              timestamp: nowIso,
              actor: existing.referenceEmail,
              toolName: "public_evidence_response",
              entityId: existing.claimId,
              summary:
                decision === "DECLINED"
                  ? `Referensi (${existing.referenceName}) menolak mengonfirmasi klaim`
                  : `Referensi (${existing.referenceName}) mengonfirmasi klaim (${decision})`,
              state: decision === "DECLINED" ? "REJECTED" : "APPROVED",
            },
            ...prev.agentAuditLogs,
          ],
        }));

        return updated;
      },

      resetDemoCvState: () =>
        set({
          cvData: INITIAL_CV_DATA,
          cvClaims: INITIAL_CV_CLAIMS,
          emptyFields: INITIAL_EMPTY_FIELDS,
          evidenceRequests: {},
        }),
    }),
    {
      name: "bridge-mock-store-v2",
      partialize: (state) => ({
        candidate: state.candidate,
        companyProfile: state.companyProfile,
        employerJobDraft: state.employerJobDraft,
        hrCandidates: state.hrCandidates,
        adminTraces: state.adminTraces,
        companyVerifications: state.companyVerifications,
        moderatedJobs: state.moderatedJobs,
        moderatedAccounts: state.moderatedAccounts,
        catalogSkills: state.catalogSkills,
        assistantQuota: state.assistantQuota,
        seekerSkillLevels: state.seekerSkillLevels,
        isDiscoverable: state.isDiscoverable,
        cvData: state.cvData,
        cvDocuments: state.cvDocuments,
        cvClaims: state.cvClaims,
        emptyFields: state.emptyFields,
        evidenceRequests: state.evidenceRequests,
        applications: state.applications,
        savedJobIds: state.savedJobIds,
        dismissedJobIds: state.dismissedJobIds,
        agentAuditLogs: state.agentAuditLogs,
      }),
    },
  ),
);
