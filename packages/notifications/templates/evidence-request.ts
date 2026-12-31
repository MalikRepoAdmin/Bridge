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
 * Template email permintaan konfirmasi referensi (FR-CLM-04, TRD-11 §4.3,
 * TRD-14 §2). Tautan sekali pakai hanya muncul di email; ringkasan aman tidak
 * memuat token maupun PII.
 */
export function renderEvidenceRequest(
  params: Record<string, unknown>,
): RenderedTemplateContent {
  const referenceName =
    readStringParam(params, ['referenceName', 'reference_name'], 'referenceName') ||
    'Bapak/Ibu';
  const seekerName =
    readStringParam(params, ['seekerName', 'seeker_name'], 'seekerName') || 'Kandidat';
  const claimText = readStringParam(
    params,
    ['claimText', 'claim_text'],
    'claimText',
    { required: true },
  );
  const note = readStringParam(params, ['message', 'note'], 'message');
  const evidenceUrl = readHttpUrl(
    params,
    ['evidenceUrl', 'evidence_url', 'link'],
    'evidenceUrl',
    true,
  ) as string;
  const expiresAt = readStringParam(params, ['expiresAt', 'expires_at'], 'expiresAt');

  const subject = sanitizeSubject(`Permintaan Konfirmasi Referensi untuk ${seekerName}`);

  const html = wrapEmailHtml(
    subject,
    [
      renderHeading('Permintaan Konfirmasi Referensi'),
      renderParagraph(`Halo ${referenceName},`),
      renderParagraph(
        `${seekerName} mencantumkan pengalaman/kualifikasi berikut pada CV Bridge:`,
      ),
      renderParagraph(`"${claimText}"`),
      note ? renderParagraph(`Pesan dari kandidat: ${note}`) : '',
      renderParagraph(
        'Mohon berikan konfirmasi melalui tautan sekali pakai berikut:',
      ),
      renderCta(evidenceUrl, 'Konfirmasi Referensi'),
      expiresAt
        ? renderParagraph(
            `Tautan berlaku sampai ${expiresAt} dan hanya dapat digunakan sekali.`,
          )
        : renderParagraph('Tautan hanya dapat digunakan sekali.'),
      renderParagraph(
        'Jika Anda tidak mengenali permintaan ini, abaikan email ini.',
      ),
    ]
      .filter((part) => part.length > 0)
      .join(''),
  );

  const text = joinText([
    `Halo ${referenceName},`,
    `${seekerName} mencantumkan pengalaman/kualifikasi berikut pada CV Bridge:`,
    `"${claimText}"`,
    note ? `Pesan dari kandidat: ${note}` : undefined,
    'Mohon berikan konfirmasi melalui tautan sekali pakai berikut:',
    evidenceUrl,
    expiresAt
      ? `Tautan berlaku sampai ${expiresAt} dan hanya dapat digunakan sekali.`
      : 'Tautan hanya dapat digunakan sekali.',
    'Jika Anda tidak mengenali permintaan ini, abaikan email ini.',
  ]);

  return {
    subject,
    html,
    text,
    summary: 'Permintaan konfirmasi referensi dikirim melalui tautan sekali pakai.',
  };
}
