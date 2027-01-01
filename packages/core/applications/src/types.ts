import type { AuditRecorder } from '@bridge/core/audit';
import type { TaskQueuePort } from '@bridge/shared';

export const APPLICATION_STATUSES = [
  'submitted',
  'screening',
  'interview',
  'accepted',
  'rejected',
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const DRAFT_STATUSES = ['pending_review', 'approved', 'discarded'] as const;

export type DraftStatus = (typeof DRAFT_STATUSES)[number];

export const CLAIM_STATUSES = [
  'VERIFIED_CREDENTIAL',
  'PROOF_LINK',
  'UNVERIFIED_CLAIM',
] as const;

export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export type DraftDiffOp = '+' | '~' | '-';

export interface PaginationQuery {
  page: number;
  limit: number;
}

export interface ApplicationActionContext {
  requestId?: string;
  role?: string;
}

export interface ApplicationJobRecord {
  id: string;
  title: string;
  companyId: string;
  companyName: string;
  companyOwnerUserId: string;
  status: string;
}

export interface SeekerIdentityRecord {
  seekerId: string;
  userId: string;
  email: string;
  fullName: string;
}

export interface ProfileEducationFact {
  institution: string;
  degree: string | null;
  major: string | null;
  startDate: Date | string | null;
  endDate: Date | string | null;
}

export interface ProfileExperienceFact {
  companyName: string;
  position: string;
  description: string | null;
  startDate: Date | string | null;
  endDate: Date | string | null;
}

export interface ProfileCertificationFact {
  name: string;
  issuer: string | null;
  issuedDate: Date | string | null;
  expiryDate: Date | string | null;
}

export interface ProfileSkillFact {
  name: string;
  level: number | null;
  years: number | null;
}

export interface ApplicationProfileRecord {
  id: string;
  userId: string;
  fullName: string;
  phone: string | null;
  location: string | null;
  headline: string | null;
  preferredJobType: string | null;
  expectedSalary: number | null;
  educations: ProfileEducationFact[];
  experiences: ProfileExperienceFact[];
  skills: ProfileSkillFact[];
  certifications: ProfileCertificationFact[];
}

export interface ApplicationCvRecord {
  id: string;
  seekerId: string;
  source: string;
  parseStatus: string;
  fileUrl: string | null;
  fileName: string | null;
  parsedData: unknown | null;
  deletedAt: Date | null;
  createdAt: Date;
}

export interface CvClaimRecord {
  id: string;
  cvId: string;
  claimType: string;
  claimText: string;
  status: ClaimStatus | string;
  proofUrl: string | null;
  verifiedAt: Date | null;
  createdAt: Date;
}

export interface ApplicationRecord {
  id: string;
  jobId: string;
  seekerId: string;
  cvId: string;
  coverLetter: string | null;
  expectedSalary: number | null;
  status: ApplicationStatus;
  appliedAt: Date;
}

export interface ApplicationHistoryRecord {
  id: string;
  applicationId: string;
  status: ApplicationStatus;
  changedBy: string | null;
  note: string | null;
  changedAt: Date;
}

export interface ApplicationWithRelations {
  application: ApplicationRecord;
  job: ApplicationJobRecord;
  seeker: SeekerIdentityRecord;
  history: ApplicationHistoryRecord[];
}

export interface ApplicationListRecord {
  application: ApplicationRecord;
  jobTitle: string;
  companyName: string;
  location: string | null;
  cvFileName: string | null;
  fitScore: number | null;
  history: ApplicationHistoryRecord[];
}

export interface ApplicantMatchResultRecord {
  jobId: string;
  seekerId: string;
  totalScore: number;
  coverage: number;
  mandatoryStatus: 'all_met' | 'not_met' | 'unknown';
  summary: string | null;
  modelVersion: string;
  computedAt: Date;
}

export interface ApplicantSeekerProfileRecord {
  id: string;
  fullName: string;
  headline: string | null;
  location: string | null;
  preferredJobType: string | null;
  expectedSalary: number | null;
}

export interface ApplicantListRecord {
  application: ApplicationRecord;
  seeker: ApplicantSeekerProfileRecord;
  matchResult: ApplicantMatchResultRecord | null;
  claims: CvClaimRecord[];
  cvFileKey: string | null;
}

export interface DraftFieldValue {
  value: unknown;
  source: string;
  held_claims: string[];
  [key: string]: unknown;
}

export type ApplicationDraftContent = Record<string, DraftFieldValue>;

export interface DraftDiffEntry {
  field: string;
  op: DraftDiffOp;
  before?: unknown;
  after?: unknown;
  source?: string | null;
  held_claim_ids: string[];
  held?: boolean;
  accepted?: boolean;
  [key: string]: unknown;
}

export interface ApplicationDraftRecord {
  id: string;
  jobId: string;
  seekerId: string;
  cvId: string;
  content: ApplicationDraftContent;
  diff: DraftDiffEntry[];
  status: DraftStatus;
  createdAt: Date;
  approvedAt: Date | null;
}

export interface CreateApplicationInput {
  jobId: string;
  seekerId: string;
  cvId: string;
  coverLetter: string | null;
  expectedSalary: number | null;
  appliedAt: Date;
}

export interface UpdateApplicationStatusInput {
  applicationId: string;
  status: ApplicationStatus;
  changedBy: string;
  note: string | null;
  changedAt: Date;
}

export interface CreateApplicationDraftInput {
  jobId: string;
  seekerId: string;
  cvId: string;
  content: ApplicationDraftContent;
  diff: DraftDiffEntry[];
  createdAt: Date;
}

export interface UpdateApplicationDraftInput {
  content: ApplicationDraftContent;
  diff: DraftDiffEntry[];
  status: DraftStatus;
  approvedAt: Date | null;
}

export interface ApplicationsRepository {
  findJobById(jobId: string): Promise<ApplicationJobRecord | null>;
  findSeekerIdentityByUserId(userId: string): Promise<SeekerIdentityRecord | null>;
  findSeekerProfileById(seekerId: string): Promise<ApplicationProfileRecord | null>;
  findCvById(cvId: string): Promise<ApplicationCvRecord | null>;
  listCvsBySeekerId(seekerId: string): Promise<ApplicationCvRecord[]>;
  listCvClaimsByCvId(cvId: string): Promise<CvClaimRecord[]>;
  findApplicationByJobAndSeeker(
    jobId: string,
    seekerId: string,
  ): Promise<ApplicationRecord | null>;
  createApplicationWithHistory(input: CreateApplicationInput): Promise<ApplicationRecord>;
  findApplicationById(id: string): Promise<ApplicationWithRelations | null>;
  listApplicationsBySeeker(
    seekerId: string,
    query: PaginationQuery,
  ): Promise<{ data: ApplicationListRecord[]; total: number }>;
  updateApplicationStatus(
    input: UpdateApplicationStatusInput,
  ): Promise<ApplicationWithRelations>;
  listJobApplicants(
    jobId: string,
    query: PaginationQuery,
  ): Promise<{ data: ApplicantListRecord[]; total: number }>;
  createApplicationDraft(input: CreateApplicationDraftInput): Promise<ApplicationDraftRecord>;
  findApplicationDraftById(id: string): Promise<ApplicationDraftRecord | null>;
  updateApplicationDraft(
    id: string,
    input: UpdateApplicationDraftInput,
  ): Promise<ApplicationDraftRecord>;
}

export interface ApplicationSubmittedNotification {
  userId: string;
  applicationId: string;
  jobId?: string;
  companyId?: string;
  seekerName?: string;
  jobTitle: string;
  companyName?: string;
  status?: string;
  reason?: string;
  requestId?: string;
  recipientEmail?: string;
  recipientName?: string;
  idempotencyKey?: string;
  applicationUrl?: string;
}

export interface ApplicationStatusChangedNotification {
  userId: string;
  applicationId: string;
  jobId?: string;
  seekerName?: string;
  jobTitle: string;
  companyName?: string;
  previousStatus?: string;
  newStatus: string;
  note?: string;
  requestId?: string;
  recipientEmail?: string;
  recipientName?: string;
  idempotencyKey?: string;
  applicationUrl?: string;
}

export interface ApplicationNotifier {
  applicationSubmitted(input: ApplicationSubmittedNotification): Promise<void>;
  applicationStatusChanged(input: ApplicationStatusChangedNotification): Promise<void>;
}

export interface CvSignedUrl {
  url: string;
  expires_at: string;
}

export type CvFileSigner = (fileKey: string) => Promise<CvSignedUrl | null>;

export interface ApplicationsServiceConfig {
  repository: ApplicationsRepository;
  taskQueue?: TaskQueuePort;
  audit?: AuditRecorder;
  notifier?: ApplicationNotifier;
  signCvFile?: CvFileSigner;
  frontendUrl?: string;
  now?: () => Date;
}

export interface TaskAcceptedResponse {
  task_id: string;
}

export interface ApplicationResponse {
  id: string;
  job_id: string;
  seeker_id: string;
  cv_id: string;
  cover_letter: string | null;
  expected_salary: number | null;
  status: ApplicationStatus;
  applied_at: string;
}

export interface ApplicationHistoryResponse {
  id: string;
  application_id: string;
  status: ApplicationStatus;
  changed_by: string | null;
  note: string | null;
  changed_at: string;
}

export interface ApplicationDetailResponse extends ApplicationResponse {
  history: ApplicationHistoryResponse[];
  follow_up_suggestions: string[];
}

export interface ApplicationListItemResponse extends ApplicationResponse {
  job_title: string;
  company_name: string;
  location: string | null;
  cv_file_name: string | null;
  fit_score: number | null;
  history: ApplicationHistoryResponse[];
}

export interface ApplicationListResponse {
  data: ApplicationListItemResponse[];
  meta: {
    page: number;
    limit: number;
    total: number;
  };
}

export interface CvClaimResponse {
  id: string;
  cv_id: string;
  claim_type: string;
  claim_text: string;
  status: string;
  proof_url: string | null;
  verified_at: string | null;
  created_at: string;
}

export interface ApplicantMatchResultResponse {
  job_id: string;
  seeker_id: string;
  total_score: number;
  coverage: number;
  mandatory_status: 'all_met' | 'not_met' | 'unknown';
  summary: string | null;
  model_version: string;
  computed_at: string;
}

export interface ApplicantSeekerSummaryResponse {
  id: string;
  full_name: string;
  headline: string | null;
  location: string | null;
  preferred_job_type: string | null;
  expected_salary: number | null;
}

export interface ApplicantItemResponse {
  application: ApplicationResponse;
  seeker_summary: ApplicantSeekerSummaryResponse | null;
  match_result: ApplicantMatchResultResponse | null;
  claims: CvClaimResponse[];
  cv_signed_url?: string | null;
  cv_url_expires_at?: string | null;
}

export interface ApplicantListResponse {
  data: ApplicantItemResponse[];
  meta: {
    page: number;
    limit: number;
    total: number;
  };
}

export interface ApplicationDraftResponse {
  id: string;
  job_id: string;
  seeker_id: string;
  cv_id: string;
  content: Record<string, DraftFieldValue>;
  diff: DraftDiffEntry[];
  held_claims: CvClaimResponse[];
  status: DraftStatus;
  created_at: string;
  approved_at: string | null;
}

export interface ApplicationsService {
  requestCoverLetter(
    userId: string,
    jobId: string,
    input: { cv_id?: string | null },
    context?: ApplicationActionContext,
  ): Promise<TaskAcceptedResponse>;
  createDraft(
    userId: string,
    jobId: string,
    input: { cv_id: string },
  ): Promise<ApplicationDraftResponse>;
  updateDraft(
    userId: string,
    draftId: string,
    input: import('./schemas.js').DraftUpdateRequest,
  ): Promise<ApplicationDraftResponse>;
  submitApplication(
    userId: string,
    jobId: string,
    input: import('./schemas.js').SubmitApplicationRequest,
    context?: ApplicationActionContext,
  ): Promise<ApplicationResponse>;
  listMyApplications(
    userId: string,
    query: PaginationQuery,
  ): Promise<ApplicationListResponse>;
  getMyApplicationDetail(
    userId: string,
    applicationId: string,
  ): Promise<ApplicationDetailResponse>;
  listJobApplicants(
    userId: string,
    jobId: string,
    query: PaginationQuery,
  ): Promise<ApplicantListResponse>;
  updateApplicationStatus(
    userId: string,
    applicationId: string,
    input: import('./schemas.js').UpdateApplicationStatusRequest,
    context?: ApplicationActionContext,
  ): Promise<ApplicationDetailResponse>;
}

export const DEFAULT_FOLLOW_UP_SUGGESTIONS: Readonly<
  Record<ApplicationStatus, readonly string[]>
> = Object.freeze({
  submitted: Object.freeze([
    'Pantau notifikasi email dan in-app untuk pembaruan status lamaran.',
    'Siapkan dokumen pendukung bila masuk tahap seleksi berikutnya.',
  ]),
  screening: Object.freeze([
    'Pastikan profil dan CV Anda tetap mutakhir.',
    'Pantau jadwal wawancara yang mungkin dikirim oleh tim rekrutmen.',
  ]),
  interview: Object.freeze([
    'Siapkan latihan wawancara dan contoh proyek relevan.',
    'Pelajari kembali lowongan dan indikator penilaian utamanya.',
  ]),
  accepted: Object.freeze([
    'Tunggu instruksi penawaran resmi dan proses onboarding dari tim rekrutmen.',
    'Siapkan dokumen administrasi yang diperlukan.',
  ]),
  rejected: Object.freeze([
    'Tingkatkan skill gap untuk lowongan serupa dan lakukan analisis keterampilan.',
    'Perbarui CV dan portofolio sebelum melamar posisi berikutnya.',
  ]),
});

export const ALLOWED_STATUS_TRANSITIONS: Readonly<
  Record<ApplicationStatus, readonly ApplicationStatus[]>
> = {
  submitted: ['screening', 'rejected'],
  screening: ['interview', 'rejected'],
  interview: ['accepted', 'rejected'],
  accepted: [],
  rejected: [],
};

export function getFollowUpSuggestions(status: ApplicationStatus): string[] {
  return [...DEFAULT_FOLLOW_UP_SUGGESTIONS[status]];
}

export type { AuditRecorder, TaskQueuePort };
