import { defineConfig, type Plugin } from 'vite';

// Social previews need absolute image URLs. On Vercel, VERCEL_PROJECT_PRODUCTION_URL
// holds the production domain at build time (or set PUBLIC_SITE_URL yourself).
function absoluteOgUrls(): Plugin {
  const raw = process.env.PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');
  const site = raw.replace(/\/$/, '');
  return {
    name: 'absolute-og-urls',
    transformIndexHtml(html) {
      if (!site) return html;
      return html
        .replace('content="/og-image.jpg"', `content="${site}/og-image.jpg"`)
        .replace('<meta property="og:type"', `<meta property="og:url" content="${site}/" />\n    <meta property="og:type"`);
    },
  };
}

export default defineConfig({
  plugins: [absoluteOgUrls()],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1600,
    assetsInlineLimit: 0,
  },
  test: {
    include: ['test/**/*.test.ts'],
  },
} as Parameters<typeof defineConfig>[0]);
