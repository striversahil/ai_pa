// Preview data crosses the server boundary and must never reveal credentials.
// Mask sensitive keys, interpolated secret values, and derived output strings.

export const SECRET_MASK = '••••••••';
const SENSITIVE_KEY = /secret|token|password|passwd|passcode|api[_-]?key|authorization|cookie|credential|private[_-]?key|access[_-]?key|signing[_-]?key|webhook[_-]?key|bearer/i;

export function isSecretKey(key: string): boolean {
  return SENSITIVE_KEY.test(String(key || ''));
}

export function isSecretPath(path: string): boolean {
  return String(path || '')
    .replace(/^\$json\./, '')
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .some(isSecretKey);
}

function walkSecrets(value: unknown, secret: boolean, out: Set<string>, depth = 0): void {
  if (depth > 10 || out.size >= 200) return;
  if (Array.isArray(value)) {
    for (const item of value) walkSecrets(item, secret, out, depth + 1);
    return;
  }
  if (!value || typeof value !== 'object') {
    if (secret && (typeof value === 'string' || typeof value === 'number')) {
      const text = String(value);
      if (text) out.add(text);
    }
    return;
  }
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    walkSecrets(item, secret || isSecretKey(key), out, depth + 1);
  }
}

export function collectSecretStrings(value: unknown): string[] {
  const found = new Set<string>();
  walkSecrets(value, false, found);
  return [...found].sort((a, b) => b.length - a.length);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function maskText(value: string, secrets: string[] = []): string {
  let out = String(value ?? '');
  for (const secret of secrets) {
    if (!secret) continue;
    if (secret.length >= 3) out = out.replace(new RegExp(escapeRegExp(secret), 'gi'), SECRET_MASK);
    else if (out.toLowerCase().includes(secret.toLowerCase())) return SECRET_MASK;
  }
  return out;
}

export function maskSecretObject(value: unknown, secret = false, depth = 0): unknown {
  if (depth > 12) return SECRET_MASK;
  if (Array.isArray(value)) return value.map((item) => maskSecretObject(item, secret, depth + 1));
  if (!value || typeof value !== 'object') {
    if (secret && typeof value === 'string' && value) return SECRET_MASK;
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = maskSecretObject(item, secret || isSecretKey(key), depth + 1);
  }
  return out;
}

/** Mask both sensitive keys and any secret strings embedded in derived values. */
export function maskPreviewData(value: unknown, secrets: string[] = []): unknown {
  const masked = maskSecretObject(value);
  const walk = (item: unknown, depth = 0): unknown => {
    if (depth > 12) return SECRET_MASK;
    if (typeof item === 'string') return maskText(item, secrets);
    if (Array.isArray(item)) return item.map((row) => walk(row, depth + 1));
    if (!item || typeof item !== 'object') return item;
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(item as Record<string, unknown>)) {
      out[key] = walk(child, depth + 1);
    }
    return out;
  };
  return walk(masked);
}
