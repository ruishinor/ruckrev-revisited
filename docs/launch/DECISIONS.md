# Launch decision register

This is the one list of owner decisions for the public launch. Each row extends a research decision (D01–D09 in [research](../launch-research/research.md#7-decision-register)). Code comments and the legacy URL file refer to these IDs.

**Status words:**
- **Open:** nobody has decided yet.
- **Default proposed:** the candidate already works this way. The owner still has to accept it.
- **Decided:** the owner decided. Record the date and who decided.

Nothing on this page is decided yet. The candidate branch works without any of these decisions because every paid or signup action is switched off.

## Free guide (D02)

| ID | Decision | Status | What it blocks |
|---|---|---|---|
| D-G1 | Approve the revised *First Three Rucks* text, walk log and background reading at `/learn/first-three-rucks/`. | Open | Merging the guide |
| D-G2 | Replace the old *Ruck Your Way Out* promotion on Home, Learn and Resources with the free guide feature. The old storefront link returned 404 during research (D09). | Default proposed | Merging the guide |

## Paid kit (D03)

| ID | Decision | Status | What it blocks |
|---|---|---|---|
| D-K1 | Approve the kit proof text (edition 1.0, release candidate 1), including the emergency wording in "Run the outing". | Open | Uploading files to the shop |
| D-K2 | Authorise the comparison exercise with real volunteers, then decide: sell, revise or hold. | Open | Selling the kit |
| D-K3 | Approve the buyer licence wording, and decide whether future editions are included. | Open | Product page and terms |
| D-K4 | Keep the worked case fictional (default), or replace it with a real outing with participants' consent. | Default proposed | Nothing |
| D-K5 | Choose who keeps exercise notes and for how long. The default is to delete them 3 months after the decision. | Default proposed | Running the exercise |
| D-K6 | Confirm the price. 129 NOK is a test hypothesis, not a decision. | Open | Turning the shop on |

## Shop and delivery (D04)

| ID | Decision | Status | What it blocks |
|---|---|---|---|
| D-C1 | Who is the seller? The name, organisation number and address to show buyers fill `sellerName` and `sellerDetails`. | Open | Turning the shop on |
| D-C2 | Provider and account: Payhip with Stripe (preferred), or Gumroad as merchant of record. Which plan, Stripe availability for this seller, and accepting the provider's terms are owner-only actions. | Open | All shop setup |
| D-C3 | A verified support mailbox for buyers (`supportEmail`). | Open | Turning the shop on |
| D-C4 | Which countries you sell to, the currency, VAT handling, total-price display, and the right-of-withdrawal wording for instant digital delivery (`withdrawalText`). This needs a qualified legal or tax answer. The candidate makes no compliance claim. | Open | Turning the shop on |
| D-C5 | Earlier *Ruck Your Way Out* buyers: get into the old Gumroad account, check past orders, and set up a way for them to get help. Then decide what happens to `/library/ruck-your-way-out/`. | Open | Final legacy redirects, cutover |
| D-C6 | Authorise test purchases: a 100%-coupon test, provider sandbox, or a specific live charge and refund. | Open | Shop qualification |

## Newsletter (D05, D06)

| ID | Decision | Status | What it blocks |
|---|---|---|---|
| D-N1 | MailerLite account (preferred; Brevo or Listmonk as fallbacks): plan, two-factor login, accepting the data processing agreement. | Open | All newsletter setup |
| D-N2 | Sender name and address. Whether to use a sending subdomain, and who can change DNS to authenticate it. | Open | First send |
| D-N3 | Newsletter privacy text and retention. No open or click tracking (`trackingDisabled: true`) is the default. | Default proposed | Turning signup on |
| D-N4 | Did v1's newsletter endpoint ever collect real addresses? If it did, don't import them unless consent and a lawful basis are shown. Also decide whether the v1 newsletter archive is kept. | Open | Final legacy redirects |
| D-N5 | Authorise the first real issue and the cadence (every other Thursday is proposed). | Open | First send |

## Website, domain and release (D07, D08)

| ID | Decision | Status | What it blocks |
|---|---|---|---|
| D-M1 | Review the 46 `review` and 32 `retire` rows in [legacy URL decisions](legacy-url-decisions.csv). Search Console access would show which old URLs still get visits. | Open | Cutover |
| D-M2 | Use `ruckingrevolution.org` (apex) as the one canonical address, with `www` redirecting to it. | Default proposed | Cutover |
| D-M3 | Authorise merging the candidate to `main`. **A merge deploys production** on `ruckrev-revisited.vercel.app`. From then on that address sends `noindex`, so it drops out of search until the real domain is moved. | Open | Merge |
| D-M4 | When to move `ruckingrevolution.org` and `www` from the v1 Vercel project to v2, keeping mail (MX, SPF, DKIM, DMARC) records untouched. Requires a rehearsed rollback first. | Open | Public launch |
| D-M5 | Data controller identity and privacy contact for the privacy notice. | Open | Turning on newsletter or shop |
| D-M6 | How long the v1 project is kept as a rollback target after cutover. At least 30 days is proposed. | Default proposed | Retiring v1 |
