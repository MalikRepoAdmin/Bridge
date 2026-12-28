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
 * Template konfirmasi kata sandi berhasil diubah (FR-AUT-14, TRD-01 §5.4).
 * Tidak memuat token, tautan reset, atau kata sandi.
 */
export function renderPasswordResetConfirmation(
  params: Record<string, unknown>,
): RenderedTemplateContent {
  const name = readStringParam(params, ['name', 'fullName', 'full_name'], 'name') || 'Pengguna';
  const subject = sanitizeSubject('Kata Sandi Akun Bridge Berhasil Diubah');

  const intro = `Halo ${name}, kata sandi akun Bridge Anda telah berhasil diperbarui.`;
  const sessionInfo =
    'Demi keamanan, seluruh sesi refresh token lama telah dicabut. Silakan masuk kembali menggunakan kata sandi baru Anda.';
  const warning =
    'Jika Anda tidak merasa melakukan perubahan ini, segera minta tautan atur ulang kata sandi baru dan hubungi administrator Bridge.';

  const html = wrapEmailHtml(
    subject,
    [
      renderHeading('Kata Sandi Berhasil Diubah'),
      renderParagraph(`Halo ${name},`),
      renderParagraph(intro),
      renderParagraph(sessionInfo),
      renderParagraph(warning),
    ].join(''),
  );

  const text = joinText([`Halo ${name},`, intro, sessionInfo, warning]);

  return {
    subject,
    html,
    text,
    summary: 'Konfirmasi kata sandi akun Bridge berhasil diubah.',
  };
}
