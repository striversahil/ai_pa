// api/app-version.ts — release identity + the deployment version endpoint.
//
// CURRENT_BUILD_ID is inlined at build time from .build-meta.json (prebuild);
// postbuild writes the same id into out/version.json, served by the Pages
// Function GET /api/app-version. A Pages rollback rolls the version file back
// with the assets, so this never disagrees with the deployed frontend.
export const APP_UPDATE_EVENT = 'app-update';

export interface AppVersionInfo {
  version: string;
  buildId: string;
  builtAt?: string;
  commit?: string;
  mandatory?: boolean;
  minVersion?: string;
}

export const CURRENT_BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID || 'dev';
export const CURRENT_APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || '0.0.0';
export const CURRENT_APP_COMMIT = process.env.NEXT_PUBLIC_APP_COMMIT || '';

/** True when `a` is an older semver than `b` (prerelease suffix ignored). */
export function isVersionOlder(a: string, b: string): boolean {
  const parse = (v: string) => String(v || '').split('-')[0].split('.').map((n) => Number(n) || 0);
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d !== 0) return d < 0;
  }
  return false;
}

export async function fetchAppVersion(): Promise<AppVersionInfo | null> {
  try {
    const res = await fetch('/api/app-version', {
      cache: 'no-store',
      headers: { 'X-App-Build': CURRENT_BUILD_ID },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<AppVersionInfo>;
    if (!data || typeof data.buildId !== 'string' || !data.buildId) return null;
    return {
      version: typeof data.version === 'string' ? data.version : '0.0.0',
      buildId: data.buildId,
      builtAt: typeof data.builtAt === 'string' ? data.builtAt : undefined,
      commit: typeof data.commit === 'string' ? data.commit : undefined,
      mandatory: data.mandatory === true,
      minVersion: typeof data.minVersion === 'string' ? data.minVersion : undefined,
    };
  } catch {
    return null;
  }
}
