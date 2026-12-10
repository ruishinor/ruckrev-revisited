import { readFile } from 'node:fs/promises';
// The first rule is the single global security policy. The only other rule allowed is the indexing rule:
// X-Robots-Tag on every host except the canonical one, so previews and the vercel.app alias stay out of search.
export function sharedHeaders(config) {
 const rules=config.headers;
 if (!Array.isArray(rules)||rules.length<1||rules[0].source!=='/(.*)'||rules[0].has||rules[0].missing||!Array.isArray(rules[0].headers)) throw Error('Review local header handling: expected one global Vercel header rule.');
 for (const rule of rules.slice(1)) indexingRule(rule);
 const result=Object.create(null);
 for (const {key,value} of rules[0].headers) {
  if (typeof key!=='string'||!/^[-A-Za-z0-9]+$/.test(key)||typeof value!=='string'||/[\r\n]/.test(value)||Object.hasOwn(result,key.toLowerCase())) throw Error('Invalid or duplicate global response header.');
  result[key.toLowerCase()]=value;
 }
 return Object.freeze(result);
}
function indexingRule(rule) {
 const ok=rule?.source==='/(.*)'&&!rule.has&&Array.isArray(rule.missing)&&rule.missing.length===1&&rule.missing[0].type==='host'&&typeof rule.missing[0].value==='string'&&/^[a-z0-9.-]+$/.test(rule.missing[0].value)
  &&Array.isArray(rule.headers)&&rule.headers.length===1&&rule.headers[0].key==='X-Robots-Tag'&&rule.headers[0].value==='noindex';
 if (!ok) throw Error('Review local header handling: expected one global Vercel header rule.');
 return rule;
}
// Extra headers for a request host, mirroring the deployment's host-conditioned rules.
export function hostHeaders(config, host) {
 const name=String(host||'').toLowerCase().replace(/:\d+$/,'');
 const out=Object.create(null);
 for (const rule of config.headers.slice(1).map(indexingRule)) if (name!==rule.missing[0].value) out['x-robots-tag']=rule.headers[0].value;
 return Object.freeze(out);
}
export const deploymentConfig=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
export const securityHeaders=sharedHeaders(deploymentConfig);
