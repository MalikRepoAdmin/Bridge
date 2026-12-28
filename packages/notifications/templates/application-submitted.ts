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
 * Template konfirmasi lamaran terkirim / tidak dapat diproses (FR-LAM-05, TRD-14 §2).
 */
export function renderApplicationSubmitted(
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
  const applicationUrl = readHttpUrl(
    params,
    ['applicationUrl', 'application_url'],
    'applicationUrl',
  );
  const status = readStringParam(params, ['status'], 'status').toLowerCase();
  const rejectedReason = readStringParam(
    params,
    ['rejectedReason', 'rejected_reason', 'reason'],
    'rejectedReason',
  );
  const rejected = status === 'rejected' || rejectedReason.length > 0;
  const context = companyName ? `${jobTitle} di ${companyName}` : jobTitle;

  const subject = sanitizeSubject(
    rejected
      ? `Lamaran untuk ${jobTitle} Tidak Dapat Diproses`
      : `Konfirmasi Lamaran Terkirim — ${jobTitle}`,
  );

  const intro = rejected
    ? `Halo ${seekerName}, mohon maaf lamaran Anda untuk posisi ${context} tidak dapat diproses.`
    : `Halo ${seekerName}, lamaran Anda untuk posisi ${context} telah berhasil dikirim.`;
  const reasonLine = rejected && rejectedReason ? `Alasan: ${rejectedReason}` : undefined;
  const next = rejected
    ? 'Silakan periksa kembali persyaratan lowongan atau telusuri peluang lain di Bridge.'
    : 'Tim rekrutmen akan meninjau lamaran Anda. Anda dapat memantau status lamaran melalui akun Bridge Anda.';

  const html = wrapEmailHtml(
    subject,
    [
      renderHeading(rejected ? 'Lamaran Tidak Dapat Diproses' : 'Lamaran Berhasil Dikirim'),
      renderParagraph(`Halo ${seekerName},`),
      renderParagraph(intro),
      reasonLine ? renderParagraph(reasonLine) : '',
      renderParagraph(next),
      applicationUrl ? renderCta(applicationUrl, 'Lihat Lamaran') : '',
    ]
      .filter((part) => part.length > 0)
      .join(''),
  );

  const text = joinText([
    `Halo ${seekerName},`,
    intro,
    reasonLine,
    next,
    applicationUrl ? `Lihat lamaran: ${applicationUrl}` : undefined,
  ]);

  return {
    subject,
    html,
    text,
    summary: rejected
      ? 'Konfirmasi lamaran tidak dapat diproses.'
      : 'Konfirmasi pengiriman lamaran terkirim.',
  };
}
