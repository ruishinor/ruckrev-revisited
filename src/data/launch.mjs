// Launch configuration for the free guide, the paid organiser kit and the newsletter.
// One checked-in module drives both the static prerender and the browser, so they can never disagree.
//
// Offering states:
//   hidden  – page exists at its stable route, is not linked from the site, is excluded from the sitemap and
//             carries noindex. Default until the owner approves publication.
//   preview – page is linked and indexable. No hosted action is rendered.
//   live    – page renders the hosted provider action. Requires a validated HTTPS destination and the
//             consumer-facing details listed in REQUIRED_LIVE_FIELDS; otherwise the build fails.
//
// Change a state only through a reviewed pull request, after the matching gate in
// docs/launch/LAUNCH-CHECKLIST.md has passed. Never put keys, passwords, admin URLs, order or subscriber data here.

export const OFFERING_STATES = Object.freeze(['hidden', 'preview', 'live']);

export const launchConfig = Object.freeze({
  canonicalOrigin: 'https://ruckingrevolution.org',
  newsletter: Object.freeze({
    state: 'hidden',
    name: 'The Next Ruck',
    // Copy the hosted form's share URL from the provider dashboard. Leave empty until qualified.
    signupUrl: '',
    // Exact host names of the qualified hosted form, for example the host part of signupUrl.
    allowedHosts: Object.freeze([]),
    providerName: '',
    senderName: '',
    // Set to true only after open and click tracking are confirmed off in the provider account and in a raw test message.
    trackingDisabled: false,
  }),
  product: Object.freeze({
    state: 'hidden',
    title: 'The First Four Group Rucks',
    edition: '1.0',
    // Hosted product or checkout page, for example a Payhip product link. Leave empty until qualified.
    checkoutUrl: '',
    allowedHosts: Object.freeze([]),
    providerName: '',
    // Displayed total, exactly as the buyer pays it, for example "129 NOK".
    priceLabel: '',
    // Tax wording approved by the owner's accountant, for example "including VAT" or "No VAT is charged".
    priceNote: '',
    formatLabel: 'Digital download · PDF and editable documents · English',
    sellerName: '',
    // Registered business details shown on the terms page, for example organisation number and address.
    sellerDetails: '',
    supportEmail: '',
    // Owner-approved wording about immediate delivery and the right of withdrawal.
    withdrawalText: '',
  }),
});

const REQUIRED_LIVE_FIELDS = Object.freeze({
  newsletter: ['signupUrl', 'providerName', 'senderName'],
  product: ['checkoutUrl', 'providerName', 'priceLabel', 'priceNote', 'formatLabel', 'sellerName', 'sellerDetails', 'supportEmail', 'withdrawalText'],
});
const URL_FIELD = Object.freeze({ newsletter: 'signupUrl', product: 'checkoutUrl' });

// Returns a clean absolute HTTPS URL on an approved host, or throws. Rejects credentials, ports, query strings
// and fragments so the site never forwards identifying data to a provider.
export function approvedDestination(value, allowedHosts) {
  let url;
  try { url = new URL(value); } catch { throw new Error('A launch destination must be an absolute URL.'); }
  const hosts = Array.isArray(allowedHosts) ? allowedHosts : [];
  const ok = url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.search && !url.hash
    && !/[?#]/.test(url.href)
    && url.pathname.length > 1 && hosts.length > 0 && hosts.includes(url.hostname) && String(value) === url.href;
  if (!ok) throw new Error(`Launch destination is not an approved provider URL: ${value}`);
  return url.href;
}

const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i;

// Validates one offering and returns its effective public state. Throws on any invalid live configuration,
// so a broken release fails at build time instead of sending visitors to a wrong destination.
export function resolveOffering(kind, offering) {
  if (!Object.hasOwn(REQUIRED_LIVE_FIELDS, kind)) throw new Error(`Unknown launch offering: ${kind}`);
  if (!OFFERING_STATES.includes(offering?.state)) throw new Error(`Invalid ${kind} state: ${offering?.state}`);
  if (offering.state !== 'live') return Object.freeze({ ...offering, href: null, visible: offering.state === 'preview' });
  const missing = REQUIRED_LIVE_FIELDS[kind].filter(field => typeof offering[field] !== 'string' || !offering[field].trim());
  if (missing.length) throw new Error(`${kind} cannot go live without: ${missing.join(', ')}`);
  if (offering.supportEmail !== undefined && !EMAIL.test(offering.supportEmail)) throw new Error(`${kind} support email is invalid.`);
  // Research decision D06: no open or click tracking in newsletters unless the owner deliberately changes this rule.
  if (kind === 'newsletter' && offering.trackingDisabled !== true) throw new Error('newsletter cannot go live until tracking is confirmed off (trackingDisabled: true).');
  const href = approvedDestination(offering[URL_FIELD[kind]], offering.allowedHosts);
  return Object.freeze({ ...offering, href, visible: true });
}

export function resolveLaunch(config = launchConfig) {
  const origin = new URL(config.canonicalOrigin);
  if (origin.protocol !== 'https:' || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('canonicalOrigin must be a bare HTTPS origin.');
  return Object.freeze({
    canonicalOrigin: origin.origin,
    newsletter: resolveOffering('newsletter', config.newsletter),
    product: resolveOffering('product', config.product),
  });
}

export const launch = resolveLaunch();

export const launchRoutes = Object.freeze({ guide: '/learn/first-three-rucks/', product: '/resources/group-ruck-kit/', newsletter: '/newsletter/' });

// Routes that must not be indexed while their offering is hidden.
export function hiddenLaunchRoutes(resolved = launch) {
  return [resolved.product.visible ? null : launchRoutes.product, resolved.newsletter.visible ? null : launchRoutes.newsletter].filter(Boolean);
}
