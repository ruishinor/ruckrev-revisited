# Rucking Revolution launch research

Research snapshot from 5 December 2026. Imported on 10 December 2026 as planning material. The repository's main revision at import was still `bfc69fa85c876413ea0932043c9aa8d21e7526b5`. Market assumptions, provider terms and observed URLs are dated. Review current conditions before acting on them.

| Offering | Proposed first release |
|---|---|
| Free | Improve *The First Three Rucks* at its existing route and provide a printable record. |
| Paid | Test *The First Four Group Rucks* at 129 NOK with volunteer hosts. Compare the kit against the existing free crew tools before committing to the product or its price. |
| Newsletter | *The Next Ruck*, every other Thursday. Qualify double opt-in and a managed owner dashboard before enabling the public link. |

Keep Revisited's static build and use ordinary links to qualified hosted signup and checkout. MailerLite and Payhip with Stripe are provisional candidates. The live provider flows, buyer demand, editorial approval and public domain cutover remain open. This import is a research record and gives no release authority.

## Read next

| File | Purpose |
|---|---|
| [Research and decisions](research.md) | Project baseline, options, pricing, validation and sources |
| [Editorial planning](editorial.md) | Free guide and product scope, newsletter cadence and calendar |
| [Experience specification](experience.md) and [layout concept](design/experience.html) | Public placements and newsletter administration |
| [Implementation handbook](handbook.md) | Architecture, provider setup, operating instructions and qualification |
| [Implementation work packages](implementation.md) | Dependency order and standalone assignments |
| [Migration plan](migration/launch.md) and [legacy URL inventory](migration/legacy-urls.csv) | Candidate mappings, release gates and rollback |
| [Local reference](reference/README.md) | Synthetic signup and checkout simulation |

The migration table has 160 items to review, including all 146 URLs from the observed legacy sitemap. Its 45 provisional destination entries need a content and indexing review before they become redirects. The reference uses no live service or real addresses. Run `node --test docs/launch-research/reference/demo.test.mjs` from the repository root.

## Owner-held publication material

Use the owner's `RuckingRevolution-Launch-Research-2026-12-05.zip` for editorial review and fulfilment assets.

- `editorial/free-guide.md` and `editorial/the-first-three-rucks.pdf`
- `editorial/newsletter.md` with editorial copy and the first three issues
- `product/group-ruck-kit.md`, `product/editable-templates.md` and `product/storefront.md`
- `product/the-first-four-group-rucks.pdf` and `product/group-ruck-editable-sheets.docx`

The full paid kit, print files and editorial drafts are kept with the owner. The public repository carries the planning record, migration inventory and synthetic reference. Treat all new content and integrations as proposed until their respective review and release gates pass.
