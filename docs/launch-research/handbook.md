# Rucking Revolution implementation handbook

5 December 2026 · Teaching and implementation reference for the approved launch scope

Start with [the launch research index](README.md). The research records provisional provider and price decisions. Before production complete the [operator and launch checks](migration/launch.md). The workflows in this handbook can be developed and qualified with fixture data before those approvals.

## 1. Understand the system you are building

The project already turns JavaScript content and templates into HTML files. For example, the static build visits the route for the free guide using a simulated location, imports `src/app.mjs`, calls the layout and template logic, then writes the finished HTML to `dist/learn/first-three-rucks/index.html`. Vercel serves these files. Browser JavaScript binds actions such as Print. This works without a server that has to build every page when someone visits.

A hosted provider runs its own server, account and dashboard. That model is commonly called software as a service (SaaS). A backend-as-a-service (BaaS) supplies building blocks, such as a database and authentication, while the developer still builds the dashboard and business rules. Managed infrastructure supplies a narrower component such as email delivery or hosting. Self-hosting means you install and operate the application, including upgrades and recovery. Embedded functionality means provider tools run in an iframe or script inside your site. The proposed launch uses normal browser navigation to hosted pages and keeps the v2 pages static. The scope does not justify a first-party service that sends bulk mail or manages order entitlements.

| User action | Component with authority | Information crossing the boundary |
|---|---|---|
| Read or print guide | Revisited static site and reader’s browser | Public HTML, CSS and ordinary web host logs |
| Choose to subscribe | MailerLite hosted form | Email address and authorised necessary provider data. Public link itself carries no address. |
| Open confirmation and welcome | MailerLite | Timestamped consent/confirmation and eligibility. Mail sent by provider using configured sender identity. |
| Draft and deliver issues | Authenticated MailerLite dashboard | Draft body, selected group, campaign metadata, outcome. Owner login and permissions. |
| Buy and download kit | Payhip and configured Stripe account | Checkout form, payment, order, receipt, private delivery. Processor/card details remain with responsible providers. |
| Recover a file or exercise a right | Verified support mailbox and dashboards | Minimum details needed to reconcile verified customer/order or subscriber. |
| Change public copy or disable an offer | Git, CI and Vercel | Public assets and deployment-time readiness flag. Provider records are independent. |

The trust boundary is the point where another component takes responsibility. The browser and any store return URL are untrusted for confirming a purchase. Only the authoritative provider order record can grant entitlement. An HTTP success from a form means the form was accepted. Confirmation and suppression are separate states. Successful SMTP acceptance means a receiving system accepted the message, and delivery logs cannot prove inbox placement.

```mermaid
flowchart TD
  R["Reader"] --> S["Static site"]
  S --> N["Hosted newsletter"]
  S --> P["Hosted checkout"]
  O["Owner"] --> N
  O --> P
```

## 2. Set up the repository and work from a known revision

Open a terminal on a clean checkout or use a separate worktree. Verify your current work before staging unrelated changes.

```sh
git clone https://github.com/ruishinor/ruckrev-revisited.git
cd ruckrev-revisited
git status --short
git rev-parse origin/main
node --version
npm ci --include=dev --ignore-scripts
npm run verify
npm run dev
```

Use Node 22 to match GitHub CI. The documented minimum is 22. The baseline was read at `bfc69fa85c876413ea0932043c9aa8d21e7526b5`, with exact-head hosted check/browser success. A local baseline check ran under Node 24 and passed 152 tests and 283 routes; this belongs to the baseline evidence, without freezing counts as acceptance. `npm run dev` builds and opens the HTTP site at `http://127.0.0.1:4173/`. `dist/` is generated and ignored. From a fresh clone branch off the actual reviewed base before editing. For a current checkout, `git fetch origin` updates remote refs before the baseline check; use a scoped worktree or branch in line with repo practice.

Read `README.md`, `docs/ROADMAP.md`, `docs/CONTENT-STANDARDS.md`, `docs/TEST-POLICY.md`, `docs/LESSONS-LEARNED.md`, `docs/repository-maintenance.md` and `.github/workflows/ci.yml`. Check open PR #37 for updates. Use the template’s relevant principles through existing records. Template release instructions do not replace project CI or authorise deployment.

### Public configuration versus secrets

| Proposed setting | Example type | Where it belongs |
|---|---|---|
| `newsletterSignupUrl` | Full approved HTTPS form share URL | Public build-injected configuration |
| `productCheckoutUrl` | Full approved HTTPS checkout URL | Public build-injected configuration |
| `newsletterReady`, `purchaseReady` | Independent booleans, false on initial deploy and ordinary previews | Approved environment or checked-in public launch config tied to candidate |
| `canonicalOrigin` | `https://ruckingrevolution.org` for public release | Build environment, staging has no production feature activation by default |
| Keys, passwords and recovery codes | Account-scoped confidential data | Dashboard and owner password manager. No key needed by v2 static launch. |

Use a proposed generated public configuration module imported by both pre-render and browser code, or a small reviewed static module with environment-specific generation. If building from environment variables, parse flags with `value === 'true'`; a string `'false'` is still truthy in JavaScript. The browser cannot read a Node build process’s `process.env`. Avoid branching on a different config in prerender and runtime. Validate outbound URLs at build and renderer entry. Avoid emitting unapproved staging or production provider destinations in distributable source. Keep provider admin URLs/passwords and order or subscriber data out of client files. `scripts/build.mjs` copies `src/` as well as `public/` into `dist/`.

### Example release component

This is a proposed excerpt with reusable logic from the [reference module](reference/launch-links.mjs), not a file already in the repo. Make the real approved domains explicit and keep a tested review record on changes. Resolve any provider-required static query separately with a strict schema. The default contract accepts a normal clean URL and avoids forwarding identifying data.

```js
const signupUrl = releaseLink(
  launchConfig.newsletterSignupUrl,
  launchConfig.newsletterReady,
  approvedNewsletterHosts,
);
const signupMarkup = outboundAction(signupUrl, 'Sign up by email')
  || '<p>Signup is closed for now. You can still read an issue here.</p>';
```

With the ready flag off or URL absent, GET still returns the complete public page without an external action. Invalid configured URLs in a ready build fail the build. `rel="noreferrer"` makes intent explicit given the v2 referrer policy. Ordinary external navigation works under the current CSP. An embedded script, iframe, and native cross-origin form submission do not have the same security boundary.

## 3. Improve the free guide and publish it

**Starting paths.** `src/lib/landing.mjs` exports `renderQuickGuide()` and `bindQuickGuide()`. `src/app.mjs` dispatches `/learn/first-three-rucks/`. `scripts/route-inventory.mjs` and current content keys drive the build. Confirm both existing output and public reference from current renderer. The layout applies keyboard behavior and existing site navigation.

1. Compare the guide manuscript in the [owner-held package](README.md#owner-held-publication-material) with current structure. Put authored content in existing renderer conventions or a small structured record if reused across the website and print. Preserve existing route and print binder. Render the log with labelled columns, as well as clear controls for print. Style print within the current CSS.
2. Use a single heading, sections and ordinary link anchors. Add the title/description to a route metadata record in code. `scripts/build.mjs` currently derives titles from the rendered heading and shared template; apply metadata there and mirror its behaviour where runtime navigation is relevant. Escape text before HTML output. Include the guide in the canonical sitemap only after host release policy is implemented.
3. Keep the call to print on the guide only. Disable large media and nav in print, preserve the whole text and example. Keep downloadable assets public only if they are the free guide. Hidden page controls or overlays are unnecessary.
4. Build and validate.

```sh
npm run verify
curl --fail --silent http://127.0.0.1:4173/learn/first-three-rucks/ > /tmp/rr-guide.html
```

Start the dev server in another terminal first. Expected result is finished HTML containing guide, headings and link targets with JS off. Print with the browser menu or existing control. If the output is missing, trace the exact route key to `routeInventory`, then the dispatch and renderer. If print works only when JS is on, use the browser’s print with JS off and confirm the stylesheet handles both. Verify at least one new walker can complete the plan and compare runs. Keep copy checks editorial per v2 policy.

## 4. Set up the single paid download

**Asset preparation.** The kit manuscript, editable sheets and product page copy in the [owner-held package](README.md#owner-held-publication-material) form the source release. Approve proof, original rights, version label, print/reading-order and file recovery. Keep production files private until delivery. Publish only the selected preview.

**Suggested owner setup sequence**

1. Resolve registered seller, approved markets, price display, VAT, written terms and support mailbox. Obtain permission before accepting contracts, using paid services or changing production. Confirm Payhip store plan and Stripe Norway availability for the actual seller. Check whether mandatory consent/acknowledgement around immediate digital delivery and withdrawal can be recorded and confirmed in a durable message if using the statutory exception.
2. In the hosted store create one unpublished/unlisted digital product `The First Four Group Rucks`, configure NOK, public information and file set. Choose the correct checkout action, upload reviewed 1.0 files, and make buyer support visible. Use store item page or direct hosted link according to the qualified workflow. Never expose a discount or immediate-delivery bypass in the public link.
3. In v2, add a route and metadata record via existing `src/data/content.mjs` and `src/app.mjs` patterns after inspecting the current registry. A proposed `src/lib/launch-pages.mjs` could render the launch product and newsletter if a module benefits both. Trace `routeInventory` and build/output validators in the same PR. Use the approved URL and fail-closed rendering. Put the product on Resources and Lead near the crew guides. Replace the stale publication block only after migration decision D09.
4. Run the provider’s 100%-coupon test while product remains in approved test use, or equivalent account-specific supported test. The receipt and file must match SKU, edition and price configuration. A free checkout cannot prove processor behaviour. Use authorised payment sandbox or a separately authorized live transaction for actual payment failure/success, receipt and refund. Record skipped live tests as open. Remove test access before launch. Confirm full title, seller, total inclusive price, currency and data separation in final site.
5. Verify refunds and missing receipts. Use Payhip Customers/orders and the resend mechanism after verifying buyer/order using an existing verified identifier, such as receipt email/order number. Reset download credits where justified. Restore a versioned file in the dashboard after checking existing buyers can access it. Review tax reports and transaction totals against actual payouts without storing personal order exports in git.

**Hosted payment states**

| State | Authority | Delivery behaviour |
|---|---|---|
| Abandoned or failed | Checkout provider has no verified successful order | No entitlement or receipt claiming success |
| Paid, fulfilment pending | Provider verified payment, file not yet available | Check provider status/support, avoid asking customer to pay again |
| Fulfilled | Provider order has receipt and approved file access | Customer can reopen entitlement later via receipt |
| Refunded or disputed | Provider order state and payout records | Follow provider rules on revocation and support. Prior downloaded copies persist. |

There is no first-party checkout webhook or database in the selected design. If a later scope adds fulfilment, learn the separation before implementing: a webhook is a signed system-to-system request. Verify the signature on the raw body, validate live/test mode, product and currency, and use a database uniqueness constraint on provider and order ID. Store payment and enqueue fulfilment together in one transaction. A worker should obtain any send/download job only once per order, check prior delivery after ambiguous responses, use limited retry with backoff, and reconcile a delayed paid event without depending on the browser. Private file access must be checked per entitlement. No architecture drawing or pseudo-SQL here grants scope for a customer account, own payment processing or clearance to store charges. If using Stripe directly later, obtain signed-event samples and qualified sandbox outcomes before wiring real data.

## 5. Subscription, newsletter backend and first send

### Terms before setup

An **email contact** is an address that may exist in the provider. A **confirmed subscriber** is an eligible contact with the state and a qualifying consent record for this publication. **Suppression** excludes an address that withdrew, bounced hard or complained, including after accidental import. **Idempotency** means repeating the same operation has the same effect as doing it once. A **sending queue** lets the service hold work until it can send, then retry recoverable temporary failures. With MailerLite these records and mechanics live primarily in the provider, with verification of real behaviours required. `/newsletter/` renders brochure content and a link only.

| Conceptual record | Fields to verify in actual provider/export | Authority |
|---|---|---|
| Signup/consent | Provider contact ID, address, source/form ID, policy and wording version or durable form snapshot, submission and confirmation times, current status | Provider form and approved internal consent record if an evidence field is missing |
| Subscription | Address or ID, list/group scope, status pending/active/unsubscribed/bounced, only necessary timestamps/reason | Provider and legally approved suppression record |
| Issue | Stable human ID e.g. `NR-001`, subject, preview, draft source version, schedule and Oslo zone, sender, group, campaign ID | Local editorial copy and provider draft/status |
| Delivery | Campaign ID, eligible total, provider acceptance, receiving server if reported, deferrals, hard/soft bounces, complaints, unsubscribe counts | Provider reports. Retain only proportionate aggregates outside provider. |

Status flow: submitted → pending → active after confirmation. Active → unsubscribed or suppressed after explicit action or hard failure. Pending expires by configured process. Suppressed addresses require a new, appropriately qualified opt-in before return, with provider hard-bounce/complaint rules respected. Never place active subscribers into a send group based only on checkout. Clear the proposed type names and enum values against actual platform settings before import/export.

### Setup with MailerLite

1. Use an organisation-controlled owner account. Enable two-factor authentication and store break-glass codes safely. Invite contributors with individual access only if needed. Preserve billing/archive ownership and set a working reply address. Review current DPA, subprocessors, role, and restrictions. Check eligibility, free trial and actual free plan behaviour independently.
2. Create production group `The Next Ruck` and internal test group `RR newsletter test`. Build a shareable hosted form for the production group. Capture only required email and consent, with privacy notice and edition of wording. Confirm the provider displays the negotiated copy, unique group and usable keyboard labels. Use one test signup by provider-approved methods. On the free plan the confirmation email may be a provider default. Qualification must cover its contents, sender and usability. The welcome can be an automation triggered by confirmed group membership. If unavailable within the approved plan, keep welcome copy on the success page or obtain approval for the smallest required upgrade. If using an automated welcome email, prevent sending on a pending contact, a re-import or duplicate triggering.
3. Create sender identity and optional separate newsletter subdomain after mailbox and DNS authority are established. Keep the checkout provider’s transactional receipts on its own default sending channel. DNS is where the domain tells the world which services it trusts. **SPF** authorises envelope sending sources, **DKIM** signs a message with a domain key, and **DMARC** checks alignment of authentication with the visible From domain and communicates policy. Use the exact generated SPF/DKIM/verification values from the provider and the chosen domain. One SPF record per name. Add provider mechanisms only after checking existing mail and lookup limits. Copy or update only the approved records, preserving MX and current DKIM selectors. Start DMARC changes with monitoring and verified alignment when adding a new sender identity. Keep existing policy on the parent unless the owner separately approves a change.
4. Verify records with DNS tools and the dashboard, and read raw authenticated messages.

```sh
dig +short MX ruckingrevolution.org
dig +short TXT ruckingrevolution.org
dig +short TXT _dmarc.ruckingrevolution.org
dig +short TXT <approved-from-domain>
dig +short CNAME <provider-selector>._domainkey.<approved-from-domain>
```

Angle-bracket names are placeholders to replace before using the shell. Some installations use TXT for DKIM. Where `dig` is unavailable, `nslookup -type=TXT NAME` or the DNS host’s verification screen can perform the equivalent check. Compare before/after records and expect identification/alignment in the receiving service’s full headers. If verification fails, account for wrong DNS zone, doubled labels, DNS TTL, unexpected proxy, duplicate SPF and a mismatched From name before retrying changes.

5. Verify one-click unsubscribe and visible body links using a real campaign to authorised test recipients. Inspect headers and provider status after unsubscribe. Modern Gmail bulk guidance includes stronger authentication and one-click requirements when a sender reaches its threshold to personal Gmail accounts. Our chosen provider should qualify the flow from day one even below it. Clear pixels, click wrapping and e-commerce/analytics tracking wherever available in the campaign and automation. Inspect the actual raw message. Mail a test to the owner on approved mailboxes and confirm simple text alternative, mobile readability and no paid content in confirmation. Exact pilot mail should use no real list until explicit owner authorisation.
6. Make the host link available through a release configuration entry. Recheck approved host, no personal data in URL, external flow and keyboard navigation. Do not embed the form. In staging use the independent test form and synthetic addresses. Providers that reject synthetic addresses may require controlled mail aliases with permission. Review consent export and a withdrawal test before activating the public action.

**Common pitfalls and successful outcomes**

| Pitfall | Diagnosis and expected recovery |
|---|---|
| No confirmation email | Verify the form’s group and sender, status pending, quarantine and provider logs. Avoid repeated attempts. Request a new confirmation after a reasonable wait. Test with approved inbox and deliverability headers. |
| Address eligible before confirmation | Wrong trigger or signup config. Pause automation/campaign, fix trigger and verify a synthetic pending address excluded. |
| Unsubscribed contact was added via import | Pause send. Restore qualified global/group suppression and reconcile status. Audit person or import scope and retry synthetic unsubscribe before release. |
| Dashboard vague about sends | Use provider state and activity. For an ambiguous timeout or partial send, review campaign records and resume through supported controls. Do not send the issue again to everyone. |
| Authentication passes but delivery poor | Interpret sent/received/bounced separately. Review domain alignment, complaint rate, file/link reputation, cohort quality and volume. Retain bounce/complaint suppression. Never promise inbox placement. |
| Daily/monthly limits | Reschedule or use qualified capacity. Let owner see why an issue cannot be sent. Avoid splitting without clear suppressions or unique campaign identity. |

## 6. Running campaigns and recovering from failure

1. Draft with one reader job and simple subject from the [newsletter plan](editorial.md#newsletter). Save source locally. In Campaigns, create or duplicate the approved template, label with issue ID, edit subject, preview and body and check links. Check image alt text and readable text-only rendering. Use actual HTTPS URLs, not relative package links.
2. Preview desktop and mobile, send through test controls, and get one actual scheduled test group campaign where appropriate. Generic previews omit real unsubscribe/personalization. Check calendar time in Europe/Oslo, including clock changes. Confirm correct sender, expected group/count, separate tracking switches, provider sender status and sufficient quota.
3. Send/schedule. If interrupted, use campaign ID to check whether the provider started. Keep the issue ID intact. Cancel before start if needed. Completed sends cannot be recalled. A corrected issue, if needed, is an explicit operator decision. Treat unsubscribes and complaints immediately.
4. Export with least privilege after qualifying exact fields. Periodically retain portable drafts, form/consent snapshots with dates, group status and suppressions in access-controlled storage. Test restoring on a segregated account or controlled dataset; suppressions first, then only lawful active subscribers. Keep host, credentials and DNS docs with the operator using approved storage. Retire exports on the approved retention schedule.
5. If the provider becomes unavailable or expensive, disable signup if it creates uncertain outcomes, keep issue and privacy/support pages, and export once if safe. Migrate to qualified Brevo or self-hosted alternative by mapping groups, statuses, consent and suppression first. Check a synthetic cohort and one click unsubscribe before switching the public link. Preserve working unsubscribe URLs from previous issues as far as possible. Never re-enable old contacts by mistake.

### If self-hosting is later selected

Use a pinned stable Listmonk image, supported PostgreSQL, and an approved SMTP region. Bundle the dashboard behind maintained TLS and authentication. Restrict network access to Postgres, enable operations backups and execute a restore. Use separate transactional confirmation and bulk identities or a qualified mixed design. Make enrolment, suppression and per-campaign eligible snapshot observable. Use provider-supported delivery outcomes and validated signed webhook ingestion if needed. Add alerts for queue backlog, failed backups, unexpected recipient counts, hard bounces and complaints. Plan for patch and restore ownership. Verify Listmonk’s selected version, actual roles, signed opt-out and bounce integration. A successful local Docker start cannot qualify live sending.

## 7. Verification from local dev to production

Run scoped unit/static checks during construction. Existing `npm test` runs unit .mjs files. Run the full required checks once on the final reviewed candidate and again as needed if it changes.

```sh
npm run verify
npx --no-install playwright install chromium
npm run build
npx --no-install playwright test --config=playwright.config.mjs
```

Use the repo’s pinned CI/container for hosted parity. Inspect published check runs at the exact commit. The [local reference](reference/README.md) has separate four-case HTTP tests. They demonstrate handoff contracts using a mock, with no assertion of real provider registration, delivery, payment or privacy outcomes. Use authorised provider sandbox/controlled accounts for end-to-end verification.

| Verify | Typical check | Passing evidence |
|---|---|---|
| Source and output | Build guide and all routes, normal footer/nav, test enabled/disabled CTA, data-affecting test patterns, scan output for accidental paid files or configuration leaks | Candidate SHA with test reports, meaningful DOM assertions and output inspection |
| Privacy boundaries | Inspect external request behavior from public pages before clicks, compiled config and current deployed headers, legal copy and routes | No unsolicited provider requests, no URL data/keys, provider authority and scopes confirmed |
| Mail / commerce | Test sequences in Sections 4–5, then actual host browser conditions | Synthetic outcomes and any account-specific limitation recorded; refund/withdrawal and unsubscribe qualified |
| Accessibility | Inspect user journeys on iOS/Android, keyboard, zoom and screen reader; verify hosted pages and print | Findings acted on and accepted risk/issue explicitly recorded |
| Launch | Execute [launch and rollback gates](migration/launch.md) | Verified deployment and authorisation recorded, exact traffic target and domain status checked |

## 8. Long-term owner operation

- **Next issue:** Draft the next practical idea, preview, use test recipients, verify recipient count, issue ID and suppressions, schedule or send once. Keep the source and short operating record.
- **Free guide edit:** Update source and print together, verify existing route and real next-step links. Let editorial review assess copy. Keep published examples faithful to reader needs.
- **Product change:** Compare new and previous edition, review scope/rights, update file and storefront preview, test old receipts and support. Keep the former file accessible to authorised customers where required.
- **Missing receipts and refunds:** Confirm order factually and independently of newsletter status; resend, replace or refund through the provider. Keep personal details within authorised systems.
- **Burned sender or lost credentials:** Use owner recovery codes or support route; verify no unknown administrators; rotate authorisations and recheck sign-in, integrations and account data. Never include provider secrets in support tickets or automation logs.
- **Backup or provider cutover:** Separate editorial source from subscriber/order export. Back up approved configuration and consent proof, rehearse restoration and controlled provider swap. DNS rollback only moves web traffic, with marketing and commerce preserved in their respective provider accounts.
- **Cost and quality:** Recheck quota before growth, quarterly bills and account features, content and support time after six issues, provider plans/terms before purchases, and remediate dependencies under current repo test policy. Keep sales, legal, and newsletter outcomes transparent to the owner.

See the [implementation work packages](implementation.md) for the engineering handoff, and the [source register](research.md#8-source-register) for vendor and authority citations.
