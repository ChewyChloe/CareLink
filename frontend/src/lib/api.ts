/**
 * One way to call the backend: same-origin cookie session, JSON in and out,
 * readable Chinese errors, automatic retry of reads on flaky mobile networks.
 */
export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly offline = false) {
    super(message);
  }
}

const RETRYABLE_STATUS = new Set([502, 503, 504]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function messageFor(status: number, body: any): string {
  if (status === 401) return '登入已過期，請重新開啟 CareLink';
  if (status === 403 || status === 404) return body?.message && typeof body.message === 'string' && /[一-鿿]/.test(body.message) ? body.message : '找不到資料，或你沒有檢視權限';
  if (status === 409) return '資料已被其他人更新，請重新整理後再試';
  if (status >= 500) return '伺服器暫時無法回應，請稍後再試';
  const m = body?.message;
  if (Array.isArray(m)) return m.join('、');
  return typeof m === 'string' && m ? m : `操作失敗（${status}）`;
}

export interface ApiOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Extra attempts for GET when the network drops or the server is briefly unavailable. */
  retries?: number;
}

export async function api<T = unknown>(path: string, options: ApiOptions = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isRead = method === 'GET' || method === 'HEAD';
  const retries = options.retries ?? (isRead ? 2 : 0);
  const headers: Record<string, string> = { Accept: 'application/json', ...(options.headers as Record<string, string>) };
  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    if (options.body instanceof FormData || options.body instanceof Blob) body = options.body as BodyInit;
    else { headers['Content-Type'] = 'application/json'; body = JSON.stringify(options.body); }
  }

  for (let attempt = 0; ; attempt++) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false && attempt === 0 && !isRead) {
      throw new ApiError('目前沒有網路連線，資料尚未送出', 0, true);
    }
    let res: Response;
    try {
      res = await fetch(path, { ...options, method, headers, body, credentials: 'include' });
    } catch {
      if (attempt < retries) { await sleep(400 * 2 ** attempt); continue; }
      throw new ApiError('網路連線不穩定，請確認網路後再試', 0, true);
    }
    if (RETRYABLE_STATUS.has(res.status) && attempt < retries) { await sleep(400 * 2 ** attempt); continue; }
    const text = await res.text();
    let data: any = undefined;
    try { data = text ? JSON.parse(text) : undefined; } catch { data = text; }
    if (!res.ok) throw new ApiError(messageFor(res.status, data), res.status);
    return data as T;
  }
}
