// Admin endpoint for the email-gate sign-ups (private). Requires the LEADS_ADMIN_KEY
// environment variable, sent as "Authorization: Bearer <key>".
//
//   GET    /api/leads               -> CSV, latest record per email
//   GET    /api/leads?format=json   -> JSON
//   GET    /api/leads?all=1         -> every record (full consent history)
//   DELETE /api/leads?email=x@y.z   -> erase everything stored for that email
import { createHash, timingSafeEqual } from 'node:crypto';
import { del, get, list } from '@vercel/blob';

interface Lead {
  name: string;
  email: string;
  marketingConsent: boolean;
  consentText: string;
  privacyVersion: string;
  locale: string;
  source: string;
  createdAt: string;
}

function authorized(req: Request): boolean {
  const key = process.env.LEADS_ADMIN_KEY || '';
  if (key.length < 16) return false;
  const auth = req.headers.get('authorization') || '';
  const given = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(key).digest();
  return given.length > 0 && timingSafeEqual(a, b);
}

async function allBlobs(prefix: string) {
  const out: { url: string; pathname: string }[] = [];
  let cursor: string | undefined;
  do {
    const r = await list({ prefix, cursor, limit: 1000 });
    out.push(...r.blobs.map((b) => ({ url: b.url, pathname: b.pathname })));
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out;
}

async function readLead(url: string): Promise<Lead | null> {
  const r = await get(url, { access: 'private', useCache: false });
  if (!r || r.statusCode !== 200) return null;
  try {
    return JSON.parse(await new Response(r.stream).text()) as Lead;
  } catch {
    return null;
  }
}

function csvCell(v: unknown): string {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return `"${s.replace(/"/g, '""')}"`;
}

const noStore = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };

export default {
  async fetch(req: Request): Promise<Response> {
    if (!authorized(req)) {
      return new Response('Unauthorized', { status: 401, headers: { ...noStore, 'www-authenticate': 'Bearer' } });
    }
    const url = new URL(req.url);
    if (req.method === 'DELETE') {
      const email = (url.searchParams.get('email') || '').trim().toLowerCase();
      if (!email) return Response.json({ error: 'email required' }, { status: 400, headers: noStore });
      const id = createHash('sha256').update(email).digest('hex').slice(0, 32);
      const blobs = await allBlobs(`leads/${id}/`);
      if (blobs.length) await del(blobs.map((b) => b.url));
      return Response.json({ deleted: blobs.length }, { headers: noStore });
    }
    if (req.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: noStore });

    const blobs = await allBlobs('leads/');
    const leads: Lead[] = [];
    for (let i = 0; i < blobs.length; i += 16) {
      const batch = await Promise.all(blobs.slice(i, i + 16).map((b) => readLead(b.url)));
      for (const l of batch) if (l) leads.push(l);
    }
    leads.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    let rows = leads;
    if (url.searchParams.get('all') !== '1') {
      const latest = new Map<string, Lead>();
      for (const l of leads) latest.set(l.email, l);
      rows = [...latest.values()];
    }
    if (url.searchParams.get('format') === 'json') return Response.json(rows, { headers: noStore });
    const cols: (keyof Lead)[] = ['createdAt', 'name', 'email', 'marketingConsent', 'consentText', 'privacyVersion', 'locale', 'source'];
    const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\r\n');
    return new Response(csv, {
      headers: {
        ...noStore,
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="ruck-rush-signups-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  },
};
