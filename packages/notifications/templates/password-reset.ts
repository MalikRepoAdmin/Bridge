import {
  joinText,
  readHttpUrl,
  readPositiveInt,
  readStringParam,
  renderCta,
  renderHeading,
  renderParagraph,
  sanitizeSubject,
  wrapEmailHtml,
} from './layout.js';
import type { RenderedTemplateContent } from './types.js';

/**
 * Template atur ulang kata sandi (FR-AUT-14, TRD-01 §5.4, TRD-14 §2).
 * Tautan berisi token mentah hanya dikirim ke email; tidak pernah masuk ringkasan/log.
 */
export function renderPasswordReset(params: Record<string, unknown>): RenderedTemplateContent {
  const name = readStringParam(params, ['name', 'fullName', 'full_name'], 'name') || 'Pengguna';
  const resetUrl = readHttpUrl(params, ['resetUrl', 'reset_url'], 'resetUrl', true)!;
  const expiresMinutes = readPositiveInt(
    params,
    ['expiresMinutes', 'expires_minutes'],
    'expiresMinutes',
    30,
  );

  const subject = sanitizeSubject('Atur Ulang Kata Sandi Akun Bridge');
  const intro = `Halo ${name}, kami menerima permintaan untuk mengatur ulang kata sandi akun Bridge Anda.`;
  const instruction = `Klik tombol di bawah atau buka tautan berikut untuk membuat kata sandi baru. Tautan ini berlaku selama ${expiresMinutes} menit dan hanya dapat digunakan satu kali.`;
  const warning =
    'Jika Anda tidak merasa meminta pengaturan ulang kata sandi, abaikan email ini. Kata sandi Anda saat ini tidak akan berubah.';

  const html = wrapEmailHtml(
    subject,
    [
      renderHeading('Atur Ulang Kata Sandi'),
      renderParagraph(`Halo ${name},`),
      renderParagraph(intro),
      renderParagraph(instruction),
      renderCta(resetUrl, 'Atur Ulang Kata Sandi'),
      renderParagraph(warning),
    ].join(''),
  );

  const text = joinText([
    `Halo ${name},`,
    intro,
    instruction,
    `Atur ulang kata sandi: ${resetUrl}`,
    warning,
  ]);

  return {
    subject,
    html,
    text,
    summary: 'Permintaan atur ulang kata sandi akun Bridge.',
  };
}
