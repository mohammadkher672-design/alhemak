import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractSupabaseMediaPath,
  isRealConfigValue,
  isSafeClientKey,
  resolveBackendConfig,
} from './backendConfig.ts';

test('isRealConfigValue rejects empty strings and .env.example placeholders', () => {
  assert.equal(isRealConfigValue(''), false);
  assert.equal(isRealConfigValue('   '), false);
  assert.equal(isRealConfigValue(undefined), false);
  assert.equal(isRealConfigValue('https://YOUR_PROJECT_ID.supabase.co'), false);
  assert.equal(isRealConfigValue('YOUR_SUPABASE_ANON_KEY'), false);
  assert.equal(isRealConfigValue('https://abcxyz.supabase.co'), true);
});

test('isSafeClientKey rejects service_role JWTs and sb_secret keys', () => {
  const makeJwt = (payload: Record<string, unknown>) =>
    `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;
  assert.equal(isSafeClientKey(makeJwt({ role: 'anon' })), true);
  assert.equal(isSafeClientKey(makeJwt({ role: 'service_role' })), false);
  assert.equal(isSafeClientKey('sb_secret_abc123'), false);
  assert.equal(isSafeClientKey('sb_publishable_abc123'), true);
  assert.equal(isSafeClientKey('YOUR_SUPABASE_ANON_KEY'), false);
});

test('resolveBackendConfig uses mock mode ONLY in development when env vars are missing or placeholders', () => {
  const devEmpty = resolveBackendConfig({ DEV: true });
  assert.equal(devEmpty.mode, 'mock');
  assert.equal(devEmpty.useSupabase, false);

  const devPlaceholders = resolveBackendConfig({
    DEV: true,
    VITE_SUPABASE_URL: 'https://YOUR_PROJECT_ID.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'YOUR_SUPABASE_ANON_KEY',
  });
  assert.equal(devPlaceholders.mode, 'mock');
  assert.equal(devPlaceholders.useSupabase, false);
});

test('resolveBackendConfig never falls back to mock data in production', () => {
  const prodEmpty = resolveBackendConfig({});
  assert.equal(prodEmpty.mode, 'unconfigured');
  assert.equal(prodEmpty.useSupabase, false);

  const prodPlaceholders = resolveBackendConfig({
    DEV: false,
    VITE_SUPABASE_URL: 'https://YOUR_PROJECT_ID.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'YOUR_SUPABASE_ANON_KEY',
  });
  assert.equal(prodPlaceholders.mode, 'unconfigured');
  assert.equal(prodPlaceholders.useSupabase, false);
});

test('resolveBackendConfig activates supabase mode when real values are provided', () => {
  const live = resolveBackendConfig({
    DEV: false,
    VITE_SUPABASE_URL: 'https://demo1234.supabase.co/',
    VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test',
  });
  assert.equal(live.mode, 'supabase');
  assert.equal(live.useSupabase, true);
  assert.equal(live.supabaseUrl, 'https://demo1234.supabase.co');
});

test('extractSupabaseMediaPath safely extracts only public media bucket object paths', () => {
  assert.equal(
    extractSupabaseMediaPath(
      'https://demo1234.supabase.co/storage/v1/object/public/media/u_123/170000-abc.webp'
    ),
    'u_123/170000-abc.webp'
  );
  assert.equal(
    extractSupabaseMediaPath(
      'https://demo1234.supabase.co/storage/v1/object/public/media/user-99/photo_1.png?download=1'
    ),
    'user-99/photo_1.png'
  );
  assert.equal(
    extractSupabaseMediaPath(
      'https://demo1234.supabase.co/storage/v1/object/sign/id-cards/u_123/secret.webp'
    ),
    null
  );
  assert.equal(
    extractSupabaseMediaPath(
      'https://demo1234.supabase.co/storage/v1/object/public/media/../u_123/a.webp'
    ),
    null
  );
  assert.equal(extractSupabaseMediaPath(undefined), null);
});
