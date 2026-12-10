import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { launch, launchConfig, launchRoutes, resolveLaunch, resolveOffering, approvedDestination, hiddenLaunchRoutes } from '../src/data/launch.mjs';
import { renderGuide, renderProductPage, renderNewsletterPage, productCard, newsletterInvite, freeGuideFeature, guide, guideLogText } from '../src/lib/launch-pages.mjs';
import { renderLegal } from '../src/lib/legal.mjs';
import { routeInventory } from '../scripts/route-inventory.mjs';
import { loadDecisions, syncConfig, parseDecisions } from '../scripts/legacy-redirects.mjs';
import { sharedHeaders, hostHeaders } from '../scripts/security-headers.mjs';
import { routeHead, sitemapXml } from '../scripts/site-meta.mjs';
import { restrictedPath } from '../scripts/asset-exposure.mjs';

const read = p => readFile(new URL('../' + p, import.meta.url), 'utf8');
const externalLinks = html => [...html.matchAll(/<a\b[^>]*href="(https:[^"]+)"[^>]*>/g)].map(m => m[0]);

// Synthetic, clearly fake provider configuration used only to exercise the live rendering path.
const liveConfig = {
  ...launchConfig,
  newsletter: { ...launchConfig.newsletter, state: 'live', signupUrl: 'https://forms.example.test/f/next-ruck', allowedHosts: ['forms.example.test'], providerName: 'Example Mail', senderName: 'Rucking Revolution', trackingDisabled: true },
  product: { ...launchConfig.product, state: 'live', checkoutUrl: 'https://shop.example.test/b/kit', allowedHosts: ['shop.example.test'], providerName: 'Example Shop', priceLabel: '129 NOK', priceNote: 'including VAT', sellerName: 'Example Seller', sellerDetails: 'Org. no. 000 000 000', supportEmail: 'help@example.test', withdrawalText: 'Example wording.' },
};

test('committed launch configuration fails closed: no hosted action until each offering is deliberately made live', () => {
  for (const kind of ['newsletter', 'product']) assert.notEqual(launch[kind].state, 'live', `${kind} must not be live without a reviewed launch change`);
  for (const html of [renderGuide(), renderProductPage(), renderNewsletterPage(), freeGuideFeature(), renderLegal('privacy'), renderLegal('terms')]) {
    assert.ok(!/forms\.example|shop\.example/.test(html));
  }
  assert.doesNotMatch(renderProductPage(), /href="https:/, 'no checkout link while purchase is not live');
  assert.doesNotMatch(renderNewsletterPage(), /href="https:/, 'no signup link while signup is not live');
  assert.match(renderProductPage(), /class="launch-status" role="status"/);
  assert.match(renderNewsletterPage(), /class="launch-status" role="status"/);
});

test('hidden offerings are not linked from shared placements, are excluded from the sitemap and are noindexed', () => {
  const hidden = resolveLaunch({ ...launchConfig, newsletter: { ...launchConfig.newsletter, state: 'hidden' }, product: { ...launchConfig.product, state: 'hidden' } });
  assert.equal(productCard(hidden), '');
  assert.equal(newsletterInvite(hidden), '');
  assert.ok(!renderGuide(hidden).includes(`href="${launchRoutes.newsletter}"`));
  assert.deepEqual(hiddenLaunchRoutes(hidden), [launchRoutes.product, launchRoutes.newsletter]);
  const preview = resolveLaunch({ ...launchConfig, newsletter: { ...launchConfig.newsletter, state: 'preview' }, product: { ...launchConfig.product, state: 'preview' } });
  assert.ok(productCard(preview).includes(`href="${launchRoutes.product}"`));
  assert.ok(renderGuide(preview).includes(`href="${launchRoutes.newsletter}"`));
  assert.deepEqual(hiddenLaunchRoutes(preview), []);
  assert.doesNotMatch(renderProductPage(preview), /href="https:/, 'preview never renders checkout');
});

test('live offerings render one approved outbound action with consumer details beside it', () => {
  const live = resolveLaunch(liveConfig);
  const product = renderProductPage(live);
  const productLinks = externalLinks(product);
  assert.equal(productLinks.length, 1);
  assert.match(productLinks[0], /href="https:\/\/shop\.example\.test\/b\/kit"/);
  assert.match(productLinks[0], /rel="noreferrer"/);
  const panel = product.slice(product.indexOf('id="buy"'), product.indexOf('id="support"'));
  for (const value of ['129 NOK', 'including VAT', 'Example Seller', 'Edition 1.0', 'href="/terms/#purchases"']) assert.ok(panel.includes(value), value);
  assert.ok(product.includes('mailto:help@example.test'));
  const signup = externalLinks(renderNewsletterPage(live));
  assert.equal(signup.length, 1);
  assert.match(signup[0], /href="https:\/\/forms\.example\.test\/f\/next-ruck" rel="noreferrer"/);
  assert.ok(renderNewsletterPage(live).includes('href="/privacy/#newsletter"'));
  assert.match(renderLegal('privacy', live), /id="newsletter"/);
  assert.match(renderLegal('privacy', live), /id="purchases"/);
  assert.match(renderLegal('terms', live), /id="purchases"/);
  assert.doesNotMatch(renderLegal('terms'), /id="purchases"/);
});

test('invalid live configuration stops the build instead of reaching visitors', () => {
  const hosts = ['shop.example.test'];
  for (const bad of ['http://shop.example.test/b/kit', 'https://shop.example.test/b/kit?ref=1', 'https://shop.example.test/b/kit#x', 'https://shop.example.test/b/kit?', 'https://shop.example.test/b/kit#', 'https://user:pw@shop.example.test/b/kit', 'https://shop.example.test:8443/b/kit', 'https://evil.example.test/b/kit', 'https://shop.example.test/', 'javascript:alert(1)', 'not a url', ' https://shop.example.test/b/kit']) {
    assert.throws(() => approvedDestination(bad, hosts), bad);
  }
  assert.throws(() => approvedDestination('https://shop.example.test/b/kit', []));
  assert.equal(approvedDestination('https://shop.example.test/b/kit', hosts), 'https://shop.example.test/b/kit');
  assert.throws(() => resolveOffering('product', { ...liveConfig.product, priceLabel: '' }), /priceLabel/);
  assert.throws(() => resolveOffering('product', { ...liveConfig.product, withdrawalText: ' ' }), /withdrawalText/);
  assert.throws(() => resolveOffering('product', { ...liveConfig.product, supportEmail: 'not-an-address' }), /support email/);
  assert.throws(() => resolveOffering('newsletter', { ...liveConfig.newsletter, trackingDisabled: false }), /tracking/);
  assert.throws(() => resolveOffering('newsletter', { ...liveConfig.newsletter, state: 'on' }), /Invalid newsletter state/);
  assert.throws(() => resolveLaunch({ ...launchConfig, canonicalOrigin: 'http://ruckingrevolution.org' }), /canonicalOrigin/);
});

test('free guide keeps its route, a labelled log, progressive print and a text log built from the same record', () => {
  assert.ok(routeInventory.some(r => '/' + r.path + '/' === launchRoutes.guide));
  const html = renderGuide();
  for (const step of guide.steps) assert.ok(html.includes(`id="${step.id}"`), step.id);
  assert.match(html, /<button type="button" id="print-guide"[^>]*hidden/, 'print control is revealed only when script can print');
  const rows = [...html.matchAll(/<tr>(.*?)<\/tr>/g)].slice(1);
  assert.equal(rows.length, guide.log.rows.length);
  for (const [row] of rows) {
    assert.match(row, /<th scope="row"/);
    for (const label of guide.log.columns.slice(1)) assert.ok(row.includes(`data-label="${label}"`), label);
  }
  const text = guideLogText();
  for (const label of guide.log.columns.slice(1)) assert.ok(text.includes(label), label);
  assert.ok(!/href="\/newsletter\/"/.test(renderGuide(resolveLaunch({ ...launchConfig, newsletter: { ...launchConfig.newsletter, state: 'hidden' } }))));
});

test('every legacy inventory row has one reviewed decision and redirects are single hop to real destinations', async () => {
  const research = parseDecisions(await read('docs/launch-research/migration/legacy-urls.csv')).map(r => r.legacy_path);
  const rows = await loadDecisions();
  assert.deepEqual(rows.map(r => r.legacy_path), research, 'decisions cover the research inventory in order');
  const routes = new Set([...routeInventory.map(r => r.path ? '/' + r.path + '/' : '/'), '/sitemap.xml', '/robots.txt']);
  const sources = new Set(rows.filter(r => r.decision === 'redirect').map(r => r.legacy_path));
  for (const row of rows) {
    assert.ok(['preserve', 'redirect', 'retire', 'review', 'internal-pattern'].includes(row.decision), row.legacy_path);
    assert.ok(row.basis.trim(), `basis recorded for ${row.legacy_path}`);
    if (row.decision === 'redirect') {
      assert.ok(routes.has(row.destination), `${row.legacy_path} -> ${row.destination} must exist`);
      assert.ok(!sources.has(row.destination), `redirect chain through ${row.destination}`);
      assert.notEqual(row.destination, '/', `${row.legacy_path} must not be sent to the home page`);
    } else if (row.decision === 'preserve') assert.ok(routes.has(row.legacy_path), row.legacy_path);
    else assert.equal(row.destination, '', row.legacy_path);
  }
  const config = JSON.parse(await read('vercel.json'));
  assert.deepEqual(syncConfig(config, rows), config, 'vercel.json is in step with docs/launch/legacy-url-decisions.csv');
  const existing = new Set(routeInventory.map(r => '/' + r.path));
  for (const r of config.redirects) assert.ok(!existing.has(r.source.replace(/\/$/, '')) || r.source === '/', `redirect would shadow live route ${r.source}`);
});

test('preview and alias hosts are noindexed while the canonical host stays indexable', async () => {
  const config = JSON.parse(await read('vercel.json'));
  const canonical = new URL(launch.canonicalOrigin).hostname;
  assert.equal(config.headers[1].missing[0].value, canonical);
  assert.deepEqual({ ...hostHeaders(config, canonical) }, {});
  for (const host of ['ruckrev-revisited.vercel.app', 'ruckrev-revisited-git-x.vercel.app', 'www.' + canonical, '127.0.0.1:4173']) assert.equal(hostHeaders(config, host)['x-robots-tag'], 'noindex', host);
  assert.throws(() => sharedHeaders({ headers: [config.headers[0], { ...config.headers[1], headers: [{ key: 'X-Robots-Tag', value: 'all' }] }] }), /global Vercel/);
  assert.throws(() => sharedHeaders({ headers: [config.headers[1], config.headers[0]] }), /global Vercel/);
  const page = routeHead('<head><meta name="description" content="x"/><title>t</title>', { origin: launch.canonicalOrigin, route: '/newsletter/', description: 'A & B', noindex: true });
  assert.ok(page.includes(`<link rel="canonical" href="${launch.canonicalOrigin}/newsletter/"/>`));
  assert.ok(page.includes('content="A &amp; B"'));
  assert.ok(page.includes('<meta name="robots" content="noindex"/>'));
  assert.ok(!sitemapXml(launch.canonicalOrigin, ['/']).includes('/newsletter/'));
});

test('owner-held documents and archives are never tracked in the public repository', () => {
  for (const path of ['kit.pdf', 'Sheets.DOCX', 'bundle.zip', 'owner-held/notes.md', 'a/private/b.txt']) assert.ok(restrictedPath(path), path);
  for (const path of ['public/downloads/route-brief.txt', 'docs/launch/README.md', 'privacy-notes.md']) assert.ok(!restrictedPath(path), path);
  const tracked = execFileSync('git', ['ls-files'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.deepEqual(tracked.filter(restrictedPath), []);
});
