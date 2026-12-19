// Search and share metadata for prerendered pages. Does not change route eligibility.
const escAttr=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DEFAULT_DESCRIPTION=/<meta name="description" content="[^"]*"\/>/;
const decode=s=>s.replace(/&(amp|lt|gt|quot|apos|#39|#x27|nbsp);/gi,(_,entity)=>({
 amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",'#39':"'",'#x27':"'",nbsp:' '
})[entity.toLowerCase()]);
export const plainText=s=>decode(s.replace(/<br\s*\/?\s*>/gi,' ').replace(/<[^>]+>/g,'')).replace(/\s+/g,' ').trim();

export const priorityMeta=Object.freeze({
 '/': {title:'Rucking Revolution | Rucking guides, training and challenges',description:'Start rucking with a free guide for your first three walks, then explore training, challenges and source-linked fitness tests.'},
 '/training/': {title:'Rucking training: endurance, strength and preparation | Rucking Revolution',description:'Explore rucking endurance, strength and event preparation, from building a base to preparing for longer distances and harder terrain.'},
 '/resources/': {title:'Rucking resources: articles, routes and crew guides | Rucking Revolution',description:'Find rucking articles, routes, event references, field reports and practical guidance for starting or leading a crew.'},
 '/learn/first-three-rucks/': {title:'The First Three Rucks: a free beginner guide | Rucking Revolution',description:'Plan your first three rucks with a pack you already own. Choose a short route, check how you recover and use the free printable guide and text log.'},
 '/testing-library/': {title:'Fitness testing library: browse and compare published tests | Rucking Revolution',description:'Browse published fitness tests and recruitment references by country, requirement or activity. Compare eligible tests and follow links to their published rules.'},
});

export function pageDescription(markup,heading){
 const main=markup.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]??'';
 const lead=main.match(/<p\b[^>]*class="[^"]*\b(?:page-lead|lead|intro-copy)\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i)?.[1];
 const paragraphs=[...main.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(m=>plainText(m[1]));
 const chosen=[lead&&plainText(lead),...paragraphs].find(text=>text&&text.length>=55);
 return chosen??[heading,...paragraphs.filter(Boolean).slice(0,1)].filter(Boolean).join('. ');
}

// Host-specific X-Robots-Tag in vercel.json remains an independent preview/alias guard.
export function routeHead(html,{origin,route,title,description,noindex=false}){
 const existing=html.match(DEFAULT_DESCRIPTION)?.[0];
 if(!existing)throw Error('Template description meta tag not found.');
 const titleTag=html.match(/<title>([^<]*)<\/title>/i);
 if(!titleTag)throw Error('Template title tag not found.');
 const resolvedTitle=title??decode(titleTag[1]);
 const resolvedDescription=description||decode(existing.match(/content="([^"]*)"/)[1]);
 const canonical=route?origin+route:null;
 const meta=(key,value,kind='property')=>`<meta ${kind}="${key}" content="${escAttr(value)}"/>`;
 const share=canonical&&!noindex?[
  meta('og:type','website'),meta('og:site_name','Rucking Revolution'),
  meta('og:title',resolvedTitle),meta('og:description',resolvedDescription),meta('og:url',canonical),
  meta('og:image',origin+'/assets/brand-mark.png'),meta('og:image:alt','Rucking Revolution logo'),
  meta('twitter:card','summary','name'),meta('twitter:title',resolvedTitle,'name'),
  meta('twitter:description',resolvedDescription,'name'),meta('twitter:image',origin+'/assets/brand-mark.png','name'),
  meta('twitter:image:alt','Rucking Revolution logo','name'),
 ].join(''):'';
 const website=route==='/'&&!noindex?`<script type="application/ld+json">${JSON.stringify({
  '@context':'https://schema.org','@type':'WebSite','@id':origin+'/#website',url:canonical,name:'Rucking Revolution',inLanguage:'en',
 }).replace(/</g,'\\u003c')}</script>`:'';
 const tags=[canonical?`<link rel="canonical" href="${escAttr(canonical)}"/>`:'',noindex?'<meta name="robots" content="noindex"/>':'',share,website].join('');
 return html.replace(DEFAULT_DESCRIPTION,()=>meta('description',resolvedDescription,'name'))
  .replace(titleTag[0],()=>`${tags}<title>${escAttr(resolvedTitle)}</title>`);
}

export function sitemapXml(origin,routes){
 return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${routes.map(r=>`  <url><loc>${escAttr(origin+r)}</loc></url>`).join('\n')}\n</urlset>\n`;
}

export function robotsTxt(origin){
 return `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`;
}
