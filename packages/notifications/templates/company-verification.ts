import { NotificationValidationError } from '../src/errors.js';
import {
  joinText,
  readHttpUrl,
  readStringParam,
  renderCta,
  renderHeading,
  renderParagraph,
  sanitizeSubject,
  wrapEmailHtml,
} from './layout.js';
import type { RenderedTemplateContent } from './types.js';

/**
 * Template hasil verifikasi perusahaan (FR-PRF-11, TRD-02 §5.4, TRD-14 §2).
 */
export function renderCompanyVerification(
  params: Record<string, unknown>,
): RenderedTemplateContent {
  const companyName = readStringParam(
    params,
    ['companyName', 'company_name'],
    'companyName',
    { required: true },
  );
  const status = readStringParam(
    params,
    ['status', 'verificationStatus', 'verification_status'],
    'status',
    { required: true },
  ).toLowerCase();

  if (status !== 'verified' && status !== 'rejected') {
    throw new NotificationValidationError(
      "Parameter 'status' harus 'verified' atau 'rejected'",
      { code: 'INVALID_TEMPLATE_PARAM' },
    );
  }

  const reason = readStringParam(params, ['reason'], 'reason');
  const dashboardUrl = readHttpUrl(params, ['dashboardUrl', 'dashboard_url'], 'dashboardUrl');
  const verified = status === 'verified';
  const statusLabel = verified ? 'disetujui' : 'ditolak';
  const subject = sanitizeSubject(
    verified
      ? `Verifikasi Perusahaan ${companyName} Disetujui`
      : `Verifikasi Perusahaan ${companyName} Ditolak`,
  );

  const intro = `Berikut adalah hasil verifikasi untuk perusahaan ${companyName}.`;
  const outcome = verified
    ? 'Selamat! Pengajuan verifikasi perusahaan Anda telah disetujui. Anda kini dapat mempublikasikan lowongan di Bridge.'
    : 'Mohon maaf, pengajuan verifikasi perusahaan Anda belum dapat disetujui.';
  const reasonLine = !verified && reason ? `Alasan: ${reason}` : undefined;
  const next = verified
    ? 'Silakan buka dasbor perusahaan untuk mulai mengelola lowongan.'
    : 'Silakan lengkapi atau perbaiki data perusahaan Anda, lalu ajukan verifikasi ulang.';

  const html = wrapEmailHtml(
    subject,
    [
      renderHeading('Hasil Verifikasi Perusahaan'),
      renderParagraph(intro),
      renderParagraph(outcome),
      reasonLine ? renderParagraph(reasonLine) : '',
      renderParagraph(next),
      dashboardUrl ? renderCta(dashboardUrl, 'Buka Dasbor Perusahaan') : '',
    ]
      .filter((part) => part.length > 0)
      .join(''),
  );

  const text = joinText([
    intro,
    outcome,
    reasonLine,
    next,
    dashboardUrl ? `Buka dasbor perusahaan: ${dashboardUrl}` : undefined,
  ]);

  return {
    subject,
    html,
    text,
    summary: `Hasil verifikasi perusahaan: ${statusLabel}.`,
  };
}
