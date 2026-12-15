import test from 'node:test';
import assert from 'node:assert/strict';
import {pageDescription,priorityMeta,routeHead} from '../scripts/site-meta.mjs';

const origin='https://ruckingrevolution.org';
const template='<head><meta name="description" content="Default copy"/><title>Example</title></head>';

test('search metadata uses escaped text and agrees with social metadata',()=>{
 const copy='A "short" example & a <$50 pack';
 const html=routeHead(template,{origin,route:'/learn/',title:copy,description:copy});
 const escaped='A &quot;short&quot; example &amp; a &lt;$50 pack';
 assert.ok(html.includes(`<title>${escaped}</title>`));
 assert.ok(html.includes(`<meta name="description" content="${escaped}"/>`));
 assert.ok(html.includes(`<meta property="og:title" content="${escaped}"/>`));
 assert.ok(html.includes(`<meta name="twitter:description" content="${escaped}"/>`));
 assert.match(html,/property="og:image" content="https:\/\/ruckingrevolution\.org\/assets\/brand-mark\.png"/);
});

test('descriptions use prerendered main copy and prioritize the guide’s next action',()=>{
 const lead='Choose a short route & carry a weight you can handle comfortably.';
 assert.equal(pageDescription(`<main><p>Short link</p><p class="page-lead">${lead.replace('&','&amp;')}</p></main>`,'Title'),lead);
 assert.match(priorityMeta['/learn/first-three-rucks/'].description,/printable guide and text log/);
});

test('only the indexable homepage emits the site identity graph',()=>{
 for(const [route,noindex] of [['/',false],['/',true],['/newsletter/',true],[null,true]]){
  const html=routeHead(template,{origin,route,noindex});
  const structure=html.match(/type="application\/ld\+json">(.*?)<\/script>/)?.[1];
  if(noindex){
   assert.equal(structure,undefined);
   assert.doesNotMatch(html,/property="og:/);
   assert.match(html,/content="noindex"/);
  }else{
   assert.equal(JSON.parse(structure)['@type'],'WebSite');
   assert.equal(JSON.parse(structure).url,origin+'/');
  }
 }
});
