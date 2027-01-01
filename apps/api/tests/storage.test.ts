import { describe, expect, it, vi } from 'vitest';
import { AppError } from '@bridge/shared';
import { loadConfig } from '@bridge/config';
import {
  CV_MIME_TYPES,
  CloudinaryStorage,
  InvalidStorageKeyError,
  MAX_COMPANY_LOGO_SIZE_BYTES,
  MAX_CV_FILE_SIZE_BYTES,
  StorageError,
  createCloudinaryStorageFromEnv,
  encodeStorageKey,
  parseStorageKey,
  validateCompanyLogoUpload,
  validateCvUpload,
  type CloudinaryClient,
  type CloudinaryDestroyResult,
  type CloudinaryUploadResult,
  type StorageFetch,
} from '@bridge/storage';

const PDF_MIME = CV_MIME_TYPES.pdf;
const DOCX_MIME = CV_MIME_TYPES.docx;
const PDF_BUFFER = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'latin1');
const DOCX_BUFFER = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('docx-content')]);
const VALID_KEY = 'cloudinary/raw/private/pdf/bridge/cvs/cv-123/abcdef';

function expectAppError(fn: () => unknown, status: number, code: string): void {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    const appError = err as AppError;
    expect(appError.status).toBe(status);
    expect(appError.code).toBe(code);
    return;
  }
  throw new Error('Fungsi seharusnya melempar AppError');
}

function createFakeClient(options: {
  uploadResponse?: Partial<CloudinaryUploadResult>;
  destroyResult?: CloudinaryDestroyResult;
  destroyError?: Error;
  uploadError?: Error;
} = {}) {
  const calls = {
    upload: [] as Array<{ buffer: Buffer; options: Record<string, unknown> }>,
    destroy: [] as Array<{ publicId: string; options: Record<string, unknown> }>,
    privateDownloadUrl: [] as Array<{
      publicId: string;
      format: string;
      options: Record<string, unknown>;
    }>,
  };

  const client: CloudinaryClient = {
    upload: vi.fn(async (buffer: Buffer, uploadOptions: Record<string, unknown>) => {
      calls.upload.push({ buffer, options: uploadOptions });
      if (options.uploadError) throw options.uploadError;

      const filename = String(uploadOptions.filename ?? 'file.pdf');
      const format = filename.split('.').pop() ?? 'pdf';
      const publicIdPath = uploadOptions.public_id
        ? `${String(uploadOptions.folder ?? '')}/${String(uploadOptions.public_id)}`.replace(/^\/+/, '')
        : 'fallback/public-id';

      return {
        public_id: publicIdPath,
        format,
        resource_type: 'raw',
        type: 'private',
        secure_url: `https://res.cloudinary.com/demo/raw/private/v1/${publicIdPath}`,
        bytes: buffer.length,
        ...options.uploadResponse,
      };
    }),
    destroy: vi.fn(async (publicId: string, destroyOptions: Record<string, unknown>) => {
      calls.destroy.push({ publicId, options: destroyOptions });
      if (options.destroyError) throw options.destroyError;
      return options.destroyResult ?? { result: 'ok' };
    }),
    privateDownloadUrl: vi.fn(
      (publicId: string, format: string, urlOptions: Record<string, unknown>) => {
        calls.privateDownloadUrl.push({ publicId, format, options: urlOptions });
        return (
          `https://api.cloudinary.com/v1_1/demo/${String(urlOptions.resource_type)}/download` +
          `?public_id=${encodeURIComponent(publicId)}&format=${format}` +
          `&type=${String(urlOptions.type)}&expires_at=${String(urlOptions.expires_at)}`
        );
      },
    ),
  };

  return { client, calls };
}

describe('T-ARC-08 validasi upload CV (MIME, ekstensi, magic bytes, ukuran)', () => {
  it('menerima PDF dan DOCX valid dengan MIME sesuai', () => {
    expect(
      validateCvUpload({ buffer: PDF_BUFFER, originalName: 'cv saya.PDF', mimeType: PDF_MIME }),
    ).toEqual({
      extension: 'pdf',
      mimeType: PDF_MIME,
      sizeBytes: PDF_BUFFER.length,
    });

    expect(
      validateCvUpload({ buffer: DOCX_BUFFER, originalName: 'cv.docx', mimeType: DOCX_MIME }),
    ).toEqual({
      extension: 'docx',
      mimeType: DOCX_MIME,
      sizeBytes: DOCX_BUFFER.length,
    });

    expect(
      validateCvUpload({ buffer: PDF_BUFFER, extension: '.pdf', mimeType: PDF_MIME }).extension,
    ).toBe('pdf');
  });

  it('menolak ekstensi selain .pdf/.docx dengan 415 UNSUPPORTED_MEDIA_TYPE', () => {
    expectAppError(
      () =>
        validateCvUpload({
          buffer: Buffer.from('hello'),
          originalName: 'cv.txt',
          mimeType: 'text/plain',
        }),
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    );

    expectAppError(
      () => validateCvUpload({ buffer: PDF_BUFFER, originalName: 'tanpa-ekstensi' }),
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    );
  });

  it('menolak MIME yang tidak sesuai ekstensi dengan 415 UNSUPPORTED_MEDIA_TYPE', () => {
    expectAppError(
      () =>
        validateCvUpload({
          buffer: PDF_BUFFER,
          originalName: 'cv.pdf',
          mimeType: 'text/plain',
        }),
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    );

    expectAppError(
      () =>
        validateCvUpload({
          buffer: PDF_BUFFER,
          originalName: 'cv.pdf',
          mimeType: DOCX_MIME,
        }),
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    );
  });

  it('menolak magic bytes yang tidak cocok dengan ekstensi dengan 422 VALIDATION_ERROR', () => {
    expectAppError(
      () =>
        validateCvUpload({
          buffer: DOCX_BUFFER,
          originalName: 'palsu.pdf',
          mimeType: PDF_MIME,
        }),
      422,
      'VALIDATION_ERROR',
    );

    expectAppError(
      () =>
        validateCvUpload({
          buffer: PDF_BUFFER,
          originalName: 'palsu.docx',
          mimeType: DOCX_MIME,
        }),
      422,
      'VALIDATION_ERROR',
    );
  });

  it('menolak berkas kosong (422) dan berkas > 5 MB (413 PAYLOAD_TOO_LARGE)', () => {
    expectAppError(
      () => validateCvUpload({ buffer: Buffer.alloc(0), originalName: 'cv.pdf', mimeType: PDF_MIME }),
      422,
      'VALIDATION_ERROR',
    );

    const tooLarge = Buffer.alloc(MAX_CV_FILE_SIZE_BYTES + 1);
    PDF_BUFFER.copy(tooLarge, 0);

    expectAppError(
      () =>
        validateCvUpload({
          buffer: tooLarge,
          originalName: 'cv.pdf',
          mimeType: PDF_MIME,
        }),
      413,
      'PAYLOAD_TOO_LARGE',
    );

    expectAppError(
      () =>
        validateCvUpload({
          buffer: PDF_BUFFER,
          originalName: 'cv.pdf',
          mimeType: PDF_MIME,
          maxSizeBytes: 10,
        }),
      413,
      'PAYLOAD_TOO_LARGE',
    );
  });
});

describe('T-ARC-08 key opaque storage', () => {
  it('encode dan parse key bolak-balik', () => {
    const key = encodeStorageKey({
      resourceType: 'raw',
      deliveryType: 'private',
      format: 'pdf',
      publicId: 'bridge/cvs/cv-123/abcdef',
    });

    expect(key).toBe('cloudinary/raw/private/pdf/bridge/cvs/cv-123/abcdef');
    expect(parseStorageKey(key)).toEqual({
      resourceType: 'raw',
      deliveryType: 'private',
      format: 'pdf',
      publicId: 'bridge/cvs/cv-123/abcdef',
    });
  });

  it('menolak key tidak dikenal atau path traversal', () => {
    const invalidKeys = [
      '',
      'bukan-key',
      'cloudinary/video/private/pdf/a/b',
      'cloudinary/raw/public/pdf/a/b',
      'cloudinary/raw/private/txt/a/b',
      'cloudinary/raw/private/pdf/../secret',
      'cloudinary/raw/private/pdf/a//b',
    ];

    for (const key of invalidKeys) {
      expect(() => parseStorageKey(key)).toThrow(InvalidStorageKeyError);
    }
  });
});

describe('T-ARC-08 CloudinaryStorage (fake client)', () => {
  it('uploadPrivate: validasi, folder bridge/cvs/{cvId}, nama acak, raw/private', async () => {
    const fake = createFakeClient();
    const storage = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key-123',
      apiSecret: 'secret-123',
      client: fake.client,
    });

    const uploaded = await storage.uploadPrivate(PDF_BUFFER, {
      cvId: 'cv-123',
      originalName: 'CV Rahasia Saya.pdf',
      mimeType: PDF_MIME,
    });

    expect(fake.calls.upload).toHaveLength(1);
    const [{ buffer, options }] = fake.calls.upload;
    expect(buffer).toBe(PDF_BUFFER);
    expect(options).toMatchObject({
      cloud_name: 'demo',
      api_key: 'key-123',
      api_secret: 'secret-123',
      resource_type: 'raw',
      type: 'private',
      folder: 'bridge/cvs/cv-123',
      use_filename: false,
      unique_filename: false,
      overwrite: false,
    });

    const randomName = String(options.public_id);
    expect(randomName).toMatch(/^[0-9a-f]{32}$/);
    expect(options.filename).toBe(`${randomName}.pdf`);
    expect(String(options.filename)).not.toContain('Rahasia');

    expect(uploaded).toEqual({
      key: `cloudinary/raw/private/pdf/bridge/cvs/cv-123/${randomName}`,
      url: `https://res.cloudinary.com/demo/raw/private/v1/bridge/cvs/cv-123/${randomName}`,
      format: 'pdf',
      bytes: PDF_BUFFER.length,
    });
    expect(uploaded.key).not.toContain('Rahasia');

    const second = await storage.uploadPrivate(DOCX_BUFFER, {
      cvId: 'cv-123',
      originalName: 'cv.docx',
      mimeType: DOCX_MIME,
    });
    expect(fake.calls.upload).toHaveLength(2);
    expect(fake.calls.upload[1]!.options.public_id).not.toBe(randomName);
    expect(second.format).toBe('docx');
    expect(second.key).toMatch(/^cloudinary\/raw\/private\/docx\/bridge\/cvs\/cv-123\/[0-9a-f]{32}$/);
  });

  it('uploadPrivate: menolak input tidak valid sebelum memanggil Cloudinary', async () => {
    const fake = createFakeClient();
    const storage = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      client: fake.client,
    });

    await expect(
      storage.uploadPrivate(DOCX_BUFFER, {
        cvId: 'cv-123',
        originalName: 'palsu.pdf',
        mimeType: PDF_MIME,
      }),
    ).rejects.toMatchObject({ name: 'AppError', status: 422, code: 'VALIDATION_ERROR' });

    await expect(
      storage.uploadPrivate(PDF_BUFFER, {
        cvId: 'cv-123',
        originalName: 'cv.pdf',
        mimeType: 'text/plain',
      }),
    ).rejects.toMatchObject({ name: 'AppError', status: 415, code: 'UNSUPPORTED_MEDIA_TYPE' });

    expect(fake.calls.upload).toHaveLength(0);
  });

  it('uploadPrivate: folder kustom, tanpa cvId memakai UUID acak, dan path traversal ditolak', async () => {
    const fake = createFakeClient();
    const storage = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      client: fake.client,
    });

    await storage.uploadPrivate(PDF_BUFFER, {
      originalName: 'cv.pdf',
      mimeType: PDF_MIME,
      folder: 'export/2026',
    });
    expect(fake.calls.upload[0]!.options.folder).toBe('bridge/cvs/export/2026');

    await storage.uploadPrivate(PDF_BUFFER, {
      originalName: 'cv.pdf',
      mimeType: PDF_MIME,
    });
    expect(String(fake.calls.upload[1]!.options.folder)).toMatch(
      /^bridge\/cvs\/[0-9a-f-]{36}$/,
    );

    await expect(
      storage.uploadPrivate(PDF_BUFFER, {
        cvId: '../evil',
        originalName: 'cv.pdf',
        mimeType: PDF_MIME,
      }),
    ).rejects.toMatchObject({ name: 'StorageError', code: 'INVALID_STORAGE_FOLDER' });

    await expect(
      storage.uploadPrivate(PDF_BUFFER, {
        cvId: 'cv-1',
        folder: 'a/../../evil',
        originalName: 'cv.pdf',
        mimeType: PDF_MIME,
      }),
    ).rejects.toMatchObject({ name: 'StorageError', code: 'INVALID_STORAGE_FOLDER' });

    expect(fake.calls.upload).toHaveLength(2);
  });

  it('uploadPrivate: hook scanBuffer opsional memblokir malware sebelum upload', async () => {
    const fake = createFakeClient();
    const scanBuffer = vi.fn(async () => {
      throw new Error('malware terdeteksi');
    });
    const storage = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      client: fake.client,
      scanBuffer,
    });

    await expect(
      storage.uploadPrivate(PDF_BUFFER, {
        cvId: 'cv-123',
        originalName: 'cv.pdf',
        mimeType: PDF_MIME,
      }),
    ).rejects.toMatchObject({
      name: 'StorageError',
      operation: 'scan',
      code: 'MALWARE_SCAN_FAILED',
    });

    expect(scanBuffer).toHaveBeenCalledTimes(1);
    expect(fake.calls.upload).toHaveLength(0);

    const allowScan = vi.fn(async () => undefined);
    const allowingStorage = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      client: fake.client,
      scanBuffer: allowScan,
    });
    await expect(
      allowingStorage.uploadPrivate(PDF_BUFFER, {
        cvId: 'cv-123',
        originalName: 'cv.pdf',
        mimeType: PDF_MIME,
      }),
    ).resolves.toMatchObject({ format: 'pdf' });
    expect(allowScan).toHaveBeenCalledTimes(1);
    expect(fake.calls.upload).toHaveLength(1);
  });

  it('getSignedUrl: TTL default 300 dtk, custom, dan validasi batas', async () => {
    const fake = createFakeClient();
    const storage = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      client: fake.client,
    });

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    try {
      const defaultUrl = await storage.getSignedUrl(VALID_KEY);
      expect(fake.calls.privateDownloadUrl[0]).toEqual({
        publicId: 'bridge/cvs/cv-123/abcdef',
        format: 'pdf',
        options: expect.objectContaining({
          cloud_name: 'demo',
          api_key: 'key',
          api_secret: 'secret',
          resource_type: 'raw',
          type: 'private',
          expires_at: 1_700_000_000 + 300,
          attachment: false,
        }),
      });
      expect(defaultUrl).toContain('type=private');
      expect(defaultUrl).toContain(`expires_at=${1_700_000_000 + 300}`);

      await storage.getSignedUrl(VALID_KEY, 60);
      expect(fake.calls.privateDownloadUrl[1]!.options.expires_at).toBe(1_700_000_000 + 60);

      for (const invalidTtl of [0, -5, 1.5, 3601, Number.NaN]) {
        await expect(storage.getSignedUrl(VALID_KEY, invalidTtl)).rejects.toMatchObject({
          name: 'StorageError',
          operation: 'sign',
          code: 'INVALID_SIGNED_URL_TTL',
        });
      }

      await expect(storage.getSignedUrl('key-salah')).rejects.toBeInstanceOf(
        InvalidStorageKeyError,
      );
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('delete: idempoten untuk ok/not found dan membungkus error Cloudinary', async () => {
    const fake = createFakeClient();
    const storage = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      client: fake.client,
    });

    await storage.delete(VALID_KEY);
    expect(fake.calls.destroy[0]).toEqual({
      publicId: 'bridge/cvs/cv-123/abcdef',
      options: expect.objectContaining({
        cloud_name: 'demo',
        api_key: 'key',
        api_secret: 'secret',
        resource_type: 'raw',
        type: 'private',
        invalidate: true,
      }),
    });

    const notFound = createFakeClient({ destroyResult: { result: 'not found' } });
    const storageNotFound = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      client: notFound.client,
    });
    await expect(storageNotFound.delete(VALID_KEY)).resolves.toBeUndefined();

    const failed = createFakeClient({ destroyResult: { result: 'error' } });
    const storageFailed = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      client: failed.client,
    });
    await expect(storageFailed.delete(VALID_KEY)).rejects.toMatchObject({
      name: 'StorageError',
      operation: 'delete',
      code: 'STORAGE_DELETE_FAILED',
    });

    const throwing = createFakeClient({ destroyError: new Error('network down') });
    const storageThrowing = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      client: throwing.client,
    });
    await expect(storageThrowing.delete(VALID_KEY)).rejects.toMatchObject({
      name: 'StorageError',
      operation: 'delete',
      code: 'STORAGE_DELETE_FAILED',
    });

    await expect(storage.delete('key-salah')).rejects.toBeInstanceOf(InvalidStorageKeyError);
  });

  it('downloadPrivate: mengunduh buffer via signed URL pendek dan menangani kegagalan', async () => {
    const fake = createFakeClient();
    const fetchCalls: Array<{
      url: string;
      init?: { method?: string; signal?: AbortSignal };
    }> = [];
    const bytes = new Uint8Array(PDF_BUFFER);
    const fetchImpl: StorageFetch = vi.fn(async (url, init) => {
      fetchCalls.push({ url, init });
      if (url.includes('gagal')) {
        return { ok: false, status: 403, arrayBuffer: async () => new ArrayBuffer(0) };
      }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      };
    });

    const storage = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      client: fake.client,
      fetchImpl,
    });

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    try {
      const downloaded = await storage.downloadPrivate(VALID_KEY);
      expect(downloaded.equals(PDF_BUFFER)).toBe(true);
      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0]!.init?.method).toBe('GET');
      expect(fetchCalls[0]!.init?.signal).toBeInstanceOf(AbortSignal);
      expect(fetchCalls[0]!.url).toContain('type=private');
      expect(fetchCalls[0]!.url).toContain(`expires_at=${1_700_000_000 + 60}`);

      const denied = new CloudinaryStorage({
        cloudName: 'demo',
        apiKey: 'key',
        apiSecret: 'secret',
        client: fake.client,
        fetchImpl: async () => ({
          ok: false,
          status: 403,
          arrayBuffer: async () => new ArrayBuffer(0),
        }),
      });
      await expect(denied.downloadPrivate(VALID_KEY)).rejects.toMatchObject({
        name: 'StorageError',
        operation: 'download',
        code: 'STORAGE_DOWNLOAD_FAILED',
      });
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('membungkus error SDK saat upload dan error jaringan saat unduh', async () => {
    const failingUpload = createFakeClient({ uploadError: new Error('cloudinary down') });
    const storageUpload = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      client: failingUpload.client,
    });

    await expect(
      storageUpload.uploadPrivate(PDF_BUFFER, {
        cvId: 'cv-123',
        originalName: 'cv.pdf',
        mimeType: PDF_MIME,
      }),
    ).rejects.toMatchObject({
      name: 'StorageError',
      operation: 'upload',
      code: 'STORAGE_UPLOAD_FAILED',
    });

    const fake = createFakeClient();
    const storageFetchThrow = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      client: fake.client,
      fetchImpl: async () => {
        throw new Error('koneksi putus');
      },
    });

    await expect(storageFetchThrow.downloadPrivate(VALID_KEY)).rejects.toMatchObject({
      name: 'StorageError',
      operation: 'download',
      code: 'STORAGE_DOWNLOAD_FAILED',
    });
  });

  it('memvalidasi konfigurasi dan membaca env Cloudinary', () => {
    expect(
      () => new CloudinaryStorage({ cloudName: '', apiKey: 'k', apiSecret: 's' }),
    ).toThrowError(StorageError);
    expect(
      () =>
        new CloudinaryStorage({
          cloudName: 'demo',
          apiKey: 'k',
          apiSecret: 's',
          baseFolder: '../evil',
        }),
    ).toThrowError(StorageError);
    expect(
      () =>
        new CloudinaryStorage({
          cloudName: 'demo',
          apiKey: 'k',
          apiSecret: 's',
          defaultSignedUrlTtlSeconds: 4000,
          maxSignedUrlTtlSeconds: 3600,
        }),
    ).toThrowError(StorageError);

    expect(() => createCloudinaryStorageFromEnv({})).toThrowError(StorageError);
    const storage = createCloudinaryStorageFromEnv({
      CLOUDINARY_CLOUD_NAME: 'demo',
      CLOUDINARY_API_KEY: 'key',
      CLOUDINARY_API_SECRET: 'secret',
      CLOUDINARY_CV_FOLDER: 'bridge/cvs-custom',
      SIGNED_URL_TTL_SECONDS: 120,
    });
    expect(storage).toBeInstanceOf(CloudinaryStorage);

    const env = loadConfig({
      DATABASE_URL: 'postgresql://localhost/bridge',
      JWT_SECRET: 'secret-yang-panjangnya-minimal-32-karakter',
    });
    expect(env.CLOUDINARY_CV_FOLDER).toBe('bridge/cvs');
    expect(env.CLOUDINARY_COMPANY_LOGO_FOLDER).toBe('bridge/companies');
    expect(env.SIGNED_URL_TTL_SECONDS).toBe(300);
    expect(env.CLOUDINARY_CLOUD_NAME).toBeUndefined();
  });
});

describe('FE-BE-API-GAPS: validasi & unggah logo perusahaan (uploadPublic)', () => {
  const PNG_BUFFER = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
  ]);
  const SVG_BUFFER = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

  it('validateCompanyLogoUpload menerima PNG/SVG dan menolak ukuran/format/konten salah', () => {
    expect(
      validateCompanyLogoUpload({
        buffer: PNG_BUFFER,
        originalName: 'logo.png',
        mimeType: 'image/png',
      }),
    ).toEqual({
      extension: 'png',
      mimeType: 'image/png',
      sizeBytes: PNG_BUFFER.length,
    });
    expect(
      validateCompanyLogoUpload({
        buffer: SVG_BUFFER,
        originalName: 'logo.svg',
        mimeType: 'image/svg+xml',
      }).extension,
    ).toBe('svg');

    expectAppError(
      () =>
        validateCompanyLogoUpload({
          buffer: Buffer.alloc(MAX_COMPANY_LOGO_SIZE_BYTES + 1),
          originalName: 'logo.png',
          mimeType: 'image/png',
        }),
      413,
      'PAYLOAD_TOO_LARGE',
    );
    expectAppError(
      () =>
        validateCompanyLogoUpload({
          buffer: Buffer.from('x'),
          originalName: 'logo.gif',
          mimeType: 'image/gif',
        }),
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    );
    expectAppError(
      () =>
        validateCompanyLogoUpload({
          buffer: PNG_BUFFER,
          originalName: 'logo.png',
          mimeType: 'image/jpeg',
        }),
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    );
    expectAppError(
      () =>
        validateCompanyLogoUpload({
          buffer: Buffer.from('bukan-gambar'),
          originalName: 'logo.png',
          mimeType: 'image/png',
        }),
      422,
      'VALIDATION_ERROR',
    );
    expectAppError(
      () =>
        validateCompanyLogoUpload({
          buffer: Buffer.from('<svg><script>alert(1)</script></svg>'),
          originalName: 'logo.svg',
          mimeType: 'image/svg+xml',
        }),
      422,
      'VALIDATION_ERROR',
    );
  });

  it('CloudinaryStorage.uploadPublic mengunggah ke folder publik image dan mengembalikan URL', async () => {
    const fake = createFakeClient();
    const storage = new CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'key',
      apiSecret: 'secret',
      client: fake.client,
    });

    const uploaded = await storage.uploadPublic(PNG_BUFFER, {
      companyId: 'company-123',
      originalName: 'logo.png',
      mimeType: 'image/png',
    });
    expect(uploaded.url).toContain('https://res.cloudinary.com/demo');
    expect(uploaded.format).toBe('png');
    expect(uploaded.bytes).toBe(PNG_BUFFER.length);
    expect(fake.calls.upload[0]?.options).toMatchObject({
      resource_type: 'image',
      type: 'upload',
      folder: 'bridge/companies/company-123',
      use_filename: false,
      unique_filename: false,
    });
  });
});
