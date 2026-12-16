import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.mock('@vercel/blob', () => ({
  put: vi.fn(async (path: string, body: string) => {
    const p = `${path.replace(/\.json$/, '')}-r${store.size}.json`;
    store.set(p, body);
    return { url: `https://x.private.blob.vercel-storage.com/${p}`, pathname: p };
  }),
  list: vi.fn(async ({ prefix }: { prefix: string }) => ({
    blobs: [...store.keys()].filter((k) => k.startsWith(prefix)).map((k) => ({ url: `https://x.private.blob.vercel-storage.com/${k}`, pathname: k })),
    hasMore: false,
  })),
  get: vi.fn(async (url: string) => {
    const k = url.replace('https://x.private.blob.vercel-storage.com/', '');
    const body = store.get(k);
    if (!body) return null;
    return { statusCode: 200, stream: new Response(body).body, blob: {} };
  }),
  del: vi.fn(async (urls: string[]) => {
    for (const u of urls) store.delete(u.replace('https://x.private.blob.vercel-storage.com/', ''));
  }),
}));

const lead = (await import('../api/lead')).default;
const leads = (await import('../api/leads')).default;

const post = (body: unknown, headers: Record<string, string> = {}) =>
  lead.fetch(
    new Request('https://game.example/api/lead', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'game.example', origin: 'https://game.example', 'x-forwarded-for': `10.0.0.${Math.floor(Math.random() * 250)}`, ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

const valid = { name: 'Ada Rucker', email: 'Ada@Example.com', marketing: true, consentText: 'Yes, email me…', privacyVersion: '2026-12-16', locale: 'en-GB', source: 'direct' };

describe('POST /api/lead', () => {
  beforeEach(() => store.clear());

  it('stores a valid sign-up without IP or user agent', async () => {
    const res = await post(valid);
    expect(res.status).toBe(200);
    expect(store.size).toBe(1);
    const [path, body] = [...store.entries()][0];
    expect(path.startsWith('leads/')).toBe(true);
    const rec = JSON.parse(body);
    expect(rec.email).toBe('ada@example.com');
    expect(rec.marketingConsent).toBe(true);
    expect(rec.createdAt).toMatch(/^\d{4}-/);
    expect(JSON.stringify(rec)).not.toContain('10.0.0.');
  });

  it('rejects bad input, other origins and wrong methods', async () => {
    expect((await post({ ...valid, email: 'nope' })).status).toBe(400);
    expect((await post({ ...valid, name: '' })).status).toBe(400);
    expect((await post('{bad json')).status).toBe(400);
    expect((await post(valid, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await post(valid, { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await post({ ...valid, name: 'x'.repeat(5000) })).status).toBe(413);
    const get = await lead.fetch(new Request('https://game.example/api/lead'));
    expect(get.status).toBe(405);
    expect(store.size).toBe(0);
  });

  it('treats marketing as opt-in only', async () => {
    await post({ ...valid, marketing: 'yes' });
    const rec = JSON.parse([...store.values()][0]);
    expect(rec.marketingConsent).toBe(false);
  });

  it('silently drops honeypot submissions', async () => {
    const res = await post({ ...valid, website: 'http://spam.example' });
    expect(res.status).toBe(200);
    expect(store.size).toBe(0);
  });

  it('rate limits bursts from one address', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await post(valid, { 'x-forwarded-for': '192.0.2.7' })).status);
    expect(codes.slice(0, 8).every((c) => c === 200)).toBe(true);
    expect(codes.at(-1)).toBe(429);
  });
});

describe('/api/leads admin export', () => {
  beforeEach(() => {
    store.clear();
    process.env.LEADS_ADMIN_KEY = 'k'.repeat(32);
  });
  const call = (method: string, q = '', key = 'k'.repeat(32)) =>
    leads.fetch(new Request(`https://game.example/api/leads${q}`, { method, headers: key ? { authorization: `Bearer ${key}` } : {} }));

  it('requires the admin key', async () => {
    expect((await call('GET', '', '')).status).toBe(401);
    expect((await call('GET', '', 'wrong-key-wrong-key-wrong')).status).toBe(401);
  });

  it('exports the latest record per email as CSV and erases on request', async () => {
    await post({ ...valid, marketing: false });
    await new Promise((r) => setTimeout(r, 5));
    await post({ ...valid, marketing: true });
    await post({ ...valid, email: 'bob@example.com', name: '=HYPERLINK("x")' });
    const res = await call('GET');
    expect(res.status).toBe(200);
    const csv = await res.text();
    const lines = csv.trim().split('\r\n');
    expect(lines.length).toBe(3);
    expect(csv).toContain('"ada@example.com","true"');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    const all = await (await call('GET', '?all=1&format=json')).json();
    expect(all.length).toBe(3);
    const del = await (await call('DELETE', '?email=ADA@example.com')).json();
    expect(del.deleted).toBe(2);
    const left = await (await call('GET', '?format=json')).json();
    expect(left.map((l: { email: string }) => l.email)).toEqual(['bob@example.com']);
  });
});
