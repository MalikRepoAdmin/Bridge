import { inflateRawSync, inflateSync } from 'node:zlib';
import { DEFAULT_CV_TEXT_MAX_CHARS } from './protected-attributes.js';
import { hasDocxMagicBytes, hasPdfMagicBytes } from './file-validation.js';

export class CvTextExtractionError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'CvTextExtractionError';
    this.code = code;
  }
}

function normalizeExtractedText(raw: string, maxChars: number): string {
  const normalized = raw
    .replace(/\u0000/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return normalized.slice(0, maxChars).trim();
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_match, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractDocxXmlText(xml: string): string {
  const withoutDeleted = xml.replace(/<w:del\b[\s\S]*?<\/w:del>/g, '');
  const withBreaks = withoutDeleted
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<w:cr\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<\/w:tc>/g, '\t');
  const stripped = withBreaks.replace(/<[^>]+>/g, '');
  return decodeXmlEntities(stripped);
}

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  localHeaderOffset: number;
}

function findEndOfCentralDirectory(buffer: Buffer): number {
  const minOffset = Math.max(0, buffer.length - 65_557);
  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (
      buffer[offset] === 0x50 &&
      buffer[offset + 1] === 0x4b &&
      buffer[offset + 2] === 0x05 &&
      buffer[offset + 3] === 0x06
    ) {
      return offset;
    }
  }
  return -1;
}

function listZipEntries(buffer: Buffer): ZipEntry[] {
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) {
    throw new CvTextExtractionError('INVALID_DOCX', 'Berkas DOCX rusak (central directory tidak ditemukan)');
  }

  const totalEntries = buffer.readUInt16LE(eocd + 10);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  let cursor = centralOffset;

  for (let index = 0; index < totalEntries; index += 1) {
    if (cursor + 46 > buffer.length) break;
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) break;

    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const fileNameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const nameStart = cursor + 46;
    const name = buffer
      .subarray(nameStart, nameStart + fileNameLength)
      .toString('utf8');

    entries.push({ name, compressionMethod, compressedSize, localHeaderOffset });
    cursor = nameStart + fileNameLength + extraLength + commentLength;
  }

  return entries;
}

function readZipEntry(buffer: Buffer, entry: ZipEntry): Buffer | null {
  const offset = entry.localHeaderOffset;
  if (offset + 30 > buffer.length) return null;
  if (buffer.readUInt32LE(offset) !== 0x04034b50) return null;

  const nameLength = buffer.readUInt16LE(offset + 26);
  const extraLength = buffer.readUInt16LE(offset + 28);
  const dataStart = offset + 30 + nameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) return null;

  const data = buffer.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) return Buffer.from(data);
  if (entry.compressionMethod === 8) {
    try {
      return inflateRawSync(data);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Ekstraksi teks lokal DOCX (FR-CV-04) tanpa dependensi eksternal:
 * membaca `word/document.xml` dari arsip ZIP dan mengambil isi teks paragraf.
 */
export function extractTextFromDocx(buffer: Buffer, maxChars = DEFAULT_CV_TEXT_MAX_CHARS): string {
  if (!hasDocxMagicBytes(buffer)) {
    throw new CvTextExtractionError('INVALID_DOCX', 'Berkas bukan DOCX yang valid');
  }

  let entries: ZipEntry[];
  try {
    entries = listZipEntries(buffer);
  } catch (error) {
    if (error instanceof CvTextExtractionError) throw error;
    throw new CvTextExtractionError('INVALID_DOCX', 'Berkas DOCX tidak dapat dibaca');
  }

  const documentEntry =
    entries.find((entry) => entry.name === 'word/document.xml') ??
    entries.find((entry) => /^word\/document\d*\.xml$/i.test(entry.name));
  if (!documentEntry) {
    throw new CvTextExtractionError('INVALID_DOCX', 'Struktur DOCX tidak memiliki word/document.xml');
  }

  const xmlBuffer = readZipEntry(buffer, documentEntry);
  if (!xmlBuffer) {
    throw new CvTextExtractionError('INVALID_DOCX', 'Isi DOCX tidak dapat diekstrak');
  }

  const text = extractDocxXmlText(xmlBuffer.toString('utf8'));
  return normalizeExtractedText(text, maxChars);
}

function decodePdfBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let result = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      result += String.fromCharCode((bytes[i]! << 8) | bytes[i + 1]!);
    }
    return result;
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return Buffer.from(bytes.subarray(3)).toString('utf8');
  }
  const utf8 = Buffer.from(bytes).toString('utf8');
  if (!utf8.includes('\uFFFD')) return utf8;
  return Buffer.from(bytes).toString('latin1');
}

function decodeHexPdfString(hex: string): string {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '');
  const even = clean.length % 2 === 0 ? clean : `${clean}0`;
  const bytes = new Uint8Array(even.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(even.slice(i * 2, i * 2 + 2), 16);
  }
  return decodePdfBytes(bytes);
}

function parsePdfLiteralString(
  content: string,
  startIndex: number,
): { text: string; nextIndex: number } {
  const bytes: number[] = [];
  let depth = 1;
  let i = startIndex + 1;

  while (i < content.length) {
    const char = content[i]!;
    if (char === '\\') {
      const next = content[i + 1];
      if (next === undefined) {
        i += 1;
        break;
      }
      const escapes: Record<string, number> = {
        n: 0x0a,
        r: 0x0d,
        t: 0x09,
        b: 0x08,
        f: 0x0c,
        '(': 0x28,
        ')': 0x29,
        '\\': 0x5c,
      };
      if (next in escapes) {
        bytes.push(escapes[next]!);
        i += 2;
        continue;
      }
      if (next === '\r' || next === '\n') {
        i += 2;
        if (next === '\r' && content[i] === '\n') i += 1;
        continue;
      }
      if (/[0-7]/.test(next)) {
        let octal = next;
        let cursor = i + 2;
        while (octal.length < 3 && cursor < content.length && /[0-7]/.test(content[cursor]!)) {
          octal += content[cursor]!;
          cursor += 1;
        }
        bytes.push(Number.parseInt(octal, 8) & 0xff);
        i = cursor;
        continue;
      }
      bytes.push(next.charCodeAt(0) & 0xff);
      i += 2;
      continue;
    }

    if (char === '(') {
      depth += 1;
      bytes.push(0x28);
      i += 1;
      continue;
    }
    if (char === ')') {
      depth -= 1;
      if (depth === 0) {
        i += 1;
        break;
      }
      bytes.push(0x29);
      i += 1;
      continue;
    }

    bytes.push(char.charCodeAt(0) & 0xff);
    i += 1;
  }

  return { text: decodePdfBytes(Uint8Array.from(bytes)), nextIndex: i };
}

function parsePdfArray(content: string, startIndex: number): { text: string; nextIndex: number } {
  let result = '';
  let i = startIndex + 1;
  let lastNumber: number | null = null;

  while (i < content.length) {
    const char = content[i]!;
    if (char === ']') {
      return { text: result, nextIndex: i + 1 };
    }
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    if (char === '(') {
      if (lastNumber !== null && lastNumber <= -100 && result.length > 0 && !result.endsWith(' ')) {
        result += ' ';
      }
      lastNumber = null;
      const parsed = parsePdfLiteralString(content, i);
      result += parsed.text;
      i = parsed.nextIndex;
      continue;
    }
    if (char === '<' && content[i + 1] !== '<') {
      if (lastNumber !== null && lastNumber <= -100 && result.length > 0 && !result.endsWith(' ')) {
        result += ' ';
      }
      lastNumber = null;
      const close = content.indexOf('>', i + 1);
      if (close === -1) break;
      result += decodeHexPdfString(content.slice(i + 1, close));
      i = close + 1;
      continue;
    }
    if (char === '-' || char === '+' || char === '.' || /\d/.test(char)) {
      const match = /^[+-]?(?:\d+\.?\d*|\.\d+)/.exec(content.slice(i));
      if (match) {
        lastNumber = Number.parseFloat(match[0]);
        i += match[0].length;
        continue;
      }
    }
    i += 1;
  }

  return { text: result, nextIndex: i };
}

function extractTextFromPdfContent(content: string): string {
  const out: string[] = [];
  let operands: Array<string | number> = [];

  const appendText = (text: string, spaceBetween = false): void => {
    if (!text) return;
    if (spaceBetween && out.length > 0) {
      const last = out[out.length - 1]!;
      if (!/\s$/.test(last) && !/^\s/.test(text)) {
        out.push(' ');
      }
    }
    out.push(text);
  };

  const newline = (): void => {
    if (out.length === 0) return;
    const last = out[out.length - 1]!;
    if (!last.endsWith('\n')) out.push('\n');
  };

  let i = 0;
  while (i < content.length) {
    const char = content[i]!;

    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    if (char === '%') {
      const nextLine = content.indexOf('\n', i);
      i = nextLine === -1 ? content.length : nextLine + 1;
      continue;
    }
    if (char === '(') {
      const parsed = parsePdfLiteralString(content, i);
      operands.push(parsed.text);
      i = parsed.nextIndex;
      continue;
    }
    if (char === '[') {
      const parsed = parsePdfArray(content, i);
      operands.push(parsed.text);
      i = parsed.nextIndex;
      continue;
    }
    if (char === '<') {
      if (content[i + 1] === '<') {
        i += 2;
        continue;
      }
      const close = content.indexOf('>', i + 1);
      if (close === -1) break;
      operands.push(decodeHexPdfString(content.slice(i + 1, close)));
      i = close + 1;
      continue;
    }
    if (char === '>' && content[i + 1] === '>') {
      i += 2;
      continue;
    }
    if (char === '/') {
      const match = /^\/[^\s<>\[\]()/%]+/.exec(content.slice(i));
      i += match ? match[0].length : 1;
      continue;
    }
    if (char === '-' || char === '+' || char === '.' || /\d/.test(char)) {
      const match = /^[+-]?(?:\d+\.?\d*|\.\d+)/.exec(content.slice(i));
      if (match) {
        operands.push(Number.parseFloat(match[0]));
        i += match[0].length;
        continue;
      }
    }
    if (/[A-Za-z*'"]/.test(char)) {
      const match = /^[A-Za-z*'"]+/.exec(content.slice(i));
      const operator = match ? match[0] : char;
      i += operator.length;

      if (operator === 'Tj' || operator === "'" || operator === '"') {
        const lastString = [...operands]
          .reverse()
          .find((item): item is string => typeof item === 'string');
        if (lastString !== undefined) {
          if (operator === "'" || operator === '"') newline();
          appendText(lastString, true);
        }
      } else if (operator === 'TJ') {
        const last = [...operands]
          .reverse()
          .find((item): item is string => typeof item === 'string');
        if (last !== undefined) appendText(last, true);
      } else if (
        operator === 'Td' ||
        operator === 'TD' ||
        operator === 'T*' ||
        operator === 'Tm' ||
        operator === 'ET'
      ) {
        newline();
      }
      operands = [];
      continue;
    }

    i += 1;
  }

  return out.join('');
}

function trimTrailingEol(buffer: Buffer): Buffer {
  let end = buffer.length;
  while (end > 0 && (buffer[end - 1] === 0x0a || buffer[end - 1] === 0x0d)) {
    end -= 1;
  }
  return buffer.subarray(0, end);
}

function collectPdfContentStreams(buffer: Buffer): string[] {
  const raw = buffer.toString('latin1');
  const streams: string[] = [];
  const marker = /stream\r?\n/g;
  let match: RegExpExecArray | null;

  while ((match = marker.exec(raw)) !== null) {
    const dataStart = match.index + match[0].length;
    const dataEnd = raw.indexOf('endstream', dataStart);
    if (dataEnd === -1) break;

    const dictStart = Math.max(raw.lastIndexOf('<<', match.index), raw.lastIndexOf('obj', match.index));
    const dictionary = raw.slice(Math.max(0, dictStart), match.index);
    marker.lastIndex = dataEnd + 'endstream'.length;

    if (/\/Subtype\s*\/Image/.test(dictionary)) continue;

    const data = trimTrailingEol(buffer.subarray(dataStart, dataEnd));
    let decoded: Buffer | null = null;

    if (/\/FlateDecode|\/Fl\b/.test(dictionary)) {
      try {
        decoded = inflateSync(data);
      } catch {
        try {
          decoded = inflateRawSync(data);
        } catch {
          decoded = null;
        }
      }
    } else if (/\/Filter\b/.test(dictionary)) {
      continue;
    } else {
      decoded = data;
    }

    if (decoded && decoded.length > 0) {
      streams.push(decoded.toString('latin1'));
    }
  }

  return streams;
}

/**
 * Ekstraksi teks lokal PDF (FR-CV-04) untuk PDF berteks; mendukung content
 * stream tidak terkompresi dan terkompresi FlateDecode. PDF pindaian tanpa
 * lapisan teks akan menghasilkan string kosong (ditandai gagal oleh worker).
 */
export function extractTextFromPdf(buffer: Buffer, maxChars = DEFAULT_CV_TEXT_MAX_CHARS): string {
  if (!hasPdfMagicBytes(buffer)) {
    throw new CvTextExtractionError('INVALID_PDF', 'Berkas bukan PDF yang valid');
  }

  const streams = collectPdfContentStreams(buffer);
  const chunks: string[] = [];

  for (const stream of streams) {
    const blockRegex = /BT[\s\S]*?ET/g;
    let hasBlock = false;
    let match: RegExpExecArray | null;
    while ((match = blockRegex.exec(stream)) !== null) {
      hasBlock = true;
      const extracted = extractTextFromPdfContent(match[0]);
      if (extracted.trim().length > 0) chunks.push(extracted);
    }
    if (!hasBlock) {
      const extracted = extractTextFromPdfContent(stream);
      if (extracted.trim().length > 0) chunks.push(extracted);
    }
  }

  if (chunks.length === 0) {
    // Fallback untuk PDF sederhana yang menaruh operator teks tanpa stream.
    const fallback = extractTextFromPdfContent(buffer.toString('latin1'));
    if (fallback.trim().length > 0) chunks.push(fallback);
  }

  return normalizeExtractedText(chunks.join('\n'), maxChars);
}

export function extractCvText(
  buffer: Buffer,
  options: { maxChars?: number; format?: 'pdf' | 'docx' } = {},
): string {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new CvTextExtractionError('EMPTY_FILE', 'Berkas CV kosong');
  }
  const maxChars = options.maxChars ?? DEFAULT_CV_TEXT_MAX_CHARS;

  if (hasPdfMagicBytes(buffer)) {
    return extractTextFromPdf(buffer, maxChars);
  }
  if (hasDocxMagicBytes(buffer)) {
    return extractTextFromDocx(buffer, maxChars);
  }
  if (options.format === 'pdf') return extractTextFromPdf(buffer, maxChars);
  if (options.format === 'docx') return extractTextFromDocx(buffer, maxChars);

  throw new CvTextExtractionError(
    'UNSUPPORTED_CV_FORMAT',
    'Format berkas CV harus PDF atau DOCX yang valid',
  );
}
