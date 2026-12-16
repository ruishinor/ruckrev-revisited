// POST /api/lead — stores one sign-up from the email gate in the private Blob store.
// Stores only what the form collects (no IP address, no user agent).
import { createHash } from 'node:crypto';
import { put } from '@vercel/blob';

const MAX_BODY = 4096;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Best-effort per-instance rate limit (instances are reused between requests).
const hits = new Map<string, { n: number; reset: number }>();
function limited(key: string): boolean {
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const h = hits.get(key);
  if (!h || h.reset < now) {
    hits.set(key, { n: 1, reset: now + 60_000 });
    return false;
  }
  h.n++;
  return h.n > 8;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

const clean = (v: unknown, max: number) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);

export default {
  async fetch(req: Request): Promise<Response> {
    if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
    const origin = req.headers.get('origin');
    const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
    if (origin && host) {
      try {
        if (new URL(origin).host !== host) return json(403, { error: 'origin' });
      } catch {
        return json(403, { error: 'origin' });
      }
    }
    if (!(req.headers.get('content-type') || '').includes('application/json')) return json(415, { error: 'content_type' });
    const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
    // the IP is only used in memory for rate limiting, never stored
    if (limited(ip)) return json(429, { error: 'slow_down' });
    const text = await req.text();
    if (text.length > MAX_BODY) return json(413, { error: 'too_large' });
    let b: Record<string, unknown>;
    try {
      b = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return json(400, { error: 'bad_json' });
    }
    if (!b || typeof b !== 'object') return json(400, { error: 'bad_json' });
    // Honeypot field: bots fill it, people never see it. Pretend success.
    if (clean(b.website, 200)) return json(200, { ok: true });
    const name = clean(b.name, 80);
    const email = clean(b.email, 254).toLowerCase();
    if (!name || !EMAIL_RE.test(email)) return json(400, { error: 'invalid' });
    const createdAt = new Date().toISOString();
    const record = {
      name,
      email,
      marketingConsent: b.marketing === true,
      consentText: clean(b.consentText, 500),
      privacyVersion: clean(b.privacyVersion, 20),
      locale: clean(b.locale, 20),
      source: clean(b.source, 20),
      createdAt,
    };
    const id = createHash('sha256').update(email).digest('hex').slice(0, 32);
    try {
      await put(`leads/${id}/${createdAt.replace(/[:.]/g, '-')}.json`, JSON.stringify(record), {
        access: 'private',
        contentType: 'application/json',
        addRandomSuffix: true,
      });
    } catch (e) {
      console.error('lead store failed', (e as Error)?.message);
      return json(503, { error: 'store_unavailable' });
    }
    return json(200, { ok: true });
  },
};
