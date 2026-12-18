import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { transpileModule } from 'typescript';

// Execute the actual function source without starting Deno or sending email.
const source = readFileSync('supabase/functions/auth-email-hook/index.ts', 'utf8');
const body = source.slice(source.indexOf('function officialUrl('), source.indexOf('async function recoveryContext('));
const compiled = transpileModule(body, {}).outputText;
const officialUrl = new Function('SITE_URL', `${compiled}; return officialUrl;`)('https://operixdispatch.com') as (url: string, recovery?: boolean) => string;

describe('recovery email destination', () => {
  it.each([
    '',
    '&redirect_to=https%3A%2F%2Foperixdispatch.com',
    '&redirect_to=https%3A%2F%2Fdespacho.lovable.app%2F',
    '&redirect_to=https%3A%2F%2Foperixdispatch.com%2Freset-password',
  ])('always targets the password form without modifying the verification token: %s', (redirect) => {
    const url = new URL(officialUrl(`https://auth.example.test/auth/v1/verify?token=test-only&type=recovery${redirect}`, true));
    expect(url.searchParams.get('redirect_to')).toBe('https://operixdispatch.com/reset-password');
    expect(url.searchParams.get('token')).toBe('test-only');
    expect(url.searchParams.get('type')).toBe('recovery');
    expect(url.origin + url.pathname).toBe('https://auth.example.test/auth/v1/verify');
  });
  it('keeps invitation destinations unchanged', () => {
    const url = new URL(officialUrl('https://auth.example.test/auth/v1/verify?type=invite&redirect_to=https%3A%2F%2Foperixdispatch.com%2Finvite%2Ftest'));
    expect(url.searchParams.get('redirect_to')).toBe('https://operixdispatch.com/invite/test');
  });
});