import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The deployment's security headers (vercel.json) must allow what the game does.
// `npm run preview` doesn't send them, so a gap only shows once deployed.
const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as {
  headers: { source: string; headers: { key: string; value: string }[] }[];
};
const csp =
  vercel.headers.find((h) => h.source === '/(.*)')?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
const directive = (name: string) =>
  (csp
    .split(';')
    .map((d) => d.trim().split(/\s+/))
    .find((d) => d[0] === name) ?? []
  ).slice(1);

describe('deployment security headers', () => {
  it('let GLTFLoader decode the textures embedded in the Blender models', () => {
    // Chrome loads embedded images with ImageBitmapLoader, a fetch() of a blob: URL,
    // which connect-src governs. Other browsers use an <img>, which img-src governs.
    expect(directive('connect-src')).toContain('blob:');
    expect(directive('img-src')).toContain('blob:');
  });

  it('let the match ticker worker start', () => {
    expect(directive('worker-src')).toContain("'self'");
  });

  it('keep scripts same-origin only', () => {
    expect(directive('script-src')).toEqual(["'self'"]);
  });
});
