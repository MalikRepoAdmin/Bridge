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
 * Template pemberitahuan lowongan ditutup oleh admin (FR-ADM-02, TRD-09 §3.2, TRD-14 §2).
 */
export function renderAdminJobClosed(
  params: Record<string, unknown>,
): RenderedTemplateContent {
  const jobTitle = readStringParam(
    params,
    ['jobTitle', 'job_title', 'positionTitle'],
    'jobTitle',
    { required: true },
  );
  const companyName = readStringParam(params, ['companyName', 'company_name'], 'companyName');
  const reason = readStringParam(params, ['reason'], 'reason');
  const dashboardUrl = readHttpUrl(
    params,
    ['dashboardUrl', 'dashboard_url', 'jobsUrl', 'jobs_url'],
    'dashboardUrl',
  );
  const context = companyName ? `${jobTitle} di ${companyName}` : jobTitle;
  const subject = sanitizeSubject(`Lowongan ${jobTitle} Ditutup oleh Administrator`);
  const intro = `Lowongan ${context} telah ditutup oleh administrator Bridge.`;
  const reasonLine = reason ? `Alasan: ${reason}` : undefined;
  const next = 'Lowongan ini tidak lagi menerima lamaran baru.';

  const html = wrapEmailHtml(
    subject,
    [
      renderHeading('Lowongan Ditutup oleh Administrator'),
      renderParagraph(intro),
      reasonLine ? renderParagraph(reasonLine) : '',
      renderParagraph(next),
      dashboardUrl ? renderCta(dashboardUrl, 'Buka Dasbor Perusahaan') : '',
    ]
      .filter((part) => part.length > 0)
      .join(''),
  );

  const text = joinText([
    intro,
    reasonLine,
    next,
    dashboardUrl ? `Dasbor perusahaan: ${dashboardUrl}` : undefined,
  ]);

  return {
    subject,
    html,
    text,
    summary: 'Lowongan ditutup oleh administrator.',
  };
}
