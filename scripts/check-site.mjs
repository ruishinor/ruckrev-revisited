import assert from 'node:assert/strict';
import {photoScenes,challengePhoto} from '../src/data/challenge-photography.mjs';
import {challengeCard} from '../src/data/challenge-card.mjs';
import {communityPost} from '../src/data/community-posts.mjs';
import { readFile, stat } from 'node:fs/promises';
import { assessments } from '../src/data/assessments.mjs';
import {challenges,completionSheet} from '../src/data/challenges.mjs';
import {routeInventory} from './route-inventory.mjs';
import { auditPhotoPlacements } from './photo-policy.mjs';
import { findRestricted } from './asset-exposure.mjs';
import { launch, hiddenLaunchRoutes } from '../src/data/launch.mjs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(fileURLToPath(new URL('../dist/',import.meta.url)));
const app=await readFile(join(root,'src/app.mjs'),'utf8');
const css=await readFile(join(root,'site.css'),'utf8');
if(!app.includes('const isCompare')||!css.includes('.test-card'))throw Error('Core library files missing');
const routes=routeInventory.map(r=>r.path);
for(const path of routes){
 const f=join(root,path,'index.html');const html=await readFile(f,'utf8');
 if(!/<html\b[^>]*\blang="en"/.test(html))throw Error(`English document language missing: ${path}`);
 if(!/<meta name="referrer" content="no-referrer"\s*\/?\s*>/.test(html))throw Error(`Referrer policy differs from HTTP policy: ${path}`);
 for(const img of html.matchAll(/<img\b[^>]*>/g))if(!/\balt="[^"]*"/.test(img[0]))throw Error(`Image alternative text missing: ${path}`);
 if(/Fysiske tester i Forsvaret|Fysisk prøve til politiuddannelsen/.test(html))throw Error(`Untranslated assessment label: ${path}`);
 if(!html.includes('src/app.mjs')||!html.includes('site.css')||!html.includes('<main')||!html.includes('<h1'))throw Error(`HTML imports missing: ${path}`);
}
for(const item of ['mountain-atmosphere.webp','rasp.webp','artillerijaeger.webp','norway.webp','aft-running.webp','icon.svg'])if(!(await stat(join(root,'assets',item))).size)throw Error(`Missing: ${item}`);
for(const item of ['progress-ruck.webp','glyph-ruck.png','glyph-run.png','glyph-compare.png','glyph-layers.png','glyph-filter.png'])if(!(await stat(join(root,'assets',item))).size)throw Error(`Missing generated asset: ${item}`);
for(const flag of ['us','no','dk','au','gb','nl','se'])if(!(await stat(join(root,'assets','flags',flag+'.svg'))).size)throw Error(`Missing flag: ${flag}`);
for(const p of ['favicon.svg','favicon.png','favicon.ico','apple-touch-icon.png','assets/brand-mark.png','assets/brand-mark.svg'])if(!(await stat(join(root,p))).size)throw Error(`Missing RR hex brand asset: ${p}`);
console.log('Static route and asset checks passed.');
// Check every exported page's root-relative links, module imports and local images.
let urls=0;
for(const route of routes){
 const html=await readFile(join(root,route,'index.html'),'utf8');
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
 if(new Set(ids).size!==ids.length)throw Error(`Duplicate element ID on ${route||'/'}`);
 for(const match of html.matchAll(/\b(?:href|src)="(\/(?!\/)[^"#?]*)(?:[?#][^"]*)?"/g)){
  const path=decodeURIComponent(match[1]);let target=join(root,path);
  let item=await stat(target).catch(()=>null);
  if(item?.isDirectory()){target=join(target,'index.html');item=await stat(target).catch(()=>null);}
  if(!item?.isFile())throw Error(`Missing local target ${path} on ${route||'/'}`);
  urls++;
 }
}
console.log(`Verified ${urls} local URL occurrences across ${routes.length} routes.`);

for(const c of challenges){const record=await readFile(join(root,'challenge-records',c.id+'.txt'),'utf8');if(record!==completionSheet(c))throw Error('Incorrect completion record '+c.id);}
for(const c of challenges){const post=await readFile(join(root,'challenge-posts',c.id+'.txt'),'utf8');if(post!==communityPost(c))throw Error('Incorrect community post '+c.id);}
const logoBase64=(await readFile(join(root,'assets/brand-mark.png'))).toString('base64');
for(const c of challenges){const svg=await readFile(join(root,'challenge-posts',c.id+'.svg'),'utf8');if(svg!==challengeCard(c,logoBase64))throw Error('Incorrect or missing branded card '+c.id);}
for(const c of challenges){if(!Object.hasOwn(photoScenes,c.id))continue;const photo=(await readFile(join(root,'..','artwork/challenges',c.id+'.jpg'))).toString('base64');const svg=await readFile(join(root,'challenge-posts',c.id+'-photo.svg'),'utf8');if(svg!==challengePhoto(c,logoBase64,photo))throw Error('Incorrect photographic illustration '+c.id);}
await auditPhotoPlacements(root,routes,css,assessments);
const restricted=await findRestricted(root);if(restricted.length)throw Error(`Restricted document or archive files in static output: ${restricted.join(', ')}`);
const sitemap=await readFile(join(root,'sitemap.xml'),'utf8');
const hidden=new Set(hiddenLaunchRoutes(launch));
const canonicals=routes.map(path=>path?'/'+path+'/':'/');
assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>match[1]),
 canonicals.filter(route=>!hidden.has(route)).map(route=>launch.canonicalOrigin+route));
const titles=new Set();
const descriptions=new Set();
for(const [index,path] of routes.entries()){
 const route=canonicals[index];
 const html=await readFile(join(root,path,'index.html'),'utf8');
 const head=html.split('</head>',1)[0];
 const canonical=launch.canonicalOrigin+route;
 assert.ok(head.includes(`<link rel="canonical" href="${canonical}"/>`),`Canonical URL missing: ${route}`);
 const title=head.match(/<title>([^<]+)<\/title>/)?.[1];
 const description=head.match(/<meta name="description" content="([^"]+)"\/>/)?.[1];
 assert.ok(title&&description,`Missing search snippet: ${route}`);
 assert.ok(!titles.has(title),`Duplicate search title: ${route}: ${title}`);
 titles.add(title);
 assert.ok(!descriptions.has(description),`Duplicate search description: ${route}`);
 descriptions.add(description);
 if(hidden.has(route)){
  assert.ok(head.includes('<meta name="robots" content="noindex"/>'),route);
  assert.doesNotMatch(head,/property="og:|name="twitter:|application\/ld\+json/,route);
 }else{
  assert.doesNotMatch(head,/name="robots" content="[^"]*noindex/,route);
  assert.ok(head.includes(`property="og:url" content="${canonical}"`),route);
  assert.ok(head.includes(`property="og:title" content="${title}"`),route);
  assert.ok(head.includes(`property="og:description" content="${description}"`),route);
  assert.ok(head.includes(`name="twitter:description" content="${description}"`),route);
 }
}
if(!(await readFile(join(root,'404.html'),'utf8')).includes('<meta name="robots" content="noindex"/>'))throw Error('404 page must not be indexed');
console.log('Launch metadata, sitemap and restricted-file checks passed.');

