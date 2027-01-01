import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { AppError, MAX_COMPANY_LOGO_SIZE_BYTES } from '@bridge/shared';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_COMPANY_LOGO_SIZE_BYTES,
    files: 1,
    fields: 5,
    parts: 6,
  },
});

const singleUpload = upload.single('file');

function mapMulterError(error: multer.MulterError): AppError {
  if (error.code === 'LIMIT_FILE_SIZE') {
    return AppError.payloadTooLarge('Ukuran logo melebihi batas 2 MB', [
      { field: 'file', code: 'too_large', message: 'Ukuran maksimal 2 MB' },
    ]);
  }

  if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
    return AppError.validation('Hanya satu berkas logo yang diizinkan pada field "file"', [
      {
        field: 'file',
        code: error.code.toLowerCase(),
        message: 'Unggah satu berkas logo pada field "file"',
      },
    ]);
  }

  return AppError.validation('Unggahan logo tidak valid', [
    {
      field: 'file',
      code: error.code.toLowerCase(),
      message: error.message,
    },
  ]);
}

/**
 * Middleware multipart untuk `POST /company/logo` (field `file`, maks 2 MB).
 * Validasi format & magic bytes dilakukan oleh `validateCompanyLogoUpload`.
 */
export function uploadCompanyLogoSingle(req: Request, res: Response, next: NextFunction): void {
  singleUpload(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }

    if (error instanceof multer.MulterError) {
      next(mapMulterError(error));
      return;
    }

    next(error);
  });
}
