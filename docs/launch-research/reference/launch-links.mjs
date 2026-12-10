// Adapt these release-time checks to the verified provider and selected environment.
export function releaseLink(value, launchReady, allowedHosts) {
  if (!launchReady || !value) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('A launch destination must be an absolute URL');
  }
  const safe = url.protocol === 'https:' && !url.username && !url.password
    && !url.port && !url.search && !url.hash && allowedHosts.includes(url.hostname)
    && url.pathname.length > 1;
  if (!safe) throw new Error('The launch destination is not an approved provider URL');
  return url.href;
}

export function escapeAttribute(value) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll("'", '&#39;');
}

export function outboundAction(href, label) {
  return href
    ? `<a href="${escapeAttribute(href)}" rel="noreferrer">${escapeAttribute(label)}</a>`
    : '';
}
