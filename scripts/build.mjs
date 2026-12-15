import {photoScenes,challengePhoto} from '../src/data/challenge-photography.mjs';
import {challengeCard} from '../src/data/challenge-card.mjs';
import {communityPost} from '../src/data/community-posts.mjs';
import { cp, mkdir, rm, readFile, writeFile, stat } from 'node:fs/promises';
import {challenges,completionSheet} from '../src/data/challenges.mjs';
import {routeInventory} from './route-inventory.mjs';
import {entries} from '../src/data/guides.mjs';
import {launch,hiddenLaunchRoutes,launchRoutes} from '../src/data/launch.mjs';
import {guideLogPath,guideLogText,product,newsletter} from '../src/lib/launch-pages.mjs';
import {pageDescription,plainText,priorityMeta,routeHead,sitemapXml,robotsTxt} from './site-meta.mjs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const dist=join(root,'dist');
await rm(dist,{recursive:true,force:true});await mkdir(dist,{recursive:true});
for(const p of ['src','public'])await cp(join(root,p),p==='public'?dist:join(dist,p),{recursive:true});
let i=0;
const hidden=new Set(hiddenLaunchRoutes(launch));
const descriptions=new Map([
 ...challenges.map(challenge=>[challenge.path,challenge.purpose]),
 [launchRoutes.product,product.description],[launchRoutes.newsletter,newsletter.promise],
]);
async function prerender(p,template){
 let html=await readFile(join(root,template),'utf8');
 const app={innerHTML:''},passive={addEventListener(){},setAttribute(){},getAttribute(){return 'false';},focus(){},value:''};
 globalThis.document={title:'',body:{append(){}},querySelector(s){if(s==='#app')return app;if(s==='h1')return null;if(['.mobile-toggle','#library-search','#test-search','#main'].includes(s))return passive;return null;}};
 globalThis.location={pathname:p?'/'+p+'/':'/',search:'',hash:''};
 await import(`../src/app.mjs?build=${++i}`);
 if(!app.innerHTML.includes('<main'))throw Error('Missing static markup: '+p);
 const heading=plainText(app.innerHTML.match(/<h1[^>]*>(.*?)<\/h1>/s)?.[1]||'Rucking Revolution');
 const title=p?heading+' | Rucking Revolution':'Rucking Revolution';
 html=html.replace('<div id="app"></div>',()=>`<div id="app">${app.innerHTML}</div>`);
 return {html,title,description:pageDescription(app.innerHTML,heading)};
}

for(const {path:p,template} of routeInventory){
 const dest=join(dist,p);await mkdir(dest,{recursive:true});
 const route=p?'/'+p+'/':'/';
 const page=await prerender(p,template);
 const seo=priorityMeta[route];
 const html=routeHead(page.html,{origin:launch.canonicalOrigin,route,title:seo?.title??page.title,description:seo?.description??descriptions.get(route)??entries[route]?.summary??page.description,noindex:hidden.has(route)});
 await writeFile(join(dest,'index.html'),html);
}
// Real 404 response body for retired and unknown URLs, including old v1 addresses after the domain moves.
const notFound=await prerender('__not-found__','index.html');
await writeFile(join(dist,'404.html'),routeHead(notFound.html,{...notFound,origin:launch.canonicalOrigin,route:null,noindex:true}));
await writeFile(join(dist,'sitemap.xml'),sitemapXml(launch.canonicalOrigin,routeInventory.map(r=>r.path?'/'+r.path+'/':'/').filter(r=>!hidden.has(r))));
await writeFile(join(dist,'robots.txt'),robotsTxt(launch.canonicalOrigin));
await mkdir(join(dist,'downloads'),{recursive:true});
await writeFile(join(dist,guideLogPath.slice(1)),guideLogText(),'utf8');
await mkdir(join(dist,'challenge-records'),{recursive:true});
for(const c of challenges)await writeFile(join(dist,'challenge-records',c.id+'.txt'),completionSheet(c),'utf8');
await mkdir(join(dist,'challenge-posts'),{recursive:true});
const logoBase64=(await readFile(join(root,'public/assets/brand-mark.png'))).toString('base64');
for(const c of challenges){await writeFile(join(dist,'challenge-posts',c.id+'.txt'),communityPost(c),'utf8');await writeFile(join(dist,'challenge-posts',c.id+'.svg'),challengeCard(c,logoBase64),'utf8');}
for(const c of challenges){if(!Object.hasOwn(photoScenes,c.id))continue;const photo=(await readFile(join(root,'artwork/challenges',c.id+'.jpg'))).toString('base64');await writeFile(join(dist,'challenge-posts',c.id+'-photo.svg'),challengePhoto(c,logoBase64,photo),'utf8');}
const files=['index.html','site.css','src/app.mjs','src/data/assessments.mjs','src/lib/catalog.mjs','src/lib/icons.mjs','src/data/content.mjs','src/data/guides.mjs','src/lib/resource-pages.mjs'];
for(const p of files){const s=await stat(join(dist,p));if(!s.size)throw Error(`Empty build file: ${p}`);}
console.log(`Built dist/ with ${routeInventory.length} static routes and locally bundled visual assets.`);

