import { randomBytes, randomUUID } from 'node:crypto';
import {
  AppError,
  type CompanyLogoFormat,
  type CvFileFormat,
  type FileStorage,
  type UploadPrivateMeta,
  type UploadPublicMeta,
  type UploadedPrivateFile,
  type UploadedPublicFile,
} from '@bridge/shared';
import { createCloudinarySdkClient, type CloudinaryClient, type CloudinaryDestroyResult, type CloudinaryUploadResult } from './client.js';
import { StorageError } from './errors.js';
import { encodeStorageKey, parseStorageKey } from './key.js';
import {
  MAX_COMPANY_LOGO_SIZE_BYTES,
  MAX_CV_FILE_SIZE_BYTES,
  validateCompanyLogoUpload,
  validateCvUpload,
} from './validation.js';

const DEFAULT_BASE_FOLDER = 'bridge/cvs';
const DEFAULT_LOGO_FOLDER = 'bridge/companies';
const DEFAULT_SIGNED_URL_TTL_SECONDS = 300;
const DEFAULT_MAX_SIGNED_URL_TTL_SECONDS = 3600;
const DEFAULT_DOWNLOAD_TTL_SECONDS = 60;
const DEFAULT_DOWNLOAD_TIMEOUT_MS = 15_000;
const SAFE_PATH_SEGMENT = /^[A-Za-z0-9._-]+$/;

export interface StorageFetchResponse {
  ok: boolean;
  status: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type StorageFetch = (
  input: string,
  init?: { method?: string; signal?: AbortSignal },
) => Promise<StorageFetchResponse>;

export interface CloudinaryStorageConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  /** Prefix folder akar; default `bridge/cvs`. */
  baseFolder?: string;
  /** Prefix folder logo perusahaan publik; default `bridge/companies`. */
  logoFolder?: string;
  /** TTL signed URL default (detik); default 300 (5 menit). */
  defaultSignedUrlTtlSeconds?: number;
  /** TTL signed URL maksimum (detik); default 3600. */
  maxSignedUrlTtlSeconds?: number;
  /** TTL signed URL khusus unduhan worker (detik); default 60. */
  downloadTtlSeconds?: number;
  /** Batas waktu unduh buffer (ms); default 15000. */
  downloadTimeoutMs?: number;
  /** Batas ukuran berkas CV (byte); default 5 MB. */
  maxFileSizeBytes?: number;
  /** Override upload prefix Cloudinary (mis. mock server saat pengujian). */
  uploadPrefix?: string;
  /** Client Cloudinary kustom untuk pengujian. */
  client?: CloudinaryClient;
  /** Implementasi fetch kustom untuk `downloadPrivate` (pengujian). */
  fetchImpl?: StorageFetch;
  /** Hook opsional pemindaian malware sebelum upload (NFR-SEC-06). */
  scanBuffer?: (buffer: Buffer, meta: UploadPrivateMeta) => void | Promise<void>;
}

function validateFolderPath(path: string, operation: 'config' | 'upload'): string {
  const trimmed = path.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed) {
    throw new StorageError(operation, 'Folder storage tidak boleh kosong', {
      code: operation === 'config' ? 'INVALID_STORAGE_CONFIG' : 'INVALID_STORAGE_FOLDER',
    });
  }

  const segments = trimmed.split('/');
  if (
    segments.some(
      (segment) =>
        segment.length === 0 ||
        segment === '.' ||
        segment === '..' ||
        !SAFE_PATH_SEGMENT.test(segment),
    )
  ) {
    throw new StorageError(
      operation,
      'Folder storage memuat segmen path yang tidak aman',
      {
        code: operation === 'config' ? 'INVALID_STORAGE_CONFIG' : 'INVALID_STORAGE_FOLDER',
      },
    );
  }

  return segments.join('/');
}

function assertPositiveInteger(value: number, name: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new StorageError('config', `${name} harus bilangan bulat positif`, {
      code: 'INVALID_STORAGE_CONFIG',
    });
  }
}

/**
 * Adapter Cloudinary untuk `FileStorage` (TRD-00 §7):
 * - upload privat (`resource_type: 'raw'`, `type: 'private'`) di folder `bridge/cvs/{cvId}`
 * - nama berkas acak (32 hex), tanpa nama asli pengguna (NFR-SEC-06)
 * - signed URL berumur pendek via `private_download_url`
 * - hapus idempoten via `uploader.destroy`
 * - unduh buffer privat untuk worker
 */
export class CloudinaryStorage implements FileStorage {
  private readonly client: CloudinaryClient;
  private readonly fetchImpl: StorageFetch;
  private readonly baseOptions: Readonly<Record<string, unknown>>;
  private readonly baseFolder: string;
  private readonly logoFolder: string;
  private readonly defaultSignedUrlTtlSeconds: number;
  private readonly maxSignedUrlTtlSeconds: number;
  private readonly downloadTtlSeconds: number;
  private readonly downloadTimeoutMs: number;
  private readonly maxFileSizeBytes: number;
  private readonly scanBuffer?: CloudinaryStorageConfig['scanBuffer'];

  constructor(config: CloudinaryStorageConfig) {
    const cloudName = config.cloudName?.trim();
    const apiKey = config.apiKey?.trim();
    const apiSecret = config.apiSecret?.trim();

    if (!cloudName || !apiKey || !apiSecret) {
      throw new StorageError(
        'config',
        'cloudName, apiKey, dan apiSecret Cloudinary wajib diisi',
        { code: 'INVALID_STORAGE_CONFIG' },
      );
    }

    this.baseFolder = validateFolderPath(config.baseFolder ?? DEFAULT_BASE_FOLDER, 'config');
    this.logoFolder = validateFolderPath(config.logoFolder ?? DEFAULT_LOGO_FOLDER, 'config');

    this.defaultSignedUrlTtlSeconds =
      config.defaultSignedUrlTtlSeconds ?? DEFAULT_SIGNED_URL_TTL_SECONDS;
    this.maxSignedUrlTtlSeconds =
      config.maxSignedUrlTtlSeconds ?? DEFAULT_MAX_SIGNED_URL_TTL_SECONDS;
    this.downloadTtlSeconds = config.downloadTtlSeconds ?? DEFAULT_DOWNLOAD_TTL_SECONDS;
    this.downloadTimeoutMs = config.downloadTimeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS;
    this.maxFileSizeBytes = config.maxFileSizeBytes ?? MAX_CV_FILE_SIZE_BYTES;

    assertPositiveInteger(this.defaultSignedUrlTtlSeconds, 'defaultSignedUrlTtlSeconds');
    assertPositiveInteger(this.maxSignedUrlTtlSeconds, 'maxSignedUrlTtlSeconds');
    assertPositiveInteger(this.downloadTtlSeconds, 'downloadTtlSeconds');
    assertPositiveInteger(this.downloadTimeoutMs, 'downloadTimeoutMs');
    assertPositiveInteger(this.maxFileSizeBytes, 'maxFileSizeBytes');

    if (this.defaultSignedUrlTtlSeconds > this.maxSignedUrlTtlSeconds) {
      throw new StorageError(
        'config',
        'defaultSignedUrlTtlSeconds tidak boleh melebihi maxSignedUrlTtlSeconds',
        { code: 'INVALID_STORAGE_CONFIG' },
      );
    }

    const baseOptions: Record<string, unknown> = {
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    };

    if (config.uploadPrefix?.trim()) {
      baseOptions.upload_prefix = config.uploadPrefix.trim().replace(/\/+$/g, '');
    }

    this.baseOptions = Object.freeze(baseOptions);
    this.client = config.client ?? createCloudinarySdkClient();
    this.fetchImpl =
      config.fetchImpl ??
      ((globalThis.fetch as unknown as StorageFetch | undefined) ?? (() => {
        return Promise.reject(new Error('fetch tidak tersedia di runtime ini'));
      }));
    this.scanBuffer = config.scanBuffer;
  }

  private resolveFolder(meta: UploadPrivateMeta): string {
    const segments = [this.baseFolder];

    if (meta.cvId !== undefined) {
      const cvId = meta.cvId.trim();
      if (
        !cvId ||
        cvId === '.' ||
        cvId === '..' ||
        !SAFE_PATH_SEGMENT.test(cvId)
      ) {
        throw new StorageError('upload', 'cvId tidak valid untuk folder storage', {
          code: 'INVALID_STORAGE_FOLDER',
        });
      }
      segments.push(cvId);
    }

    if (meta.folder !== undefined) {
      segments.push(validateFolderPath(meta.folder, 'upload'));
    }

    if (meta.cvId === undefined && meta.folder === undefined) {
      segments.push(randomUUID());
    }

    return segments.join('/');
  }

  private resolveTtl(ttlSec?: number): number {
    const ttl = ttlSec ?? this.defaultSignedUrlTtlSeconds;
    if (!Number.isInteger(ttl) || ttl <= 0) {
      throw new StorageError('sign', 'TTL signed URL harus bilangan bulat positif', {
        code: 'INVALID_SIGNED_URL_TTL',
      });
    }
    if (ttl > this.maxSignedUrlTtlSeconds) {
      throw new StorageError(
        'sign',
        `TTL signed URL maksimal ${this.maxSignedUrlTtlSeconds} detik`,
        { code: 'INVALID_SIGNED_URL_TTL' },
      );
    }
    return ttl;
  }

  private resolveLogoFolder(meta: UploadPublicMeta): string {
    const segments = [this.logoFolder];

    if (meta.companyId !== undefined) {
      const companyId = meta.companyId.trim();
      if (
        !companyId ||
        companyId === '.' ||
        companyId === '..' ||
        !SAFE_PATH_SEGMENT.test(companyId)
      ) {
        throw new StorageError('upload', 'companyId tidak valid untuk folder logo', {
          code: 'INVALID_STORAGE_FOLDER',
        });
      }
      segments.push(companyId);
    }

    if (meta.folder !== undefined) {
      segments.push(validateFolderPath(meta.folder, 'upload'));
    }

    if (meta.companyId === undefined && meta.folder === undefined) {
      segments.push(randomUUID());
    }

    return segments.join('/');
  }

  private normalizeFormat(format: string | undefined, fallback: CvFileFormat): CvFileFormat {
    const normalized = format?.trim().toLowerCase();
    if (normalized === 'pdf' || normalized === 'docx') {
      return normalized;
    }
    return fallback;
  }

  async uploadPrivate(buffer: Buffer, meta: UploadPrivateMeta = {}): Promise<UploadedPrivateFile> {
    const validation = validateCvUpload({
      buffer,
      originalName: meta.originalName,
      mimeType: meta.mimeType,
      extension: meta.extension,
      maxSizeBytes: this.maxFileSizeBytes,
    });

    if (this.scanBuffer) {
      try {
        await this.scanBuffer(buffer, meta);
      } catch (err) {
        if (err instanceof AppError || err instanceof StorageError) {
          throw err;
        }
        throw new StorageError('scan', 'Berkas ditolak oleh pemindaian malware', {
          code: 'MALWARE_SCAN_FAILED',
          cause: err,
        });
      }
    }

    const folder = this.resolveFolder(meta);
    const randomName = randomBytes(16).toString('hex');
    const filename = `${randomName}.${validation.extension}`;

    let response: CloudinaryUploadResult;
    try {
      response = await this.client.upload(buffer, {
        ...this.baseOptions,
        resource_type: 'raw',
        type: 'private',
        folder,
        public_id: randomName,
        filename,
        use_filename: false,
        unique_filename: false,
        overwrite: false,
      });
    } catch (err) {
      if (err instanceof AppError || err instanceof StorageError) {
        throw err;
      }
      throw new StorageError('upload', 'Gagal mengunggah berkas ke Cloudinary', {
        code: 'STORAGE_UPLOAD_FAILED',
        cause: err,
      });
    }

    if (!response || typeof response.public_id !== 'string' || response.public_id.trim() === '') {
      throw new StorageError('upload', 'Respons Cloudinary tidak memuat public_id', {
        code: 'STORAGE_UPLOAD_FAILED',
      });
    }

    const url = response.secure_url ?? response.url;
    if (!url) {
      throw new StorageError('upload', 'Respons Cloudinary tidak memuat URL berkas', {
        code: 'STORAGE_UPLOAD_FAILED',
      });
    }

    const format = this.normalizeFormat(response.format, validation.extension);
    const resourceType = response.resource_type === 'image' ? 'image' : 'raw';
    const deliveryType = response.type === 'authenticated' ? 'authenticated' : 'private';
    const key = encodeStorageKey({
      resourceType,
      deliveryType,
      format,
      publicId: response.public_id.trim(),
    });

    return {
      key,
      url,
      format,
      bytes: typeof response.bytes === 'number' && response.bytes >= 0 ? response.bytes : buffer.length,
    };
  }

  async uploadPublic(
    buffer: Buffer,
    meta: UploadPublicMeta = {},
  ): Promise<UploadedPublicFile> {
    const validation = validateCompanyLogoUpload({
      buffer,
      originalName: meta.originalName,
      mimeType: meta.mimeType,
      extension: meta.extension,
      maxSizeBytes: MAX_COMPANY_LOGO_SIZE_BYTES,
    });

    if (this.scanBuffer) {
      try {
        await this.scanBuffer(buffer, meta);
      } catch (err) {
        if (err instanceof AppError || err instanceof StorageError) {
          throw err;
        }
        throw new StorageError('scan', 'Berkas ditolak oleh pemindaian malware', {
          code: 'MALWARE_SCAN_FAILED',
          cause: err,
        });
      }
    }

    const folder = this.resolveLogoFolder(meta);
    const randomName = randomBytes(16).toString('hex');
    const filename = `${randomName}.${validation.extension}`;

    let response: CloudinaryUploadResult;
    try {
      response = await this.client.upload(buffer, {
        ...this.baseOptions,
        resource_type: 'image',
        type: 'upload',
        folder,
        public_id: randomName,
        filename,
        use_filename: false,
        unique_filename: false,
        overwrite: false,
      });
    } catch (err) {
      if (err instanceof AppError || err instanceof StorageError) {
        throw err;
      }
      throw new StorageError('upload', 'Gagal mengunggah logo ke Cloudinary', {
        code: 'STORAGE_UPLOAD_FAILED',
        cause: err,
      });
    }

    if (!response || typeof response.public_id !== 'string' || response.public_id.trim() === '') {
      throw new StorageError('upload', 'Respons Cloudinary tidak memuat public_id', {
        code: 'STORAGE_UPLOAD_FAILED',
      });
    }

    const url = response.secure_url ?? response.url;
    if (!url) {
      throw new StorageError('upload', 'Respons Cloudinary tidak memuat URL logo', {
        code: 'STORAGE_UPLOAD_FAILED',
      });
    }

    const format: CompanyLogoFormat = validation.extension;
    return {
      key: response.public_id.trim(),
      url,
      format,
      bytes:
        typeof response.bytes === 'number' && response.bytes >= 0 ? response.bytes : buffer.length,
    };
  }

  async getSignedUrl(key: string, ttlSec?: number): Promise<string> {
    const parsed = parseStorageKey(key);
    const ttl = this.resolveTtl(ttlSec);
    const expiresAt = Math.floor(Date.now() / 1000) + ttl;

    try {
      return this.client.privateDownloadUrl(parsed.publicId, parsed.format, {
        ...this.baseOptions,
        resource_type: parsed.resourceType,
        type: parsed.deliveryType,
        expires_at: expiresAt,
        attachment: false,
      });
    } catch (err) {
      if (err instanceof StorageError) {
        throw err;
      }
      throw new StorageError('sign', 'Gagal membuat signed URL Cloudinary', {
        code: 'STORAGE_SIGN_FAILED',
        cause: err,
      });
    }
  }

  async delete(key: string): Promise<void> {
    const parsed = parseStorageKey(key);

    let response: CloudinaryDestroyResult;
    try {
      response = await this.client.destroy(parsed.publicId, {
        ...this.baseOptions,
        resource_type: parsed.resourceType,
        type: parsed.deliveryType,
        invalidate: true,
      });
    } catch (err) {
      throw new StorageError('delete', 'Gagal menghapus berkas dari Cloudinary', {
        code: 'STORAGE_DELETE_FAILED',
        cause: err,
      });
    }

    const result = response?.result;
    if (result !== undefined && result !== 'ok' && result !== 'not found') {
      throw new StorageError(
        'delete',
        `Cloudinary mengembalikan hasil penghapusan tidak terduga: ${result}`,
        { code: 'STORAGE_DELETE_FAILED' },
      );
    }
  }

  async downloadPrivate(key: string): Promise<Buffer> {
    const ttl = Math.min(this.downloadTtlSeconds, this.maxSignedUrlTtlSeconds);
    const url = await this.getSignedUrl(key, ttl);

    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        signal: AbortSignal.timeout(this.downloadTimeoutMs),
      });

      if (!response.ok) {
        throw new StorageError(
          'download',
          `Gagal mengunduh berkas privat (HTTP ${response.status})`,
          { code: 'STORAGE_DOWNLOAD_FAILED' },
        );
      }

      return Buffer.from(await response.arrayBuffer());
    } catch (err) {
      if (err instanceof StorageError) {
        throw err;
      }
      throw new StorageError('download', 'Gagal mengunduh berkas privat dari storage', {
        code: 'STORAGE_DOWNLOAD_FAILED',
        cause: err,
      });
    }
  }
}

export interface CloudinaryStorageEnv {
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  CLOUDINARY_CV_FOLDER?: string;
  CLOUDINARY_COMPANY_LOGO_FOLDER?: string;
  SIGNED_URL_TTL_SECONDS?: number;
}

export type CloudinaryStorageEnvExtras = Omit<
  CloudinaryStorageConfig,
  'cloudName' | 'apiKey' | 'apiSecret' | 'baseFolder' | 'defaultSignedUrlTtlSeconds'
>;

export function createCloudinaryStorageFromEnv(
  env: CloudinaryStorageEnv,
  extras: CloudinaryStorageEnvExtras = {},
): CloudinaryStorage {
  const cloudName = env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = env.CLOUDINARY_API_SECRET?.trim();

  if (!cloudName || !apiKey || !apiSecret) {
    throw new StorageError(
      'config',
      'CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, dan CLOUDINARY_API_SECRET wajib diisi',
      { code: 'INVALID_STORAGE_CONFIG' },
    );
  }

  return new CloudinaryStorage({
    cloudName,
    apiKey,
    apiSecret,
    baseFolder: env.CLOUDINARY_CV_FOLDER,
    logoFolder: env.CLOUDINARY_COMPANY_LOGO_FOLDER,
    defaultSignedUrlTtlSeconds: env.SIGNED_URL_TTL_SECONDS,
    ...extras,
  });
}
