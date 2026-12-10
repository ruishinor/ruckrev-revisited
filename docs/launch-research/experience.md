# Website and newsletter owner experience

[Open the responsive visual concepts](design/experience.html). Treat them as layout and workflow examples. Use the site’s existing typography, colours, link treatment and spacing at implementation.

## Website placements

| Entry | Desktop | Mobile | User outcome |
|---|---|---|---|
| Home | Keep the existing top-level navigation. Put *The First Three Rucks* under the existing starting-out section. Put one newsletter invitation near the site footer. | Put the guide link under the introduction and the invitation after main content. Avoid sticky banners. | Find and read the free guide directly. |
| Learn | Put the free guide in the featured position or restore its existing discovery link with clearer copy. | Stack feature and supporting links. Preserve readable measure. | Understand rucking and have an immediate activity. |
| Lead and Resources → Crew Guides | Use one small product card with preview near crew-planning materials. Retire the stale book promotion from shared feature placements once legacy obligations are understood. | Full-width single card in flow, with preview and format before purchase. | Compare free and paid resources from the same context. |
| `/learn/first-three-rucks/` | Keep guide in readable single column; place print with its log. | Use stacked record summaries. Put links after the content. | Read, print and save without signup. |
| `/resources/group-ruck-kit/` | Heading, concrete sample, file formats, displayed price, terms and checkout link. Keep free crew materials one click away. | Sample and product details precede purchase action. No sticky purchase control. | Inspect the actual deliverable, verify what buying includes, reach hosted checkout. |
| `/newsletter/` | Name, cadence, one sample issue or direct reading link, and signup action. | One action, email details and privacy link. Outbound link opens in same tab by default. | Choose to subscribe via a provider-hosted form. |
| Footer and legacy links | Link newsletter and existing Privacy/Terms. Keep product off primary navigation. Use public support for buyer access. | Preserve nav order, contrast, visible focus and sufficiently large controls. | Find privacy information and help even if a transaction failed. |

### Public interaction

- **Guide.** Navigation and article remain useful with JavaScript off. The print button can call the existing in-page binder. CSS removes site chrome in print. Browser print is optional functionality.
- **Signup.** Place primary email action above optional examples. Explain confirmation before departure. Hosted form asks only email. Current launch status controls whether that link is rendered. On provider outage the guide and newsletter sample remain available. An operator may disable the CTA without changing editorial routes.
- **Purchase.** Show what is included, price and terms, then go to hosted checkout. Payhip itself shows payment and download state. On return to the site show neutral support links. A return URL or browser visit does not update an order. Do not send recipient email, purchase identifiers or any tracking IDs via the site’s outbound links.
- **Keyboard and mobile.** Align visible and accessible names, tab order follows reading order, focus stays visible at page changes. Test headings, landmarks, links, errors, labels, actions and viewport on iPhone Safari and Android Chrome. Use keyboard and 200% zoom including external forms and checkout where possible.

### Text for states

| Trigger | Reader feedback | Where |
|---|---|---|
| Signup form accepted | “Check your inbox for a confirmation link.” | Hosted form |
| Signup cannot be confirmed | “Try requesting a new link. If the email still doesn’t arrive, try again later.” | Hosted result, if configurable |
| Signup confirmed | “You’re subscribed to The Next Ruck.” | Hosted confirmation |
| Unsubscribed | “You’re unsubscribed from The Next Ruck.” | Hosted unsubscribe result |
| Signup is intentionally unavailable | “Signup is closed for now. You can still read an issue here.” | Local public page |
| Payment fails | “Payment didn’t go through. Check the details or try another payment method.” | Hosted checkout, use provider wording if fixed |
| Paid, mail missing | “Check your receipt or the download page. If neither is available, send the order number from your receipt, or the email you bought with.” | Local support page or section |
| Checkout paused | “The kit isn’t on sale right now. You can read the sample below.” | Local product page |

## Owner dashboard operating specification

Use MailerLite’s authenticated dashboard. The diagram is a concept for task order and review surfaces, with equivalent vendor tool paths below. No custom panel or authentication is required inside v2 for launch.

| Task | Entry and desktop behaviour | Mobile behaviour | Verification or recovery |
|---|---|---|---|
| Work on an issue | Campaigns → Drafts. Open one named draft. Write title, preview line, body in the saved template. Select one group at the review step. | Single-column edit or use narrow preview. Owner may use desktop for sending if mobile vendor editing is awkward. | Close and reopen draft. Check that version, subject and body survive. Keep local source. |
| Preview and test | Preview in desktop and mobile widths; send test only to the owner or approved test address. | Read in actual mail clients on two narrow devices. | Test buttons and subjective readability. Use a real test-group campaign to verify personalised unsubscribe headers and links. |
| Send | Review subject, sender, unique issue ID, expected recipients, tracking toggles and time zone. Send immediately or schedule on the provider. | Dashboard must show the same chosen group and action. Owner confirms count and timezone before tapping. | Cancel a scheduled send before it starts. If request times out, reload campaign status and inspect provider queue. Re-click only if the action was clearly never accepted. |
| Results and recovery | Campaigns → Sent/Reports. Use accepted/processed, delivered-to-receiver, deferred, bounced and complaints where available. | Read the status and totals without lateral scrolling. | Check status before retrying. Keep suppressions. If partial sending, retry only confirmed unsent eligible addresses with the original issue ID or documented provider resume. If ambiguous, prefer a missed issue over a duplicate blast. |
| Subscribers | Subscribers → group and status. Search a specific address in the scoped group. Inspect confirmation, unsubscribe and bounce status. | Search first; show one relevant record. | Never re-enable a suppressed address based on a support email alone. Fresh confirmation is the only standard route back. |
| Export or erase | Filter and export within dashboard; confirm why and what fields before downloading. Process rights requests within the same identity or approved operational procedure. | View status on phone. Handle transfers from a managed desktop. | Check suppression and future eligibility after deletion. Store temporary export securely and delete per approved retention. |
| Settings | Account 2FA, domain and template are infrequent. Store recovery codes offline and grant least privilege. | Typical operator can inspect status without editing DNS. | MFA recovery and controlled mailbox recovery rehearsed privately. |

Common failure states are draft unable to save, quota reached, sender unauthenticated, schedule disallowed for the plan, partial failure and support mailbox unavailable. Show the owner what action is safe. Keep raw error identifiers for private support. Do not expose vendor internals in subscriber-facing copy. At acceptance, have the owner draft, preview, test, locate an unsubscribe, find one buyer and recover a download using one page of instructions without touching code.

## Purchase and fulfilment acceptance sequence

1. Read the preview directly, including with no account and no email.
2. Follow a qualified hosted checkout link. Inspect currency, total, explicit payment obligation, seller and immediate-delivery/withdrawal treatment.
3. Test abandoned checkout and declined payment when allowed by the sandbox. Neither produces download entitlement.
4. With a successful authorised test, verify the item and file version in the checkout confirmation and in order history. Download opens successfully on mobile and desktop. Close browser and use receipt later.
5. Simulate missing email using the order dashboard and support route. Resend to the verified purchaser. Restore download credits only as needed and identify whether an address correction needs extra validation.
6. Treat duplicate orders as two provider transactions. Reconcile before refund. A duplicate provider notification for the same order must never create a second delivery entitlement if provider/app integration is later added.
7. Test refund and material file replacement. Previously downloaded files cannot be remotely recalled. Confirm what happens to hosted access and update order/support records accordingly.
