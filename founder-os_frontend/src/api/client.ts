const API_BASE = '/api';

/** Tolerate a leading "/api" so a caller passing a full path can't double
 *  the prefix (/api/api/... once 404'd every role save). */
function joinPath(path: string): string {
  return `${API_BASE}${path.startsWith('/api/') ? path.slice(4) : path}`;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && options?.body instanceof FormData;
  const res = await fetch(joinPath(path), {
    ...options,
    headers: isForm ? options?.headers : { 'Content-Type': 'application/json', ...options?.headers },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    const error = new Error(err.error || `HTTP ${res.status}`);
    if (Array.isArray(err.errors)) (error as any).errors = err.errors;
    throw error;
  }
  return res.json();
}

/** POST whose response arrives as server-sent events (backend: http.ts#eventStream). */
export async function* streamPost<T>(path: string, body: object, signal?: AbortSignal): AsyncGenerator<T> {
  const res = await fetch(joinPath(path), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  const reader = res.body.getReader(), decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const messages = buffer.split('\n\n');
      buffer = messages.pop() ?? '';
      for (const message of messages) if (message.startsWith('data: ')) yield JSON.parse(message.slice(6)) as T;
      if (done) return;
    }
  } finally { void reader.cancel().catch(() => undefined); }
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: any) => request<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: any) => request<T>(path, { method: 'PUT', body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: any) => request<T>(path, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  /** Multipart upload — no JSON Content-Type so the browser sets the boundary. */
  upload: <T>(path: string, form: FormData) => request<T>(path, { method: 'POST', body: form }),
};
