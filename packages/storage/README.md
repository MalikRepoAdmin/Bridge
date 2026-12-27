# `@bridge/storage`

Adapter penyimpanan berkas privat `backend-api` (T-ARC-08, TRD-00 §7) dengan
Cloudinary SDK. Port `FileStorage` didefinisikan netral di `@bridge/shared`
sehingga modul `core/*` tidak bergantung langsung pada Cloudinary.

## Kontrak port (`FileStorage`)

```ts
interface FileStorage {
  uploadPrivate(buffer: Buffer, meta: UploadPrivateMeta): Promise<UploadedPrivateFile>;
  getSignedUrl(key: string, ttlSec?: number): Promise<string>;
  delete(key: string): Promise<void>;
  downloadPrivate?(key: string): Promise<Buffer>;
}
```

- `uploadPrivate`: validasi ukuran/MIME/magic bytes, upload privat ke folder
  `bridge/cvs/{cvId}` (atau subfolder aman), nama acak 32 hex, mengembalikan
  `{ key, url, format, bytes }`. `url` adalah URL internal Cloudinary dan **tidak
  boleh** dikirim langsung ke frontend; gunakan `getSignedUrl`.
- `getSignedUrl`: signed URL berumur pendek via `private_download_url`
  (default 300 detik / 5 menit, maksimum 3600 detik).
- `delete`: hapus aset Cloudinary secara idempoten (`ok` maupun `not found`
  dianggap sukses); dipanggil saat CV dihapus permanen / akun dihapus
  (NFR-PRV-04).
- `downloadPrivate`: mengunduh buffer privat via signed URL untuk diproses
  worker (mis. ekstraksi teks CV, TRD-03 §5.2).

## Validasi upload CV

`validateCvUpload()` (dipakai juga oleh `uploadPrivate` sebelum mengirim ke
Cloudinary):

| Pemeriksaan | Aturan | Galat |
|---|---|---|
| Ukuran | maksimal 5 MB (`5 * 1024 * 1024` byte) | `413 PAYLOAD_TOO_LARGE` |
| Ekstensi | hanya `.pdf` / `.docx` | `415 UNSUPPORTED_MEDIA_TYPE` |
| MIME | `application/pdf` atau `application/vnd.openxmlformats-officedocument.wordprocessingml.document` sesuai ekstensi (bila dikirim klien) | `415 UNSUPPORTED_MEDIA_TYPE` |
| Magic bytes | `%PDF-` untuk PDF, `PK\x03\x04` untuk DOCX; harus cocok dengan ekstensi | `422 VALIDATION_ERROR` |
| Berkas kosong | buffer wajib berisi | `422 VALIDATION_ERROR` |

Hook opsional `scanBuffer` dapat disediakan untuk pemindaian malware sebelum
upload (NFR-SEC-06); bila melempar error, upload dibatalkan.

## Format key opaque

Key yang disimpan di `cvs.file_url` berbentuk
`cloudinary/{resourceType}/{deliveryType}/{format}/{publicId}` sehingga
`getSignedUrl` dan `delete` dapat memanggil Cloudinary dengan parameter tepat
tanpa menyimpan metadata terpisah. Key tidak memuat nama asli pengguna.

## Konfigurasi environment

| Variabel | Default | Keterangan |
|---|---|---|
| `CLOUDINARY_CLOUD_NAME` | (wajib saat adapter dipakai) | Cloud name Cloudinary |
| `CLOUDINARY_API_KEY` | (wajib saat adapter dipakai) | API key |
| `CLOUDINARY_API_SECRET` | (wajib saat adapter dipakai) | API secret (jangan di-commit) |
| `CLOUDINARY_CV_FOLDER` | `bridge/cvs` | Prefix folder privat CV |
| `SIGNED_URL_TTL_SECONDS` | `300` | TTL signed URL (maks 3600) |

Gunakan `createCloudinaryStorageFromEnv(env)` untuk membuat adapter dari
environment backend-api. Delivery menggunakan `resource_type: 'raw'` dan
`type: 'private'` sehingga berkas tidak dapat diakses publik tanpa signature
dan terenkripsi at-rest di Cloudinary (NFR-PRV-05).
