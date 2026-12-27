import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PDF_BUFFER = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'latin1');
const DOCX_BUFFER = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from('docx-sdk-content'),
]);

interface RecordedRequest {
  method: string;
  url: string;
  body: Buffer;
}

function multipartField(body: string, name: string): string | undefined {
  const match = new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`).exec(body);
  return match?.[1];
}

function uploadFileFilename(body: string): string | undefined {
  const match = /Content-Disposition: form-data; name="file"; filename="([^"]+)"/.exec(body);
  return match?.[1];
}

describe('T-ARC-08 adapter Cloudinary dengan SDK nyata (mock HTTP lokal)', () => {
  let server: Server;
  let baseUrl = '';
  let storage: import('@bridge/storage').CloudinaryStorage;
  let storageModule: typeof import('@bridge/storage');
  let deleteResult = 'ok';
  let requests: RecordedRequest[] = [];
  let originalCloudinaryUrl: string | undefined;

  beforeAll(async () => {
    server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        const method = req.method ?? 'GET';
        const url = req.url ?? '/';
        requests.push({ method, url, body });

        const parsed = new URL(url, 'http://127.0.0.1');
        const pathname = parsed.pathname;
        const bodyText = body.toString('utf8');

        if (method === 'POST' && pathname === '/v1_1/demo/raw/upload') {
          const publicId = multipartField(bodyText, 'public_id') ?? 'missing-public-id';
          const folder = multipartField(bodyText, 'folder') ?? '';
          const filename = uploadFileFilename(bodyText) ?? 'file.pdf';
          const format = filename.split('.').pop() ?? 'pdf';
          const publicIdPath = folder ? `${folder}/${publicId}` : publicId;

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              asset_id: 'asset-sdk-1',
              public_id: publicIdPath,
              version: 123,
              version_id: 'v1',
              signature: 'mock-signature',
              width: 0,
              height: 0,
              format,
              resource_type: 'raw',
              created_at: '2026-12-27T00:00:00Z',
              tags: [],
              bytes: body.length,
              type: 'private',
              etag: 'mock-etag',
              placeholder: false,
              url: `${baseUrl}/private/${publicIdPath}`,
              secure_url: `${baseUrl}/private/${publicIdPath}`,
              original_filename: 'file',
              api_key: 'demo-key',
            }),
          );
          return;
        }

        if (method === 'POST' && pathname === '/v1_1/demo/raw/destroy') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ result: deleteResult }));
          return;
        }

        if (method === 'GET' && pathname === '/v1_1/demo/raw/download') {
          res.writeHead(200, {
            'Content-Type': 'application/pdf',
            'Content-Length': String(PDF_BUFFER.length),
          });
          res.end(PDF_BUFFER);
          return;
        }

        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: `Unhandled ${method} ${pathname}` } }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;

    originalCloudinaryUrl = process.env.CLOUDINARY_URL;
    // Set sebelum cloudinary SDK dimuat agar modul uploader memakai HTTP lokal.
    process.env.CLOUDINARY_URL = `cloudinary://demo-key:demo-secret@demo?upload_prefix=${encodeURIComponent(baseUrl)}`;

    try {
      storageModule = await import('@bridge/storage');
    } finally {
      if (originalCloudinaryUrl === undefined) {
        delete process.env.CLOUDINARY_URL;
      } else {
        process.env.CLOUDINARY_URL = originalCloudinaryUrl;
      }
    }

    storage = new storageModule.CloudinaryStorage({
      cloudName: 'demo',
      apiKey: 'demo-key',
      apiSecret: 'demo-secret',
      uploadPrefix: baseUrl,
      baseFolder: 'bridge/cvs',
      defaultSignedUrlTtlSeconds: 300,
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('uploadPrivate → getSignedUrl → downloadPrivate → delete memakai Cloudinary SDK nyata', async () => {
    requests = [];
    deleteResult = 'ok';

    const uploaded = await storage.uploadPrivate(PDF_BUFFER, {
      cvId: 'cv-sdk-1',
      originalName: 'CV Rahasia.pdf',
      mimeType: storageModule.CV_MIME_TYPES.pdf,
    });

    expect(uploaded.format).toBe('pdf');
    expect(uploaded.bytes).toBeGreaterThan(0);
    expect(uploaded.key).toMatch(
      /^cloudinary\/raw\/private\/pdf\/bridge\/cvs\/cv-sdk-1\/[0-9a-f]{32}$/,
    );
    expect(uploaded.key).not.toContain('Rahasia');
    expect(uploaded.url).toContain('/private/');

    const uploadRequest = requests.find(
      (req) => req.method === 'POST' && req.url === '/v1_1/demo/raw/upload',
    );
    expect(uploadRequest).toBeDefined();
    const uploadBody = uploadRequest!.body.toString('utf8');
    const publicId = multipartField(uploadBody, 'public_id');
    expect(publicId).toMatch(/^[0-9a-f]{32}$/);
    expect(multipartField(uploadBody, 'folder')).toBe('bridge/cvs/cv-sdk-1');
    expect(multipartField(uploadBody, 'type')).toBe('private');
    expect(uploadFileFilename(uploadBody)).toBe(`${publicId}.pdf`);
    expect(multipartField(uploadBody, 'use_filename')).toBe('0');
    expect(multipartField(uploadBody, 'unique_filename')).toBe('0');
    expect(multipartField(uploadBody, 'overwrite')).toBe('0');
    expect(multipartField(uploadBody, 'api_key')).toBe('demo-key');
    expect(multipartField(uploadBody, 'signature')).toBeTruthy();
    expect(uploadBody).not.toContain('CV Rahasia');

    const signedUrl = await storage.getSignedUrl(uploaded.key, 120);
    const signed = new URL(signedUrl);
    expect(signed.origin).toBe(baseUrl);
    expect(signed.pathname).toBe('/v1_1/demo/raw/download');
    expect(signed.searchParams.get('public_id')).toBe(
      `bridge/cvs/cv-sdk-1/${publicId}`,
    );
    expect(signed.searchParams.get('format')).toBe('pdf');
    expect(signed.searchParams.get('type')).toBe('private');
    expect(signed.searchParams.get('api_key')).toBe('demo-key');
    expect(signed.searchParams.get('signature')).toBeTruthy();
    const expiresAt = Number(signed.searchParams.get('expires_at'));
    const nowSeconds = Math.floor(Date.now() / 1000);
    expect(expiresAt).toBeGreaterThanOrEqual(nowSeconds + 115);
    expect(expiresAt).toBeLessThanOrEqual(nowSeconds + 125);

    const downloaded = await storage.downloadPrivate(uploaded.key);
    expect(downloaded.equals(PDF_BUFFER)).toBe(true);
    const downloadRequest = requests.find(
      (req) => req.method === 'GET' && req.url.startsWith('/v1_1/demo/raw/download?'),
    );
    expect(downloadRequest).toBeDefined();
    const downloadUrl = new URL(downloadRequest!.url, baseUrl);
    expect(downloadUrl.searchParams.get('type')).toBe('private');
    expect(downloadUrl.searchParams.get('public_id')).toBe(
      `bridge/cvs/cv-sdk-1/${publicId}`,
    );
    expect(downloadUrl.searchParams.get('signature')).toBeTruthy();

    await storage.delete(uploaded.key);
    const destroyRequest = requests.find(
      (req) => req.method === 'POST' && req.url === '/v1_1/demo/raw/destroy',
    );
    expect(destroyRequest).toBeDefined();
    const destroyBody = destroyRequest!.body.toString('utf8');
    expect(multipartField(destroyBody, 'public_id')).toBe(
      `bridge/cvs/cv-sdk-1/${publicId}`,
    );
    expect(multipartField(destroyBody, 'type')).toBe('private');
    expect(multipartField(destroyBody, 'invalidate')).toBe('true');
    expect(multipartField(destroyBody, 'signature')).toBeTruthy();

    deleteResult = 'not found';
    await expect(storage.delete(uploaded.key)).resolves.toBeUndefined();
    deleteResult = 'ok';
  }, 15_000);

  it('mengunggah DOCX melalui SDK dan mempertahankan format docx pada key', async () => {
    const uploaded = await storage.uploadPrivate(DOCX_BUFFER, {
      cvId: 'cv-sdk-docx',
      originalName: 'cv.docx',
      mimeType: storageModule.CV_MIME_TYPES.docx,
    });

    expect(uploaded.format).toBe('docx');
    expect(uploaded.key).toMatch(
      /^cloudinary\/raw\/private\/docx\/bridge\/cvs\/cv-sdk-docx\/[0-9a-f]{32}$/,
    );

    const uploadRequest = requests
      .filter((req) => req.method === 'POST' && req.url === '/v1_1/demo/raw/upload')
      .at(-1);
    expect(uploadRequest).toBeDefined();
    const body = uploadRequest!.body.toString('utf8');
    expect(multipartField(body, 'folder')).toBe('bridge/cvs/cv-sdk-docx');
    expect(uploadFileFilename(body)).toMatch(/^[0-9a-f]{32}\.docx$/);
    expect(multipartField(body, 'type')).toBe('private');
  }, 15_000);
});
