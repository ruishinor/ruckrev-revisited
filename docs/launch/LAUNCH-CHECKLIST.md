# Launch checklist

Work through this before the public launch. It applies the research [qualification checklist](../launch-research/migration/launch.md#concrete-qualification-checklist) to this repository.

**Status words:**
- **Built:** the code exists.
- **Tested:** the automated tests cover it.
- **Checked:** a person or tool looked at the real output.
- **Approved:** the owner signed it off.
- **Blocked:** it can't go further, for the reason given.

| Gate | Status on the candidate branch | Still needed |
|---|---|---|
| Free guide at `/learn/first-three-rucks/` | Built, tested on phone and desktop, works with JavaScript off, one-page A4 print. Text log download added. | Owner editorial approval (D-G1). A first-time reader trying it (comparison exercise, part A). |
| Kit page at `/resources/group-ruck-kit/` | Built. Hidden by default: noindex, not in the sitemap, not linked. Shows a closed notice until `live`. Tested in every state. | D-K1 to D-K6 and D-C1 to D-C6. Shop qualification. |
| Kit files | Private proof (edition 1.0, release candidate 1) made outside the repository: tagged A4 PDF, A5 run sheet, DOCX, HTML. | Screen-reader reading-order check, a real print, owner approval. |
| Newsletter page at `/newsletter/` | Built, hidden by default. `live` requires `trackingDisabled: true`. | D-N1 to D-N5, plus provider qualification (owner guide steps 1–6). **Blocked:** no provider account access in this work. |
| Paid files kept out of the site | Built and tested. The build fails if a PDF, Word, ebook or archive file, or an `owner-held/` or `private/` folder, appears in `dist/` or in tracked files. | Look at the preview deployment's file list once before launch. |
| Legacy URLs | All 160 v1 URLs listed in [legacy URL decisions](legacy-url-decisions.csv): 69 redirect, 8 preserve, 32 retire, 46 review, 5 internal patterns. Redirects are generated into `vercel.json`, single hop, with and without trailing slash. Tested. | Review the `review` and `retire` rows (D-M1). Search Console data. |
| 404 page | Built: real 404 status, noindex, links to the guide and main sections. | Nothing. |
| Search engines | Built and tested: canonical link on every page, `sitemap.xml`, `robots.txt`. `X-Robots-Tag: noindex` on every host except `ruckingrevolution.org`. | Accept that the vercel.app address goes noindex once merged (D-M3). |
| Security headers | Unchanged: strict CSP including `form-action 'none'`. No third-party scripts added. Provider links are plain links with `rel="noreferrer"`. | Check the live headers after deploy. |
| Privacy and terms | Newsletter and purchase sections appear only when the matching offering is `live`. | Wording review by someone qualified (D-M5, D-C4). No compliance claim is made. |
| Accessibility | Keyboard focus, labelled table rows, phone layout without overflow, print. All automated. | A manual screen-reader pass and 200% zoom. Automated checks don't make the site conform to any standard. |
| Full test run | 160 unit tests, build, site checks and 87 browser tests passed locally on Node 22 (Chromium, Playwright 1.65.1). | Hosted CI on the exact commit you merge. |
| Rollback | Planned below. | Rehearse once before cutover (D-M4). |

## Cutover and rollback

Only with owner approval of D-M3 and D-M4. Use Europe/Oslo times in your notes.

**Before**

1. Write down the current production deployment IDs for both Vercel projects: v1 `rucking-revolution` and v2 `ruckrev-revisited`.
2. Save the DNS records. MX, SPF, DKIM and DMARC are mail; leave them alone.

   ```sh
   dig +short A ruckingrevolution.org
   dig +short CNAME www.ruckingrevolution.org
   dig +short MX ruckingrevolution.org
   dig +short TXT ruckingrevolution.org
   dig +short TXT _dmarc.ruckingrevolution.org
   ```

3. Confirm v2's production deployment is the approved commit and that hosted CI passed on it.

**Move**

4. In Vercel, open v1 `rucking-revolution` → Settings → Domains, and remove `ruckingrevolution.org` and `www.ruckingrevolution.org`.
5. In v2 `ruckrev-revisited` → Settings → Domains, add `ruckingrevolution.org`. Add `www.ruckingrevolution.org` as a redirect to it. If DNS already points at Vercel, no DNS change is needed. If Vercel asks for a DNS change, stop and check it before changing anything.

**Check**

```sh
curl -sI https://ruckingrevolution.org/
curl -sI https://www.ruckingrevolution.org/
curl -sI https://ruckingrevolution.org/lead/ruck-clubs/
curl -s https://ruckingrevolution.org/robots.txt
dig +short MX ruckingrevolution.org
```

Expect these results:

- The home page returns `200` with **no** `x-robots-tag` header.
- `www` redirects to the apex.
- `/lead/ruck-clubs/` returns `308` to `/resources/ruck-clubs/`.
- `robots.txt` names `https://ruckingrevolution.org/sitemap.xml`.
- MX is the same as before.

Then open the guide, kit page and newsletter page in a private browser window, and submit the sitemap in Search Console.

**Roll back** if HTTPS fails, pages don't load, or privacy text is wrong:

1. Remove the domains from v2 and add them back to v1.
2. Check the home page and MX again.

Orders, subscribers and unsubscribes live at the providers. Rolling back the website doesn't change them. Never resend a newsletter as part of a rollback.

**If only a provider breaks:** set that offering to `hidden` in `src/data/launch.mjs` and merge. Don't roll back the whole site.

## Search discovery beyond the launch gate

Use the [shared SEO task input](https://github.com/ruishinor/engineering-template/blob/75e094f3cdd6d1104c8a59aa99ec627a26bdc073/.agents/playbooks/seo-discoverability.md) (reviewed reference revision) for a bounded follow-on audit or implementation assignment, not a replacement for this checklist. The existing site-meta generator, launch switches, site checks and legacy URL decisions remain the implementation authorities. Preserve the canonical production domain and noindex on other hosts; test hidden/preview/live behavior against approved offering states and verify excluded offerings never appear in sitemap or navigation prematurely. Paid/private assets must remain outside published builds. No activation, public launch, provider/account configuration or deployment is authorized by this addition.

At owner-approved cutover, verify sitemap entries against the rendered indexable route inventory, canonical links, actual redirect responses and noindex behavior, including representative legacy URLs and retired paths. Resolve review rows with owner and available search data rather than guessing. Research actual audience needs (rucking beginners, training, crew leadership, resource searches) and real search competitors before proposing content; no fabricated fitness evidence, event dates, endorsements or low-value keyword pages. Preserve provenance, offline/local tool behavior and the privacy model. Use existing tests and add targeted regressions only if a concrete gap is identified. Record baseline and later search impressions, exclusions and meaningful guide/kit/newsletter outcomes if accessible and authorized; no new analytics or external service by default. Search engine eligibility and actual ranking/traffic are distinct.
