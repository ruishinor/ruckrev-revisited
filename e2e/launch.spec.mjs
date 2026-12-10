import { test, expect } from '@playwright/test';

const noOverflow = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test('free guide reads on phone and desktop, reveals print with script and keeps the log labelled', async ({ page }) => {
  const external = [];
  page.on('request', r => { if (!r.url().startsWith('http://127.0.0.1:4173/')) external.push(r.url()); });
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/learn/first-three-rucks/');
    await expect(page.locator('main h1')).toBeVisible();
    await expect(page.locator('#print-guide')).toBeVisible();
    await expect(page.locator('.walk-log tbody tr')).toHaveCount(3);
    await noOverflow(page);
  }
  // On a phone the table becomes stacked records; each cell still shows its column label.
  await page.setViewportSize({ width: 360, height: 900 });
  const label = await page.locator('.walk-log td').first().evaluate(td => getComputedStyle(td, '::before').content);
  expect(label).not.toBe('none');
  const download = await page.request.get(await page.locator('.guide-actions a[download]').getAttribute('href'));
  expect(download.status()).toBe(200);
  expect(download.headers()['content-type']).toContain('text/plain');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.site-header')).toBeHidden();
  await expect(page.locator('.walk-log')).toBeVisible();
  expect(external).toEqual([]);
});

test('free guide is complete without JavaScript and the print control stays out of the way', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const response = await page.goto('/learn/first-three-rucks/');
  expect(response.status()).toBe(200);
  await expect(page.locator('main h1')).toBeVisible();
  await expect(page.locator('.guide-step')).toHaveCount(3);
  await expect(page.locator('#print-guide')).toBeHidden();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/learn\/first-three-rucks\/$/);
  await context.close();
});

test('unpublished kit and newsletter pages show a clear unavailable state, no hosted action and noindex', async ({ page }) => {
  for (const path of ['/resources/group-ruck-kit/', '/newsletter/']) {
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const response = await page.goto(path);
      expect(response.status()).toBe(200);
      await expect(page.locator('main h1')).toBeVisible();
      await expect(page.locator('main .launch-status[role="status"]')).toBeVisible();
      await expect(page.locator('main a[href^="https:"]')).toHaveCount(0);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
      await noOverflow(page);
    }
  }
  await page.goto('/resources/group-ruck-kit/');
  await expect(page.locator('#sample blockquote')).toBeVisible();
  await expect(page.locator('main a[href="/resources/ruck-clubs/"]')).toBeVisible();
});

test('hidden offerings are not promoted on shared pages and the old storefront link is gone', async ({ page }) => {
  for (const path of ['/', '/learn/', '/lead/', '/resources/', '/resources/ruck-clubs/', '/learn/first-three-rucks/']) {
    await page.goto(path);
    await expect(page.locator('a[href="/resources/group-ruck-kit/"], a[href="/newsletter/"]')).toHaveCount(0);
    await expect(page.locator('a[href*="gumroad.com"]')).toHaveCount(0);
  }
});

test('unknown and retired legacy addresses get a real 404 page with useful links, and local hosts are noindexed', async ({ page, request }) => {
  const response = await page.goto('/train/workouts/kalsu-sandbag/');
  expect(response.status()).toBe(404);
  expect(response.headers()['x-robots-tag']).toBe('noindex');
  await expect(page.locator('main h1')).toBeVisible();
  await expect(page.locator('main a[href="/learn/first-three-rucks/"]')).toBeVisible();
  const robots = await request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toMatch(/Sitemap: https:\/\/[^/]+\/sitemap\.xml/);
  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.status()).toBe(200);
  expect(await sitemap.text()).toContain('/learn/first-three-rucks/</loc>');
});

test('keyboard users can reach the guide actions in reading order with visible focus', async ({ page }) => {
  await page.goto('/learn/first-three-rucks/');
  await page.locator('#print-guide').focus();
  await expect(page.locator('#print-guide')).toBeFocused();
  const outline = await page.locator('#print-guide').evaluate(el => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');
  await page.keyboard.press('Tab');
  await expect(page.locator('.guide-actions a[download]')).toBeFocused();
});
