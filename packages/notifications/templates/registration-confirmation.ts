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

const ROLE_LABELS: Record<string, string> = {
  seeker: 'Pencari Kerja',
  employer: 'Perusahaan / HR',
  admin: 'Admin',
};

/**
 * Template konfirmasi registrasi berhasil (FR-AUT-06, TRD-14 §2).
 */
export function renderRegistrationConfirmation(
  params: Record<string, unknown>,
): RenderedTemplateContent {
  const name = readStringParam(params, ['name', 'fullName', 'full_name'], 'name') || 'Pengguna';
  const roleRaw = readStringParam(params, ['role'], 'role');
  const roleLabel = roleRaw ? (ROLE_LABELS[roleRaw.toLowerCase()] ?? roleRaw) : '';
  const loginUrl = readHttpUrl(params, ['loginUrl', 'login_url'], 'loginUrl');

  const subject = sanitizeSubject('Selamat datang di Bridge — Konfirmasi Pendaftaran');
  const roleSentence = roleLabel ? ` sebagai ${roleLabel}` : '';
  const intro = `Halo ${name}, terima kasih telah mendaftar di Bridge. Akun Anda${roleSentence} berhasil dibuat.`;
  const next =
    'Anda dapat langsung masuk menggunakan alamat email dan kata sandi yang Anda daftarkan.';
  const security =
    'Demi keamanan, jangan bagikan kata sandi atau tautan sensitif Anda kepada siapa pun.';

  const html = wrapEmailHtml(
    subject,
    [
      renderHeading('Pendaftaran Berhasil'),
      renderParagraph(`Halo ${name},`),
      renderParagraph(intro),
      renderParagraph(next),
      loginUrl ? renderCta(loginUrl, 'Masuk ke Bridge') : '',
      renderParagraph(security),
    ]
      .filter((part) => part.length > 0)
      .join(''),
  );

  const text = joinText([
    `Halo ${name},`,
    intro,
    next,
    loginUrl ? `Masuk ke Bridge: ${loginUrl}` : undefined,
    security,
  ]);

  return {
    subject,
    html,
    text,
    summary: 'Konfirmasi pendaftaran akun Bridge berhasil.',
  };
}
