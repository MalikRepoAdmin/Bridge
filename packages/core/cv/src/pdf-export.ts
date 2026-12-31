import { CvExtractionSchema, CvBuilderDraftSchema } from './schemas.js';
import type { CvBuilderDraftData, CvExtractionData } from './types.js';

function sanitizePdfText(value: string): string {
  const singleLine = value.replace(/\s+/g, ' ').trim();
  let result = '';
  for (const char of singleLine) {
    const code = char.codePointAt(0) ?? 63;
    result += code >= 32 && code <= 126 ? char : '?';
  }
  return result;
}

function escapePdfString(value: string): string {
  return sanitizePdfText(value)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapLine(text: string, maxChars = 95): string[] {
  const clean = sanitizePdfText(text);
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (current.length === 0) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

function buildLines(data: CvExtractionData | CvBuilderDraftData): string[] {
  if ('sections' in data && 'summary' in data) {
    const lines: string[] = ['CURRICULUM VITAE', ''];
    for (const wrapped of wrapLine(data.summary)) lines.push(wrapped);
    lines.push('');
    for (const section of data.sections) {
      lines.push(section.heading.toUpperCase());
      for (const wrapped of wrapLine(section.content)) lines.push(wrapped);
      lines.push('');
    }
    return lines;
  }

  const extraction = data as CvExtractionData;
  const lines: string[] = ['CURRICULUM VITAE', ''];

  if (extraction.education.length > 0) {
    lines.push('PENDIDIKAN');
    for (const item of extraction.education) {
      const period = [item.start_date, item.end_date].filter(Boolean).join(' - ');
      const detail = [item.institution, item.degree, item.major].filter(Boolean).join(' | ');
      lines.push(`- ${detail}${period ? ` (${period})` : ''}`);
    }
    lines.push('');
  }

  if (extraction.experience.length > 0) {
    lines.push('PENGALAMAN KERJA');
    for (const item of extraction.experience) {
      const period = [item.start_date, item.end_date ?? 'Sekarang'].filter(Boolean).join(' - ');
      lines.push(`- ${item.position} | ${item.company_name}${period ? ` (${period})` : ''}`);
      if (item.description?.trim()) {
        for (const wrapped of wrapLine(item.description)) {
          lines.push(`  ${wrapped}`);
        }
      }
    }
    lines.push('');
  }

  if (extraction.skills.length > 0) {
    lines.push('KETERAMPILAN');
    for (const item of extraction.skills) {
      const details = [
        item.level !== null ? `Level ${item.level}/5` : null,
        item.years !== null ? `${item.years} tahun` : null,
      ].filter(Boolean);
      lines.push(`- ${item.name}${details.length > 0 ? ` (${details.join(', ')})` : ''}`);
    }
    lines.push('');
  }

  if (extraction.certifications.length > 0) {
    lines.push('SERTIFIKASI');
    for (const item of extraction.certifications) {
      const period = [item.issued_date, item.expiry_date].filter(Boolean).join(' - ');
      const detail = [item.name, item.issuer].filter(Boolean).join(' | ');
      lines.push(`- ${detail}${period ? ` (${period})` : ''}`);
    }
  }

  return lines;
}

/**
 * Generator PDF sederhana CV builder (FR-CV-14) yang tidak membutuhkan
 * dependensi eksternal; menghasilkan berkas `%PDF-1.4` valid dengan teks
 * terstruktur dari `parsed_data`.
 */
export function buildCvPdfBuffer(
  parsedData: CvExtractionData | CvBuilderDraftData | unknown,
): Buffer {
  const extraction = CvExtractionSchema.safeParse(parsedData);
  const builderDraft = extraction.success ? null : CvBuilderDraftSchema.safeParse(parsedData);
  const lines = extraction.success
    ? buildLines(extraction.data)
    : builderDraft?.success
      ? buildLines(builderDraft.data)
      : ['CURRICULUM VITAE'];
  const linesPerPage = 54;
  const pages: string[][] = [];
  for (let index = 0; index < lines.length; index += linesPerPage) {
    pages.push(lines.slice(index, index + linesPerPage));
  }
  if (pages.length === 0) pages.push(['CURRICULUM VITAE']);

  const objects: string[] = [];
  // 1: Catalog, 2: Pages
  const pageObjectIds: number[] = [];
  const pageBodies: Array<{ pageId: number; contentId: number; content: string }> = [];

  let nextId = 3;
  for (const pageLines of pages) {
    const pageId = nextId;
    const contentId = nextId + 1;
    nextId += 2;
    pageObjectIds.push(pageId);

    const contentCommands: string[] = [];
    let y = 800;
    for (const line of pageLines) {
      contentCommands.push(
        `BT /F1 10 Tf 50 ${y} Td (${escapePdfString(line)}) Tj ET`,
      );
      y -= 14;
    }
    const content = contentCommands.join('\n');
    pageBodies.push({ pageId, contentId, content });
  }
  const fontId = nextId;

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageObjectIds
    .map((id) => `${id} 0 R`)
    .join(' ')}] /Count ${pageObjectIds.length} >>`;

  for (const page of pageBodies) {
    objects[page.pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ` +
      `/Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${page.contentId} 0 R >>`;
    objects[page.contentId] =
      `<< /Length ${Buffer.byteLength(page.content, 'latin1')} >>\nstream\n${page.content}\nendstream`;
  }
  objects[fontId] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

  const chunks: string[] = ['%PDF-1.4\n'];
  let offset = chunks[0]!.length;
  const offsets: number[] = [];

  for (let id = 1; id < objects.length; id += 1) {
    const body = objects[id];
    if (!body) continue;
    offsets[id] = offset;
    const objectText = `${id} 0 obj\n${body}\nendobj\n`;
    chunks.push(objectText);
    offset += Buffer.byteLength(objectText, 'latin1');
  }

  const xrefOffset = offset;
  const objectCount = objects.length;
  let xref = `xref\n0 ${objectCount}\n0000000000 65535 f \n`;
  for (let id = 1; id < objectCount; id += 1) {
    const objectOffset = offsets[id] ?? 0;
    xref += `${String(objectOffset).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objectCount} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(xref, trailer);
  return Buffer.from(chunks.join(''), 'latin1');
}
