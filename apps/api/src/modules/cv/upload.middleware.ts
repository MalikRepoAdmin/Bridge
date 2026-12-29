import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { AppError, MAX_CV_FILE_SIZE_BYTES } from '@bridge/shared';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_CV_FILE_SIZE_BYTES,
    files: 1,
    fields: 10,
    parts: 12,
  },
});

const singleUpload = upload.single('file');

function mapMulterError(error: multer.MulterError): AppError {
  if (error.code === 'LIMIT_FILE_SIZE') {
    return AppError.payloadTooLarge('Ukuran berkas melebihi batas 5 MB', [
      { field: 'file', code: 'too_large', message: 'Ukuran maksimal 5 MB' },
    ]);
  }

  if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
    return AppError.validation('Hanya satu berkas CV yang diizinkan pada field "file"', [
      {
        field: 'file',
        code: error.code.toLowerCase(),
        message: 'Unggah satu berkas CV pada field "file"',
      },
    ]);
  }

  return AppError.validation('Unggahan berkas tidak valid', [
    {
      field: 'file',
      code: error.code.toLowerCase(),
      message: error.message,
    },
  ]);
}

/**
 * Middleware multipart untuk `POST /cvs` (field `file`, maks 5 MB).
 * Berkas disimpan di memori lalu validasi ekstensi/MIME/magic bytes dilakukan
 * oleh `validateCvUpload` di core/cv. Pelampauan 5 MB dipetakan ke 413.
 */
export function uploadCvSingle(req: Request, res: Response, next: NextFunction): void {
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
