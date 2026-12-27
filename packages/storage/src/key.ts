import type { CvFileFormat } from '@bridge/shared';
import { InvalidStorageKeyError } from './errors.js';

export type StoredResourceType = 'raw' | 'image';
export type StoredDeliveryType = 'private' | 'authenticated';

export interface ParsedStorageKey {
  resourceType: StoredResourceType;
  deliveryType: StoredDeliveryType;
  format: CvFileFormat;
  publicId: string;
}

const KEY_PREFIX = 'cloudinary';
const ALLOWED_FORMATS: readonly CvFileFormat[] = ['pdf', 'docx'];

function assertSafePublicId(publicId: string): void {
  if (!publicId || publicId.trim() === '') {
    throw new InvalidStorageKeyError('public_id storage kosong');
  }

  const segments = publicId.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new InvalidStorageKeyError('public_id storage memuat segmen path yang tidak aman');
  }
}

/**
 * Key opaque yang disimpan di DB (`cvs.file_url`):
 * `cloudinary/{resourceType}/{deliveryType}/{format}/{publicId}`
 *
 * Metadata resource/delivery/format diperlukan agar `getSignedUrl` dan `delete`
 * dapat memanggil Cloudinary dengan parameter yang tepat hanya dari key.
 */
export function encodeStorageKey(input: ParsedStorageKey): string {
  if (input.resourceType !== 'raw' && input.resourceType !== 'image') {
    throw new InvalidStorageKeyError('resourceType storage tidak dikenal');
  }
  if (input.deliveryType !== 'private' && input.deliveryType !== 'authenticated') {
    throw new InvalidStorageKeyError('deliveryType storage tidak dikenal');
  }
  if (!ALLOWED_FORMATS.includes(input.format)) {
    throw new InvalidStorageKeyError('format storage tidak dikenal');
  }

  const publicId = input.publicId.trim().replace(/^\/+|\/+$/g, '');
  assertSafePublicId(publicId);

  return [KEY_PREFIX, input.resourceType, input.deliveryType, input.format, publicId].join('/');
}

export function parseStorageKey(key: string): ParsedStorageKey {
  if (typeof key !== 'string' || key.trim() === '') {
    throw new InvalidStorageKeyError('Storage key wajib diisi');
  }

  const segments = key.split('/');
  if (segments.length < 5 || segments[0] !== KEY_PREFIX) {
    throw new InvalidStorageKeyError('Format storage key tidak dikenal');
  }

  const resourceType = segments[1];
  const deliveryType = segments[2];
  const format = segments[3];

  if (resourceType !== 'raw' && resourceType !== 'image') {
    throw new InvalidStorageKeyError('resourceType pada storage key tidak dikenal');
  }
  if (deliveryType !== 'private' && deliveryType !== 'authenticated') {
    throw new InvalidStorageKeyError('deliveryType pada storage key tidak dikenal');
  }
  if (format !== 'pdf' && format !== 'docx') {
    throw new InvalidStorageKeyError('format pada storage key tidak dikenal');
  }

  const publicId = segments.slice(4).join('/');
  assertSafePublicId(publicId);

  return {
    resourceType,
    deliveryType,
    format,
    publicId,
  };
}
