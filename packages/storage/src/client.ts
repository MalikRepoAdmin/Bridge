import { v2 as cloudinary } from 'cloudinary';

export interface CloudinaryUploadResult {
  public_id: string;
  format?: string;
  resource_type?: string;
  type?: string;
  secure_url?: string;
  url?: string;
  bytes?: number;
}

export interface CloudinaryDestroyResult {
  result?: string;
}

/**
 * Facade tipis atas Cloudinary SDK agar adapter dapat diuji tanpa jaringan.
 * Implementasi default memakai `cloudinary` v2.
 */
export interface CloudinaryClient {
  upload(buffer: Buffer, options: Record<string, unknown>): Promise<CloudinaryUploadResult>;
  destroy(publicId: string, options: Record<string, unknown>): Promise<CloudinaryDestroyResult>;
  privateDownloadUrl(
    publicId: string,
    format: string,
    options: Record<string, unknown>,
  ): string;
}

type SdkUploader = {
  upload(file: Buffer, options: Record<string, unknown>): Promise<CloudinaryUploadResult>;
  destroy(publicId: string, options: Record<string, unknown>): Promise<CloudinaryDestroyResult>;
};

type SdkUtils = {
  private_download_url(
    publicId: string,
    format: string,
    options: Record<string, unknown>,
  ): string;
};

export function createCloudinarySdkClient(): CloudinaryClient {
  const uploader = cloudinary.uploader as unknown as SdkUploader;
  const utils = cloudinary.utils as unknown as SdkUtils;

  return {
    upload(buffer, options) {
      return uploader.upload(buffer, options);
    },
    destroy(publicId, options) {
      return uploader.destroy(publicId, options);
    },
    privateDownloadUrl(publicId, format, options) {
      return utils.private_download_url(publicId, format, options);
    },
  };
}
