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

const STATUS_LABELS: Record<string, string> = {
  submitted: 'Terkirim',
  screening: 'Seleksi Berkas',
  interview: 'Wawancara',
  accepted: 'Diterima',
  rejected: 'Ditolak',
};

function statusLabel(status: string): string {
  return STATUS_LABELS[status.toLowerCase()] ?? status;
}

/**
 * Template perubahan status lamaran (FR-LAM-14, TRD-06 §5.5, TRD-14 §2).
 */
export function renderApplicationStatusChanged(
  params: Record<string, unknown>,
): RenderedTemplateContent {
  const seekerName =
    readStringParam(params, ['seekerName', 'seeker_name', 'name'], 'seekerName') || 'Pengguna';
  const jobTitle = readStringParam(
    params,
    ['jobTitle', 'job_title', 'positionTitle'],
    'jobTitle',
    { required: true },
  );
  const companyName = readStringParam(params, ['companyName', 'company_name'], 'companyName');
  const previousStatus = readStringParam(
    params,
    ['previousStatus', 'previous_status', 'statusFrom', 'status_from'],
    'previousStatus',
  );
  const newStatus = readStringParam(
    params,
    ['newStatus', 'new_status', 'statusTo', 'status_to', 'status'],
    'newStatus',
    { required: true },
  );
  const note = readStringParam(params, ['note', 'reason', 'message'], 'note');
  const applicationUrl = readHttpUrl(
    params,
    ['applicationUrl', 'application_url'],
    'applicationUrl',
  );

  const newLabel = statusLabel(newStatus);
  const previousLabel = previousStatus ? statusLabel(previousStatus) : undefined;
  const context = companyName ? `${jobTitle} di ${companyName}` : jobTitle;

  const subject = sanitizeSubject(`Pembaruan Status Lamaran: ${newLabel} — ${jobTitle}`);
  const intro = `Halo ${seekerName}, ada pembaruan status lamaran Anda untuk posisi ${context}.`;
  const statusLine = previousLabel
    ? `Status lamaran berubah dari ${previousLabel} menjadi ${newLabel}.`
    : `Status lamaran Anda saat ini: ${newLabel}.`;
  const noteLine = note ? `Catatan: ${note}` : undefined;
  const next = 'Buka akun Bridge Anda untuk melihat detail terbaru lamaran Anda.';

  const html = wrapEmailHtml(
    subject,
    [
      renderHeading('Pembaruan Status Lamaran'),
      renderParagraph(`Halo ${seekerName},`),
      renderParagraph(intro),
      renderParagraph(statusLine),
      noteLine ? renderParagraph(noteLine) : '',
      renderParagraph(next),
      applicationUrl ? renderCta(applicationUrl, 'Lihat Detail Lamaran') : '',
    ]
      .filter((part) => part.length > 0)
      .join(''),
  );

  const text = joinText([
    `Halo ${seekerName},`,
    intro,
    statusLine,
    noteLine,
    next,
    applicationUrl ? `Lihat detail lamaran: ${applicationUrl}` : undefined,
  ]);

  return {
    subject,
    html,
    text,
    summary: `Status lamaran berubah menjadi ${newLabel}.`,
  };
}
