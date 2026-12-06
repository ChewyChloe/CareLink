import * as fs from 'fs';
import * as path from 'path';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/** Where photo bytes live. Rows in the database hold only the key. */
export interface PhotoStorage {
  readonly kind: 'r2' | 'disk' | 'none';
  put(key: string, data: Buffer, mimeType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
}

export const PHOTO_STORAGE = Symbol('PHOTO_STORAGE');

/** Cloudflare R2 through its S3-compatible API. The bucket stays private; photos are served by the backend. */
export class R2PhotoStorage implements PhotoStorage {
  readonly kind = 'r2' as const;
  private readonly s3: S3Client;
  constructor(accountId: string, accessKeyId: string, secretAccessKey: string, private readonly bucket: string, endpoint?: string) {
    this.s3 = new S3Client({
      region: 'auto',
      endpoint: endpoint || `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    });
  }
  async put(key: string, data: Buffer, mimeType: string) {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: data, ContentType: mimeType }));
  }
  async get(key: string) {
    try {
      const out = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      if (!out.Body) return null;
      return Buffer.from(await out.Body.transformToByteArray());
    } catch (e: any) {
      if (e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404) return null;
      throw e;
    }
  }
  async remove(key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

/** Files on this machine: for development and tests only, since a redeploy loses them. */
export class DiskPhotoStorage implements PhotoStorage {
  readonly kind = 'disk' as const;
  constructor(private readonly dir: string) {}
  private file(key: string) {
    const f = path.resolve(this.dir, key);
    if (!f.startsWith(path.resolve(this.dir) + path.sep)) throw new Error('bad photo key');
    return f;
  }
  async put(key: string, data: Buffer) {
    const f = this.file(key);
    await fs.promises.mkdir(path.dirname(f), { recursive: true });
    await fs.promises.writeFile(f, data);
  }
  async get(key: string) {
    try { return await fs.promises.readFile(this.file(key)); } catch (e: any) { if (e?.code === 'ENOENT') return null; throw e; }
  }
  async remove(key: string) {
    await fs.promises.rm(this.file(key), { force: true });
  }
}

/** Production without R2: photos are turned off rather than kept somewhere they would be lost. */
export class NoPhotoStorage implements PhotoStorage {
  readonly kind = 'none' as const;
  async put(): Promise<void> { throw new Error('photo storage not configured'); }
  async get() { return null; }
  async remove() { /* nothing stored */ }
}

export function photoStorageFromEnv(env: NodeJS.ProcessEnv = process.env): PhotoStorage {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_ENDPOINT } = env;
  if (R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET && (R2_ACCOUNT_ID || R2_ENDPOINT)) {
    return new R2PhotoStorage(R2_ACCOUNT_ID || '', R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_ENDPOINT);
  }
  if (env.NODE_ENV === 'production' && !env.PHOTO_DIR) return new NoPhotoStorage();
  return new DiskPhotoStorage(env.PHOTO_DIR || path.join(process.cwd(), 'data', 'photos'));
}
