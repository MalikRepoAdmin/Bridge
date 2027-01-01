export const AUDIT_ACTIONS = {
  AUTH_LOGIN: 'auth.login',
  AUTH_ACCOUNT_DELETE: 'auth.account_delete',
  AUTH_DATA_EXPORT: 'auth.data_export',
  PROFILE_VISIBILITY_CHANGED: 'profile.visibility_changed',
  PROFILE_CONSENT_UPDATED: 'profile.consent_updated',
  COMPANY_VERIFICATION_SUBMITTED: 'company.verification_submitted',
  COMPANY_VERIFICATION_DECIDED: 'company.verification_decided',
  COMPANY_LOGO_UPDATED: 'company.logo_updated',
  JOB_PUBLISHED: 'job.published',
  JOB_CLOSED: 'job.closed',
  JOB_CRITERIA_CHANGED: 'job.criteria_changed',
  APPLICATION_SUBMITTED: 'application.submitted',
  APPLICATION_STATUS_CHANGED: 'application.status_changed',
  CLAIM_PROOF_ADDED: 'claim.proof_added',
  CLAIM_EVIDENCE_REQUESTED: 'claim.evidence_requested',
  CLAIM_STATUS_CHANGED: 'claim.status_changed',
  RISK_CLARIFICATION_ADDED: 'risk.clarification_added',
  RISK_ASSESSMENT_REVIEWED: 'risk.assessment_reviewed',
  AGENT_ACTION_PROPOSED: 'agent.action_proposed',
  AGENT_ACTION_APPROVED: 'agent.action_approved',
  AGENT_ACTION_REJECTED: 'agent.action_rejected',
  AGENT_ACTION_EXECUTED: 'agent.action_executed',
  ADMIN_USER_DISABLED: 'admin.user_disabled',
  ADMIN_JOB_CLOSED: 'admin.job_closed',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export interface AuditEventDefinition {
  action: AuditAction;
  module:
    | 'auth'
    | 'profiles'
    | 'profiles/auth'
    | 'jobs'
    | 'applications'
    | 'claims'
    | 'risk'
    | 'agent'
    | 'admin';
  entity:
    | 'users'
    | 'seeker_profiles'
    | 'companies'
    | 'jobs'
    | 'applications'
    | 'cv_claims'
    | 'risk_clarifications'
    | 'job_risk_assessments'
    | 'agent_actions';
}

/**
 * Katalog event audit minimum FR-ANA-06 (TRD-08 §3.1).
 * Modul pemanggil wajib memakai action & entity yang konsisten dengan katalog ini.
 */
export const AUDIT_EVENT_CATALOG: readonly AuditEventDefinition[] = [
  { action: AUDIT_ACTIONS.AUTH_LOGIN, module: 'auth', entity: 'users' },
  { action: AUDIT_ACTIONS.AUTH_ACCOUNT_DELETE, module: 'auth', entity: 'users' },
  { action: AUDIT_ACTIONS.AUTH_DATA_EXPORT, module: 'auth', entity: 'users' },
  { action: AUDIT_ACTIONS.PROFILE_VISIBILITY_CHANGED, module: 'profiles', entity: 'seeker_profiles' },
  { action: AUDIT_ACTIONS.PROFILE_CONSENT_UPDATED, module: 'profiles/auth', entity: 'users' },
  { action: AUDIT_ACTIONS.COMPANY_VERIFICATION_SUBMITTED, module: 'profiles', entity: 'companies' },
  { action: AUDIT_ACTIONS.COMPANY_VERIFICATION_DECIDED, module: 'profiles', entity: 'companies' },
  { action: AUDIT_ACTIONS.COMPANY_LOGO_UPDATED, module: 'profiles', entity: 'companies' },
  { action: AUDIT_ACTIONS.JOB_PUBLISHED, module: 'jobs', entity: 'jobs' },
  { action: AUDIT_ACTIONS.JOB_CLOSED, module: 'jobs', entity: 'jobs' },
  { action: AUDIT_ACTIONS.JOB_CRITERIA_CHANGED, module: 'jobs', entity: 'jobs' },
  { action: AUDIT_ACTIONS.APPLICATION_SUBMITTED, module: 'applications', entity: 'applications' },
  { action: AUDIT_ACTIONS.APPLICATION_STATUS_CHANGED, module: 'applications', entity: 'applications' },
  { action: AUDIT_ACTIONS.CLAIM_PROOF_ADDED, module: 'claims', entity: 'cv_claims' },
  { action: AUDIT_ACTIONS.CLAIM_EVIDENCE_REQUESTED, module: 'claims', entity: 'cv_claims' },
  { action: AUDIT_ACTIONS.CLAIM_STATUS_CHANGED, module: 'claims', entity: 'cv_claims' },
  { action: AUDIT_ACTIONS.RISK_CLARIFICATION_ADDED, module: 'risk', entity: 'risk_clarifications' },
  { action: AUDIT_ACTIONS.RISK_ASSESSMENT_REVIEWED, module: 'risk', entity: 'job_risk_assessments' },
  { action: AUDIT_ACTIONS.AGENT_ACTION_PROPOSED, module: 'agent', entity: 'agent_actions' },
  { action: AUDIT_ACTIONS.AGENT_ACTION_APPROVED, module: 'agent', entity: 'agent_actions' },
  { action: AUDIT_ACTIONS.AGENT_ACTION_REJECTED, module: 'agent', entity: 'agent_actions' },
  { action: AUDIT_ACTIONS.AGENT_ACTION_EXECUTED, module: 'agent', entity: 'agent_actions' },
  { action: AUDIT_ACTIONS.ADMIN_USER_DISABLED, module: 'admin', entity: 'users' },
  { action: AUDIT_ACTIONS.ADMIN_JOB_CLOSED, module: 'admin', entity: 'jobs' },
];
