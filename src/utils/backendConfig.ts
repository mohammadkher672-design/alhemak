export interface RawBackendEnv {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  /** Vite's import.meta.env.DEV flag. Mock preview mode is allowed ONLY when true. */
  DEV?: boolean;
}

export type BackendMode = 'supabase' | 'mock' | 'unconfigured';

export interface BackendConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  useSupabase: boolean;
  mode: BackendMode;
}

const PLACEHOLDER_PATTERNS = [
  'YOUR_PROJECT_ID',
  'YOUR_SUPABASE_ANON_KEY',
  'YOUR_PROJECT',
  'MY_SUPABASE',
];

export function isRealConfigValue(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const upper = trimmed.toUpperCase();
  if (PLACEHOLDER_PATTERNS.some((pattern) => upper.includes(pattern))) {
    return false;
  }
  return true;
}

/**
 * Refuses keys that must never be shipped to the browser:
 * - Supabase secret keys (`sb_secret_...`)
 * - JWTs whose `role` claim is not `anon` (e.g. `service_role`).
 */
export function isSafeClientKey(raw?: string | null): boolean {
  if (!isRealConfigValue(raw)) return false;
  const key = raw!.trim();
  if (/^sb_secret_/i.test(key)) return false;

  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
      const payload = JSON.parse(atob(padded)) as { role?: unknown };
      if (typeof payload.role === 'string' && payload.role !== 'anon') {
        return false;
      }
    } catch {
      // Not a decodable JWT (e.g. opaque publishable key) — allowed as-is.
    }
  }
  return true;
}

export function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

export function resolveBackendConfig(env: RawBackendEnv): BackendConfig {
  const supabaseUrl = isRealConfigValue(env.VITE_SUPABASE_URL)
    ? env.VITE_SUPABASE_URL!.trim().replace(/\/$/, '')
    : '';
  const supabaseAnonKey = isSafeClientKey(env.VITE_SUPABASE_ANON_KEY)
    ? env.VITE_SUPABASE_ANON_KEY!.trim()
    : '';

  const useSupabase = Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      (supabaseUrl.startsWith('http://localhost') ||
        (supabaseUrl.startsWith('https://') && isValidHttpUrl(supabaseUrl)))
  );

  // Mock data is strictly limited to the local development environment.
  // Production builds without valid Supabase credentials stay unconfigured.
  const mode: BackendMode = useSupabase ? 'supabase' : env.DEV === true ? 'mock' : 'unconfigured';

  return {
    supabaseUrl,
    supabaseAnonKey,
    useSupabase,
    mode,
  };
}

/**
 * Extracts a safe storage object path (`<userId>/<filename>`) from a Supabase Storage
 * public URL pointing to the `media` bucket.
 */
export function extractSupabaseMediaPath(url?: string | null): string | null {
  if (!url || url.includes('..') || url.includes('\\')) return null;
  const marker = '/storage/v1/object/public/media/';
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const rawPath = url.slice(idx + marker.length).split(/[?#]/)[0];
  if (!rawPath) return null;
  const decoded = decodeURIComponent(rawPath);
  if (decoded.includes('..') || decoded.includes('\\') || decoded.startsWith('/')) {
    return null;
  }
  return decoded;
}

/**
 * Converts a safe data URL (image/webp, image/jpeg, image/png) to a Blob for Supabase Storage upload.
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  if (parts.length !== 2) {
    throw new Error('Invalid data URL');
  }
  const mimeMatch = parts[0].match(/data:(image\/(?:webp|jpeg|png));base64/i);
  if (!mimeMatch) {
    throw new Error('Unsupported image data URL format');
  }
  const mime = mimeMatch[1].toLowerCase();
  const binary = atob(parts[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}
