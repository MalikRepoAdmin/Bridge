import { EMAIL_TEMPLATES, type EmailTemplate } from '@bridge/shared';
import { NotificationValidationError } from '../src/errors.js';
import { renderApplicationStatusChanged } from './application-status-changed.js';
import { renderApplicationSubmitted } from './application-submitted.js';
import { renderAccountDeletion } from './account-deletion.js';
import { renderAdminJobClosed } from './admin-job-closed.js';
import { renderCompanyVerification } from './company-verification.js';
import { renderEvidenceRequest } from './evidence-request.js';
import { renderPasswordReset } from './password-reset.js';
import { renderPasswordResetConfirmation } from './password-reset-confirmation.js';
import { renderRegistrationConfirmation } from './registration-confirmation.js';
import type { RenderedTemplateContent } from './types.js';

export type { RenderedTemplateContent } from './types.js';
export { escapeHtml, sanitizeSubject } from './layout.js';

export const EMAIL_TEMPLATE_NAMES: readonly EmailTemplate[] = EMAIL_TEMPLATES;

export function isEmailTemplate(value: string): value is EmailTemplate {
  return (EMAIL_TEMPLATES as readonly string[]).includes(value);
}

/**
 * Merender template email inti ke subjek, HTML (semua parameter dinamis di-escape),
 * teks polos, dan ringkasan aman tanpa token/PII.
 */
export function renderEmailTemplate(
  template: EmailTemplate | string,
  params: Record<string, unknown> = {},
): RenderedTemplateContent {
  if (!isEmailTemplate(template)) {
    throw new NotificationValidationError(`Template email '${String(template)}' tidak dikenal`, {
      code: 'UNKNOWN_EMAIL_TEMPLATE',
    });
  }

  switch (template) {
    case 'registration_confirmation':
      return renderRegistrationConfirmation(params);
    case 'password_reset':
      return renderPasswordReset(params);
    case 'password_reset_confirmation':
      return renderPasswordResetConfirmation(params);
    case 'company_verification':
      return renderCompanyVerification(params);
    case 'application_submitted':
      return renderApplicationSubmitted(params);
    case 'application_status_changed':
      return renderApplicationStatusChanged(params);
    case 'evidence_request':
      return renderEvidenceRequest(params);
    case 'account_deletion':
      return renderAccountDeletion(params);
    case 'admin_job_closed':
      return renderAdminJobClosed(params);
  }
}
