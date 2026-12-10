// Search metadata helpers shared by the build and its tests.
const escAttr=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DEFAULT_DESCRIPTION=/<meta name="description" content="[^"]*"\/>/;

// Adds the canonical URL, an optional route description and noindex to a prerendered page.
// Indexing on preview and alias hosts is handled separately by the host-conditioned X-Robots-Tag header in vercel.json.
export function routeHead(html,{origin,route,description,noindex=false}){
 if(!DEFAULT_DESCRIPTION.test(html))throw Error('Template description meta tag not found.');
 let out=description?html.replace(DEFAULT_DESCRIPTION,`<meta name="description" content="${escAttr(description)}"/>`):html;
 const tags=[route?`<link rel="canonical" href="${escAttr(origin+route)}"/>`:'',noindex?'<meta name="robots" content="noindex"/>':''].join('');
 return out.replace('<title>',`${tags}<title>`);
}

export function sitemapXml(origin,routes){
 return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${routes.map(r=>`  <url><loc>${escAttr(origin+r)}</loc></url>`).join('\n')}\n</urlset>\n`;
}

export function robotsTxt(origin){
 return `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`;
}
