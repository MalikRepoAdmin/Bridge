import {
  joinText,
  readStringParam,
  renderHeading,
  renderParagraph,
  sanitizeSubject,
  wrapEmailHtml,
} from './layout.js';
import type { RenderedTemplateContent } from './types.js';

/**
 * Template konfirmasi penghapusan akun (FR-AUT-15, TRD-14 §2).
 * Tidak memuat data sensitif atau token.
 */
export function renderAccountDeletion(
  params: Record<string, unknown>,
): RenderedTemplateContent {
  const name = readStringParam(params, ['name', 'fullName', 'full_name'], 'name') || 'Pengguna';
  const subject = sanitizeSubject('Akun Bridge Anda Telah Dihapus');

  const intro = `Halo ${name}, akun Bridge Anda telah berhasil dihapus.`;
  const detail =
    'Anda tidak akan dapat mengakses akun ini lagi. Data pribadi telah diproses sesuai kebijakan retensi Bridge.';
  const help =
    'Jika Anda tidak merasa melakukan tindakan ini, segera hubungi administrator Bridge.';

  const html = wrapEmailHtml(
    subject,
    [
      renderHeading('Akun Bridge Telah Dihapus'),
      renderParagraph(`Halo ${name},`),
      renderParagraph(intro),
      renderParagraph(detail),
      renderParagraph(help),
    ].join(''),
  );

  const text = joinText([`Halo ${name},`, intro, detail, help]);

  return {
    subject,
    html,
    text,
    summary: 'Konfirmasi penghapusan akun Bridge.',
  };
}
