import { NotificationValidationError } from '../src/errors.js';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeSubject(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

export function joinText(parts: Array<string | undefined | null>): string {
  return parts
    .map((part) => (part ?? '').trim())
    .filter((part) => part.length > 0)
    .join('\n\n');
}

export function renderHeading(text: string): string {
  return `<h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#111827;">${escapeHtml(text)}</h1>`;
}

export function renderParagraph(text: string): string {
  return `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#1f2937;">${escapeHtml(text)}</p>`;
}

export function renderCta(url: string, label: string): string {
  const safeUrl = escapeHtml(url);
  return [
    '<p style="margin:0 0 12px;">',
    `<a href="${safeUrl}" style="display:inline-block;padding:12px 20px;background-color:#2563eb;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">${escapeHtml(label)}</a>`,
    '</p>',
    `<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#4b5563;word-break:break-all;">${safeUrl}</p>`,
  ].join('');
}

export function wrapEmailHtml(subject: string, contentHtml: string): string {
  const safeTitle = escapeHtml(sanitizeSubject(subject));
  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:24px;background-color:#f5f7fb;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;border:1px solid #e5e7eb;">
    ${contentHtml}
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0 16px;" />
    <p style="margin:0;font-size:12px;line-height:1.5;color:#6b7280;">Email transaksional otomatis dari Bridge. Mohon tidak membalas email ini.</p>
  </div>
</body>
</html>`;
}

export function readStringParam(
  params: Record<string, unknown>,
  keys: readonly string[],
  field: string,
  options: { required?: boolean } = {},
): string {
  let raw: unknown;
  for (const key of keys) {
    if (params[key] !== undefined && params[key] !== null) {
      raw = params[key];
      break;
    }
  }

  if (raw === undefined || raw === null) {
    if (options.required) {
      throw new NotificationValidationError(`Parameter '${field}' wajib diisi`, {
        code: 'INVALID_TEMPLATE_PARAM',
      });
    }
    return '';
  }

  if (typeof raw !== 'string' && typeof raw !== 'number' && typeof raw !== 'boolean') {
    throw new NotificationValidationError(`Parameter '${field}' harus berupa teks`, {
      code: 'INVALID_TEMPLATE_PARAM',
    });
  }

  const value = String(raw).trim();
  if (options.required && value.length === 0) {
    throw new NotificationValidationError(`Parameter '${field}' wajib diisi`, {
      code: 'INVALID_TEMPLATE_PARAM',
    });
  }
  return value;
}

export function readHttpUrl(
  params: Record<string, unknown>,
  keys: readonly string[],
  field: string,
  required = false,
): string | undefined {
  const value = readStringParam(params, keys, field, { required });
  if (value.length === 0) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new NotificationValidationError(`Parameter '${field}' harus berupa URL http/https yang valid`, {
      code: 'INVALID_TEMPLATE_PARAM',
    });
  }

  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username.length > 0 ||
    parsed.password.length > 0
  ) {
    throw new NotificationValidationError(`Parameter '${field}' harus berupa URL http/https yang valid`, {
      code: 'INVALID_TEMPLATE_PARAM',
    });
  }

  return value;
}

export function readPositiveInt(
  params: Record<string, unknown>,
  keys: readonly string[],
  field: string,
  fallback: number,
): number {
  let raw: unknown;
  for (const key of keys) {
    if (params[key] !== undefined && params[key] !== null) {
      raw = params[key];
      break;
    }
  }
  if (raw === undefined || raw === null || raw === '') return fallback;

  const value = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) {
    throw new NotificationValidationError(`Parameter '${field}' harus berupa bilangan bulat positif`, {
      code: 'INVALID_TEMPLATE_PARAM',
    });
  }
  return value;
}
