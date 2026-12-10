# Domain replacement and qualification

## Current state and route review

The apex and `www.ruckingrevolution.org` were attached to v1, while `ruckrev-revisited.vercel.app` was attached to v2. Apex and www home requests reached `/maintenance.html` with noindex. V1’s sitemap index and first child were reachable. The child contained 146 URL paths. V2 returned 404 for robots and standard sitemap paths when inspected. These are current web observations, alongside matching v2 Git and Vercel production revisions.

[Legacy URL inventory](legacy-urls.csv) includes every sitemap entry plus source/observed routes and old redirect patterns worth explicit review. It gives exact starting destinations where available and sends unmatched pages to manual review. A same slug candidate must still match meaning, edition and scope. Keep recurring links if valuable, and restore rights-cleared content where no suitable equivalent exists. If a resource is intentionally retired and has no substitute, use an honest 404 or 410 with links to appropriate sections. Do not redirect large groups of unmatched URLs to the homepage or files to unrelated products. Prioritise Search Console, known links and historical purchases above sitemap-only candidates.

### Content and data to reconcile before changing hosting

- Compare first-person field reports against the original and current versions. Preserve dates, authorship and rights. The legacy and v2 Milton titles require a specific content match before redirect.
- Verify existing book seller access, past orders and opt-in status. The old Gumroad offer returned 404. If purchasers exist, agree a verified recovery process and compatible book version. Archive product information and link support as appropriate before retiring the old detail URL.
- Verify whether v1’s webhook ever recorded real subscribers. If yes, retrieve suppression and consent with the timestamp and scope, assess lawful reuse for the named newsletter and migrate only records supported by consent. Never send a re-permission campaign to addresses lacking a valid basis. Keep unknown and suppressed records out of sending.
- Local browser data is origin-specific. V2’s Vercel alias workspace will not automatically appear under the public domain. Use explicit export/import with current workspace backups. V1 data formats need separate compatibility checks or archival recovery. Do not claim that v1 browser data is compatible based on v2’s own legacy schema migration.
- Find URL-indexing/export, incoming links, actual legacy downloads and high-traffic pages in Search Console or owner logs. No current data of that kind was obtained in this research. Retain the unmodified URL snapshot when qualifying the cutover.

## Staging and rollout

1. Freeze a reviewed candidate and re-resolve `main`, target PR head, required check names and Vercel production and preview pointers. Preserve current v1 and v2 deployment IDs and current edge/domain configuration. Save DNS settings, redirects and known vendor authentication values privately.
2. Build a route map from the static inventory and approved content review. Existing same paths stay. Generate a canonical sitemap from the inventory using the production HTTPS apex. Exclude previews, temporary checkout states and private/admin paths. Add robots for public host with canonical sitemap. Use host-specific indexing controls for staging; verify no noindex on the final apex and avoid deindexing legacy URLs before cutover. Make only one of apex/www canonical and redirect the other without chaining paths. Confirm policy for the Vercel alias as well.
3. Stage final provider links, support, legal terms, guide and paid assets. Exercise the criteria below. Ensure paid files are absent from static assets, unsubscribed addresses stay excluded, and launch features fail closed when URLs are missing. Provide clear support for the legacy product.
4. Verify DNS read-only before changes. Capture A/AAAA, CNAME, NS, MX, TXT, CAA and current redirects/proxy mode for apex, www and mail subdomain. A read-only query reported Cloudflare routing MX entries for the apex during research. Preserve mail and existing SPF/DKIM/DMARC and domain-verification records. Obtain access to the proper DNS and hosting projects. Prefer a domain reassignment over changing nameservers. Where DNS changes are necessary, change only approved web records and any separately authorised mailing subdomain authentication.
5. Rehearse reassignment/rollback using a staging host or provider-supported mechanism. Account for TLS validation and the fact that a hostname may only attach to one project at a time. Test explicit stable preview/current release before moving apex/www. Choose the timing only after the owner authorises the pinned deployment and rollback procedure.
6. After cutover, verify HTTPS, canonical/noindex/sitemap, redirects and download/support again using an uncached browser and appropriate networks. Read actual response codes and final destinations. Check MX and mailbox routing remain as recorded. Verify the deployment SHA on the canonical domain separately from GitHub CI. Submit the new sitemap to Search Console once eligible and monitor crawl/impressions and material 404s.

## Concrete qualification checklist

| Gate | Check and satisfactory outcome |
|---|---|
| Candidate | Node 22 local checks per README or documented parity difference, exact-head hosted check/browser success, reviewed PR and scoped protections. |
| Guide | Existing URL loads on narrow/desktop and with JS off. Printable log stays readable. First-time reader can choose route, adjust pack and decide next action. Qualified human editorial review recorded. |
| Paid kit | Evidence from host usability checks and approved price. Uploaded file version matches the reviewed pack. Guest checkout shows legal information, configured market and correct total. Successful/test and failure states, later receipt, replacement and support qualified. Production charge only with approval. |
| Newsletter | Confirmation precedes eligibility. Welcome appears at most once per approved lifecycle. Browser and real-message unsubscribe exclude from later sends. Owner completes draft, preview, test, send planning, export and failure recovery in dashboard. Account DPA and retention decisions recorded. |
| Redirects and SEO | Every migration entry has a reviewed exact, preserved, archived or intentionally retired result. No redirect loops or chains on priority URLs. Correct canonical and portable sitemap. Public home/content indexable after cutover. |
| Accessibility and mobile | Keyboard and focus, 200% zoom, text contrast, usable forms and links, no critical horizontal overflow, understandable failure action, plus voiceover spot-check and printable product review. Test actual hosted pages as far as access permits. |
| Privacy and security | Strict v2 headers, MFA and least privilege, no buyer or subscriber in static per-user storage, no tracking injected unintentionally, correct processing descriptions and retention. Check separate suppression handling. |
| Rollback | Keep prior deployment and verified TLS/DNS pointers. Restore staging domain to prior origin without touching mail or vendor data. Record owner access and rollback steps. Disabled CTAs still allow guide and support. |

### Rollback triggers and operation

Rollback immediately if apex HTTPS fails, repeated navigation/checkout cannot complete, privacy disclosure is wrong or subscriber withdrawal is broken. If a provider alone fails, disable its CTA or pause campaigns first. Existing orders, unsubscribe and seller support stay accessible through the provider. Rolling back static files cannot undo a purchase, resend or unsubscribe. Reassign or restore the prior approved web target if needed, recheck MX and critical paths, and tell the owner which technical and vendor states are active. Do not resend a campaign or restore an active subscriber export as part of site rollback.

## Release reports and post-launch

Record canonical SHA, deployed identifier, date and time in Europe/Oslo, public URLs, preserved legacy routes, executed provider tests, remaining account or legal limitations, and observed domain health. Review failed downloads, withdrawal and bounce/support over the first week. On day 30 compare pilot and post-launch behaviour. Keep redirects as long as useful for visitors, and for at least the migration window recommended by Google for index transfer, with ongoing checks for material backlinks.

### Evidence sources

- [V1 deployed domain](https://ruckingrevolution.org/) · [Legacy sitemap](https://ruckingrevolution.org/sitemap-0.xml) · [V2 alias](https://ruckrev-revisited.vercel.app/)
- [Google site move](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes) · [Permanent redirects](https://developers.google.com/search/docs/crawling-indexing/301-redirects)
