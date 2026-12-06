import { api } from '../../lib/api';

export const photoUrl = (id: string) => `/api/photos/${id}`;
const MAX_SIDE = 1600;

/**
 * Makes a phone photo small enough to send on a weak signal: at most 1600 px on the long side, as
 * JPEG. Where the browser cannot draw it (e.g. no canvas), the original file is sent and the
 * server decides.
 */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return file;
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('這張照片打不開，請換一張'); }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  return out || file;
}

/** Sends one photo to an upload address and answers with what the server returns. */
export async function uploadPhoto<T>(url: string, file: Blob): Promise<T> {
  const form = new FormData();
  form.append('photo', await shrinkPhoto(file), 'photo.jpg');
  return api<T>(url, { method: 'POST', body: form });
}
