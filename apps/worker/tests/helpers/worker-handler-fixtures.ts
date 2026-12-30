import type { Logger } from 'pino';
import {
  AiClient,
  type AiUsageRecord,
  type EnqueueTaskInput,
  type EnqueueTaskResult,
  type FileStorage,
  type TaskQueuePort,
  type TaskRecord,
  type UploadPrivateMeta,
  type UploadedPrivateFile,
} from '@bridge/shared';
import type { EmailProvider, OutgoingEmail } from '@bridge/notifications';
import type { JobName, TaskContext } from '@bridge/queue';
import type {
  WorkerCvRecord,
  WorkerJobRecord,
  WorkerSeekerProfile,
} from '../../src/task-handlers/ports.js';

export interface TestTaskContext<N extends JobName = JobName>
  extends TaskContext<N> {
  usages: AiUsageRecord[];
}

export function makeContext<N extends JobName>(
  name: N,
  overrides: Partial<Omit<TaskContext<N>, 'recordAiUsage'>> = {},
): TestTaskContext<N> {
  const usages: AiUsageRecord[] = [];
  const base: TaskContext<N> = {
    taskId: `task-${name}-1`,
    name,
    userId: 'user-1',
    role: 'seeker',
    requestId: `req-${name}-1`,
    attempt: 1,
    maxAttempts: 4,
    signal: new AbortController().signal,
    recordAiUsage: (usage) => {
      usages.push(usage);
    },
    ...overrides,
  };
  return { ...base, usages };
}

export interface RecordedAiCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

export interface MockAiResponse {
  status?: number;
  body?: unknown;
  rawText?: string | null;
  headers?: Record<string, string>;
}

export function createMockAiClient(
  responder:
    | ((url: string, body: unknown, callIndex: number) => MockAiResponse | Promise<MockAiResponse>)
    | MockAiResponse[],
) {
  const calls: RecordedAiCall[] = [];

  const aiClient = new AiClient({
    baseUrl: 'http://ai.internal:8080',
    serviceToken: 'service-token-test',
    fetchImpl: async (url, init) => {
      const body = init.body ? JSON.parse(init.body) : undefined;
      const callIndex = calls.length;
      calls.push({
        url,
        method: init.method,
        headers: init.headers,
        body,
      });
      const result = Array.isArray(responder)
        ? responder[callIndex] ?? { status: 500, body: { error: { code: 'AI_UNAVAILABLE', message: 'no mock' } } }
        : await responder(url, body, callIndex);
      const status = result.status ?? 200;
      const rawText =
        result.rawText !== undefined
          ? result.rawText
          : result.body === undefined
            ? ''
            : JSON.stringify(result.body);
      return {
        status,
        headers: new Headers({
          'content-type': 'application/json',
          'x-ai-model-version': 'test:model/prompt@v1',
          'x-ai-usage-input-tokens': '100',
          'x-ai-usage-output-tokens': '50',
          'x-ai-cost-usd': '0.002',
          ...result.headers,
        }),
        text: async () => rawText,
      };
    },
  });

  return { aiClient, calls };
}

export function createFakeStorage(files: Map<string, Buffer>): FileStorage & {
  downloads: string[];
} {
  const downloads: string[] = [];
  return {
    downloads,
    async uploadPrivate(_buffer: Buffer, _meta: UploadPrivateMeta): Promise<UploadedPrivateFile> {
      throw new Error('tidak dipakai di unit test');
    },
    async getSignedUrl(): Promise<string> {
      throw new Error('tidak dipakai di unit test');
    },
    async delete(): Promise<void> {
      return undefined;
    },
    async downloadPrivate(key: string): Promise<Buffer> {
      downloads.push(key);
      const buffer = files.get(key);
      if (!buffer) throw new Error(`file tidak ditemukan: ${key}`);
      return buffer;
    },
  };
}

export class FakeTaskQueue implements TaskQueuePort {
  enqueued: EnqueueTaskInput[] = [];

  async enqueue(input: EnqueueTaskInput): Promise<EnqueueTaskResult> {
    this.enqueued.push(input);
    return { taskId: input.taskId ?? `fake-task-${this.enqueued.length}` };
  }

  async getTask(_taskId: string): Promise<TaskRecord | null> {
    return null;
  }

  async close(): Promise<void> {
    return undefined;
  }
}

export class FakeEmailProvider implements EmailProvider {
  messages: OutgoingEmail[] = [];

  async sendEmail(message: OutgoingEmail): Promise<{ providerMessageId: string | null }> {
    this.messages.push(message);
    return { providerMessageId: `msg-${this.messages.length}` };
  }
}

export const silentLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
} as unknown as Logger;

export function makeJob(overrides: Partial<WorkerJobRecord> = {}): WorkerJobRecord {
  const now = new Date('2026-12-30T00:00:00.000Z');
  return {
    id: 'job-1',
    companyId: 'company-1',
    companyName: 'PT Contoh',
    companyOwnerUserId: 'employer-user-1',
    companyVerificationStatus: 'verified',
    title: 'Backend Engineer',
    responsibilities:
      'Merancang dan mengembangkan layanan backend REST API menggunakan TypeScript, Node.js, PostgreSQL, Redis, serta mengelola pipeline CI/CD dan observabilitas.',
    qualifications:
      'Menguasai SQL, pengujian otomatis, Git, Docker, dan komunikasi teknis yang jelas bersama lintas fungsi.',
    location: 'Jakarta',
    isRemote: false,
    jobType: 'full_time',
    salaryMin: 12_000_000,
    salaryMax: 18_000_000,
    status: 'open',
    publishedAt: new Date('2026-12-20T00:00:00.000Z'),
    createdAt: new Date('2026-12-20T00:00:00.000Z'),
    updatedAt: now,
    embeddingModelVersion: null,
    skills: [
      { skillId: 'skill-1', name: 'TypeScript', isRequired: true, minLevel: 3 },
      { skillId: 'skill-2', name: 'PostgreSQL', isRequired: false, minLevel: 2 },
    ],
    criteria: [
      {
        id: 'crit-1',
        type: 'skill',
        description: 'Kemampuan TypeScript dan Node.js',
        weight: 50,
        isMandatory: true,
      },
      {
        id: 'crit-2',
        type: 'experience',
        description: 'Pengalaman membangun REST API',
        weight: 30,
        isMandatory: false,
      },
      {
        id: 'crit-3',
        type: 'technical',
        description: 'Penggunaan Docker dan CI/CD',
        weight: 20,
        isMandatory: false,
      },
    ],
    ...overrides,
  };
}

export function makeProfile(overrides: Partial<WorkerSeekerProfile> = {}): WorkerSeekerProfile {
  return {
    id: 'seeker-1',
    userId: 'user-1',
    fullName: 'Budi Santoso',
    headline: 'Backend Engineer',
    location: 'Jakarta',
    preferredJobType: 'full_time',
    expectedSalary: 15_000_000,
    isSearchable: true,
    educations: [
      {
        id: 'edu-1',
        institution: 'Universitas Contoh',
        degree: 's1',
        major: 'Teknik Informatika',
        startDate: new Date('2016-09-01'),
        endDate: new Date('2020-08-31'),
      },
    ],
    experiences: [
      {
        id: 'exp-1',
        companyName: 'PT Teknologi',
        position: 'Backend Engineer',
        description: 'Membangun REST API dengan Node.js dan PostgreSQL.',
        startDate: new Date('2020-09-01'),
        endDate: null,
      },
    ],
    certifications: [],
    skills: [
      { skillId: 'skill-1', name: 'TypeScript', level: 4, years: 3 },
      { skillId: 'skill-2', name: 'PostgreSQL', level: 3, years: 2 },
    ],
    cvs: [],
    ...overrides,
  };
}

export function makeCv(overrides: Partial<WorkerCvRecord> = {}): WorkerCvRecord {
  return {
    id: 'cv-1',
    seekerId: 'seeker-1',
    source: 'upload',
    fileUrl: 'cloudinary/raw/private/pdf/bridge/cvs/cv-1/random',
    parsedData: {
      education: [
        {
          institution: 'Universitas Contoh',
          degree: 's1',
          major: 'Teknik Informatika',
          start_date: '2016-09-01',
          end_date: '2020-08-31',
        },
      ],
      experience: [
        {
          company_name: 'PT Teknologi',
          position: 'Backend Engineer',
          description: 'Membangun REST API dengan Node.js dan PostgreSQL.',
          start_date: '2020-09-01',
          end_date: null,
        },
      ],
      skills: [{ name: 'TypeScript', level: 4, years: 3 }],
      certifications: [],
    },
    parseStatus: 'success',
    embeddingModelVersion: null,
    createdAt: new Date('2026-12-29T00:00:00.000Z'),
    deletedAt: null,
    ...overrides,
  };
}

/** Membuat arsip DOCX minimal (ZIP stored) untuk pengujian ekstraksi teks. */
export function createDocxBuffer(paragraphs: string[]): Buffer {
  const escapeXml = (value: string): string =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = paragraphs
    .map((text) => `<w:p><w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`)
    .join('');
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
  const name = Buffer.from('word/document.xml', 'utf8');
  const content = Buffer.from(documentXml, 'utf8');
  const crcTable: number[] = [];
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const byte of content) crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  crc = (crc ^ 0xffffffff) >>> 0;

  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0, 6);
  localHeader.writeUInt16LE(0, 8);
  localHeader.writeUInt16LE(0, 10);
  localHeader.writeUInt16LE(0, 12);
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(content.length, 18);
  localHeader.writeUInt32LE(content.length, 22);
  localHeader.writeUInt16LE(name.length, 26);
  localHeader.writeUInt16LE(0, 28);

  const centralHeader = Buffer.alloc(46);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(0, 8);
  centralHeader.writeUInt16LE(0, 10);
  centralHeader.writeUInt16LE(0, 12);
  centralHeader.writeUInt16LE(0, 14);
  centralHeader.writeUInt32LE(crc, 16);
  centralHeader.writeUInt32LE(content.length, 20);
  centralHeader.writeUInt32LE(content.length, 24);
  centralHeader.writeUInt16LE(name.length, 28);
  centralHeader.writeUInt16LE(0, 30);
  centralHeader.writeUInt16LE(0, 32);
  centralHeader.writeUInt16LE(0, 34);
  centralHeader.writeUInt16LE(0, 36);
  centralHeader.writeUInt32LE(0, 38);
  centralHeader.writeUInt32LE(0, 42);

  const localPart = Buffer.concat([localHeader, name, content]);
  const centralPart = Buffer.concat([centralHeader, name]);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralPart.length, 12);
  eocd.writeUInt32LE(localPart.length, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([localPart, centralPart, eocd]);
}

/** Membuat PDF minimal berteks (uncompressed content stream). */
export function createPdfBuffer(lines: string[]): Buffer {
  const escapePdf = (value: string): string =>
    value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const content = `BT /F1 12 Tf 72 720 Td ${lines
    .map((line, index) => `${index === 0 ? '' : '0 -16 Td'} (${escapePdf(line)}) Tj`)
    .join(' ')} ET`;
  return Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n4 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF`,
    'latin1',
  );
}
