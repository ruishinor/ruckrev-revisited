// Keeps vercel.json legacy redirects in step with docs/launch/legacy-url-decisions.csv.
// Usage: node scripts/legacy-redirects.mjs        (check only; exits 1 when out of date)
//        node scripts/legacy-redirects.mjs --write
import { readFile, writeFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url);

export function parseDecisions(text) {
  const rows = [];
  for (const line of text.trim().split('\n').slice(1)) {
    const cells = []; let cell = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { if (quoted && line[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; continue; }
      if (ch === ',' && !quoted) { cells.push(cell); cell = ''; continue; }
      cell += ch;
    }
    cells.push(cell);
    const [legacy_path, decision, destination, basis] = cells;
    rows.push({ legacy_path, decision, destination, basis });
  }
  return rows;
}

// One-hop permanent redirects; directory-style paths also match without the trailing slash.
export function legacyRedirects(rows) {
  const out = [];
  for (const row of rows.filter(r => r.decision === 'redirect')) {
    const sources = row.legacy_path.endsWith('/') ? [row.legacy_path, row.legacy_path.slice(0, -1)] : [row.legacy_path];
    for (const source of sources) out.push({ source, destination: row.destination, permanent: true });
  }
  return out;
}

export async function loadDecisions() {
  return parseDecisions(await readFile(new URL('docs/launch/legacy-url-decisions.csv', root), 'utf8'));
}

export function syncConfig(config, rows) {
  const legacySources = new Set(rows.map(r => r.legacy_path).flatMap(p => p.endsWith('/') ? [p, p.slice(0, -1)] : [p]));
  const kept = (config.redirects || []).filter(r => !legacySources.has(r.source));
  return { ...config, redirects: [...kept, ...legacyRedirects(rows)] };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = new URL('vercel.json', root);
  const current = await readFile(file, 'utf8');
  const next = JSON.stringify(syncConfig(JSON.parse(current), await loadDecisions()), null, 2) + '\n';
  if (process.argv.includes('--write')) { await writeFile(file, next); console.log('vercel.json legacy redirects updated.'); }
  else if (current !== next) { console.error('vercel.json legacy redirects are out of date. Run: node scripts/legacy-redirects.mjs --write'); process.exit(1); }
  else console.log('vercel.json legacy redirects match the decisions file.');
}
