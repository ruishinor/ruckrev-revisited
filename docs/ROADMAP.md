# Rucking Revolution — remaining development roadmap

**Baseline 25 November 2026:** PR #34, `b9845cc1e4eba6e9d822bd8d86f43de897f5c134`, main and Vercel production alias confirmed READY. Local 156 unit + 82 browser tests green, hosted PR CI green. Post-merge Verify v2 run 45511338378 independently confirmed successful. Production route rendering not independently inspected in this review. No open PRs/issues at time of read. This roadmap consolidates retrieved conversations, logs and repository docs; it is not a claim to have searched every conversation or verified every page or competitor anew.

## Integration register — 25 November 2026

Current main and production alias independently resolved to PR #35, `38f535acbc7b26f604e5344e77fd9862b7181b4a`. Vercel deployment `dpl_21TfmfgbokeQynyVqrQKrnRvVept` READY; main run 45513470652 check/browser successful. No open PRs returned at inspection. Q02/Q03 delivered technically; Q04 remains open. Q01 live rendering not verified: direct retrieval unavailable. The inventory below is historical #34, not a fresh count. GitHub connector branch creation returned HTTP 403; local Git DNS failed. No parallel agent execution established.

Accountable ownership (roles, not claims of active parallel agents):

| Role | IDs |
|---|---|
| Integrator | Q02, Q03, X07, X10 |
| Engineering | Q04, Q11, X05, X06, X09 |
| Assessments | Q05, Q06, Q07, R01, R02, R03, R04 |
| P2 | Q08, C01, C02, C03, C04, C05, C06, C07, C08, C09, C10, C11, C12, C13, C14, C15, C16 |
| P3 | T01, T02, T03, T04, T05, T06, T07, T08, T09, T10, T11, T12, T13 |
| P4 | L01, L02, L03, L04, L05, L06, L07, L08, L09, L10 |
| P1 | W01, W02, W03, W04, W05, W06, W07, W08, W09, W10, W11 |
| P5 | R05, R06, R07, R08, R09, R10, R11, R12, R13, R14, R15, R16, R17 |
| UX | Q01, Q09, Q10, Q12, Q13, Q14, X01, X02, X03, X04, X08 |

Collaborators: Q09 domain owners; Q10/R12/X04 UX asset policy, domain factual relevance; R13/L08 P5 research and P4 publication; W04/C06/T05 assessments protocol, P1 records, P2 targets, P3 preparation; C14/W05 one integrated optional planner; R03/R04 P5 research support. Integrator owns shared route/schema changes. Optional proposals remain optional.

Wave A candidate: bounded Q04 cleanup of four unit suites; full residual browser/copy inventory and validation still pending. No source, security or CI changes. Do not close Q04 until exhaustive review.

## Public launch research

The [5 December launch research](launch-research/README.md) records the proposed free guide, paid organiser kit and newsletter, plus the implementation and migration checks. Product validation, provider qualification and domain cutover remain open.

**Launch candidate, 10 December 2026.** Branch `charlie/clever-wozniak-iahqb7` integrates the revised free guide, a hidden kit page and a hidden newsletter page behind fail-closed launch switches. It adds canonical links, sitemap, robots, host-conditioned noindex, a 404 page, a paid-file guard and 160 reviewed legacy URL decisions. Not merged: a merge deploys production. Status of each gate: [launch checklist](launch/LAUNCH-CHECKLIST.md). Owner decisions: [decision register](launch/DECISIONS.md). Provider qualification (newsletter and shop), the comparison exercise with real volunteers, editorial approval and cutover remain open.

## Current inventory and acceptance status

| Domain | Established baseline | Not established / remaining |
|---|---|---|
| Site | 283 routes; static builder; 205 guide entries; Learn/Train/Lead; search/filter/navigation | Comprehensive actual device/a11y/performance review, coherent journey review, production public route inspection |
| P2 challenges | 25 challenges, 11 categories, monthly rotation, 6 milestones, records, all generated illustrations and share cards; field guides merged | Editorial acceptance, advanced meaningful challenge families, progression and structured challenge workflows |
| P3 training | 50 workouts, 16 programmes (12 structured, 4 narrative), 54 articles incl plans | Practical depth/accuracy, practitioner review, diverse preparation for ambitious goals and existing programme quality |
| P4 community | 10 crew guides, 24 drills, 12 directory records; 3 original reports and 8 practice cases; linked practice history | Editorial depth, directory verification, authentic submissions, governance, longitudinal leadership and participation |
| P1 workspace | Local IndexedDB schema v3, backups, sessions/plans/goal/benchmark/challenge/crew records, event-to-programme workflow | Component-level benchmarks, useful long-term progress, local resilience/offline reload decision, actual device/usability review |
| P5 events/assessments | 46 events, 26 assessments (17 comparison-eligible, 9 scoped references), international sources, route templates/profiles, GPX preview | More verified international coverage, actual historical captures, individual source and protocol depth, image/rights gaps; CPAT photo outstanding |
| Reading | 9 verified bibliographic entries plus one unconfirmed lead; cover work previously reported complete | Rights review and user value of each recommendation; do not misrepresent unresolved title |
| Imagery | Latest patch acquired SEAL and GIGN; 47 distinct visual assets counted in editorial placement check, including graphics; 25 generated challenge illustrations | CPAT real photo, earlier exercise gaps, event and assessment photo relevance/rights review. Counts ≠ photographs or sufficient visual coverage |
| Delivery | P1–P5 functionality integrated; route/header policy centralised; prior shield-5 reported active | Full test pruning, canonical roadmap, actual permissions and release ergonomics |

Prior owner feature priority was P2 → P3 → P4 → P1 → P5. Keep that ordering for expansion. P0 corrective, source/safety and deployment work takes precedence; P5 source review for affected P2/P3 work proceeds in parallel. No arbitrary dates, feature quotas, point estimates or simulated progress. Tasks marked AUDIT need current inspection before implementation; OPEN confirmed gap or previously requested work not established complete; PROPOSED new recommendation, not a binding owner request. DONE-TECH means delivered, not editorially accepted. Optional work stays separate.

## P0 — stabilise and improve quality before expansion

| ID | State | Work | Acceptance / dependency |
|---|---|---|---|
| Q01 | OPEN | Verify production pages for #34 | Exact SHA and main CI already confirmed; live PJ, SEAL, GIGN, CPAT and challenge pages inspected, no CSS/asset mismatch. Production alias already verified. |
| Q02 | DONE-TECH | Adopt canonical content standards, test policy, lessons and roadmap | Repo docs installed, historical docs marked superseded for status only, not deleted; one current decision register. |
| Q03 | DONE-TECH | Apply bounded test pruning | Supplied patch; no source/CI weakening, preserved existing route IDs, all final required checks pass. |
| Q04 | OPEN | Complete remaining test inventory consolidation | Immediate: remove all residual verbatim public-copy assertions, prose hashes, word bans and copy-dependent selectors; replace with stable structural/behavioral checks. Retain real regressions, structured factual values and data/security. No arbitrary test target. |
| Q05 | OPEN | CPAT photograph | Actual relevant reusable image with provenance/permission; otherwise clearly identified protocol graphic + official gallery, open gap. Do not mislabel substitute. |
| Q06 | AUDIT | Every existing assessment page | Individual publisher manuals/forms, exact component scopes, values, dates, administration, preparation, source links; discrepancy register. Start with all nine reference-only entries and assess all 26. |
| Q07 | AUDIT | Assessment image review | Verify actual subject, provenance, rights, crop and caption for each; specifically FSK/MJK/KJK contextual mappings and GIGN demo. Review inaccurate imagery; distinguish placeholder. |
| Q08 | AUDIT | Existing 25 challenge guides | Human editorial review of each, practical execution, purpose, ambition, recordability; no padding. Preserve original targets/versions. Review at least beginner, advanced, team, reflection and service as representative UX. |
| Q09 | AUDIT | Existing event/article/workout/crew content | Page-specific acceptance, remove generic filler without content loss; source and authenticity; restore substantive original material where approved. |
| Q10 | AUDIT | Editorial asset rights and missing imagery inventory | All events, assessments, exercises, article covers, reading cover rights; actual image gap list with reason/source/caption. Prior 17 exercise gaps not independently reconciled; earlier stale reports not current facts. |
| Q11 | OPEN | Release portability | Focused LF `.gitattributes` policy without mass rewrite, Node 22 alignment, exact staging, no unnecessary clone/download, final full suite once and exact CI. |
| Q12 | AUDIT | Accessibility and mobile actual-device review | Keyboard, focus, reading order, contrast, touch targets, headings, labels, screen reader, zoom/reflow, at 320/360/desktop; fixes verified, not blanket WCAG claim. |
| Q13 | AUDIT | Production privacy/security | Real edge headers, data flows, third-party requests/cookies/storage, backup/delete disclosure, provider processing and privacy contact; no security weakening. |
| Q14 | AUDIT | Performance baseline | Measure actual route payloads, image bytes, JS startup, Core Web Vitals/real device constraints; choose meaningful budgets from observed baseline before gating. |

## P2 — challenges, adventures and participation

| ID | State | Work | Acceptance / dependency |
|---|---|---|---|
| C01 | OPEN | Challenge portfolio balance | Map current 25 by purpose, experience, duration, audience; identify redundant or missing progression; Q08. |
| C02 | OPEN | Distance challenges | Distinct 10/20/30/50 km-style targets where appropriate, entry prerequisites, route/exit and duration, practice links; graduated ambition rather than identical template. Proposed distances, not official standards. |
| C03 | OPEN | Cumulative endurance | Weekly/monthly/annual meaningful targets (e.g. 100 km month for prepared participants), capacity-based options, missed-day/recovery handling and progress logging. |
| C04 | OPEN | Elevation and terrain | Cumulative ascent, hill routes, descent competence, weather/turnaround; clear terrain prerequisites, optional familiar load. |
| C05 | OPEN | Multi-day journeys | Two-, three-, four-day options, resupply, sleep/foot care/recovery, stage planning and exit; no inferred readiness. |
| C06 | OPEN | Repeatable benchmarks | Distance/time/condition and chosen load protocol; compare like-for-like, no unsupported equivalence. W04 dependency. |
| C07 | OPEN | Hybrid and carrying challenges | Functional strength + walking formats, exact safe work/rest scheme, clear apparatus and scaling, distinct goals. T04 dependency. |
| C08 | OPEN | Team endurance and service | Shared objectives, roles, decision/pace and safe handovers, genuine community contribution with permissions; leadership links. |
| C09 | OPEN | Navigation and independent adventure | Checkpoints, legal paths, backup navigation, return/exit, route template and record. No fabricated official course. |
| C10 | OPEN | Seasonal and overnight formats | Winter/night/summer/overnight preparation, weather and daylight checks, graded options; link actual relevant guidance. |
| C11 | PROPOSED | Challenge pathways and discovery | Browse by duration/commitment, capability, experience, solo/team, available terrain; build coherent sequences without compulsory milestones. |
| C12 | OPEN | Recurring challenge progression | Monthly rotation should have distinct seasonal-neutral suggestions, dates and options; update records, community posts and graphics from shared authoritative targets. |
| C13 | OPEN | Achievement semantics | Self-reported personal progress, completed/adapted/stopped; optional externally documented achievements clearly distinguished; no public identity gate or invented verification. |
| C14 | PROPOSED | Practical challenge planner | Plan route, target, preparation programme and start date in one local workflow; explicit save and completion, no forced account. Integrate W03/W05. |
| C15 | OPEN | Challenge visual/editorial publishing | New challenges have distinct relevant illustration or licensed photo, approved real brand mark, download/share copy matching targets; no missing asset silent pass. |
| C16 | AUDIT | Actual participant experience | Review start-to-finish journeys for newcomer and experienced rucker; prioritise practical feedback over number of entries. |

## P3 — training depth and performance development

| ID | State | Work | Acceptance / dependency |
|---|---|---|---|
| T01 | AUDIT | All 16 programmes | Check actual schedules, progressive logic, weekly load/duration, recovery, baseline, missed sessions, route/equipment, goal relevance. Review with experienced coaches where needed. |
| T02 | AUDIT | All 50 workouts | Usable detailed execution, dosage/rest, realistic equipment and scaling, injury/return boundaries, exercise-specific imagery; distinguish multi-day sessions. |
| T03 | OPEN | Advanced long-duration preparation | Develop staged plans for long walks/rucks, ultra and multi-day goals from repeatable baseline; nutrition, foot care, recovery, terrain and logistics. No generic 4-week promise. |
| T04 | OPEN | Hybrid strength/endurance depth | Ruck-specific strength, movement quality, carrying, hills and graded intensity; clear prescription/adjustment, avoid maximal unsafe loading. |
| T05 | OPEN | Assessment-specific preparation | Link every formal protocol to actual practice components, common errors, measurements and realistic training sequence; official vs independent clear; Q06. |
| T06 | OPEN | Event-specific preparation | Connect actual structured programmes to relevant event variants, beginner/advanced constraints and rehearsal worksheets. Existing imported plans remain compatible. |
| T07 | OPEN | Recovery and returning after interruption | Practical guidance on missed sessions, easier weeks, sleep, fatigue, progressive return and when to seek qualified input; no diagnosis. |
| T08 | OPEN | Equipment and logistics | Footwear, pack fit, load placement/definition, hydration/nutrition, clothing, heat/cold/rain/night, refill and contingency planning; contextual not vendor sales. |
| T09 | AUDIT | Training article quality | Review 54 articles incl plans and original “Intensity drives adaptation”; concrete scenarios, actual relevant links, remove generic repeated prose. |
| T10 | OPEN | Legacy plan handling | Preserve four narrative plans; structured versions only if deliberate verified session prescription written, no inferred import. |
| T11 | PROPOSED | Coaching-oriented pathway selector | Meaningful goal, available weekly time and terrain, current repeatable capacity, contraindication/uncertainty prompts; no readiness score. W05. |
| T12 | OPEN | Digital publications | Printable/standalone useful guides and field worksheets, curated coherent content and brand; review existing quick guide and original publication ideas, no fabricated releases. |
| T13 | AUDIT | Practitioner and participant feedback | Assess programme progression and actionability; document reviewer/scope and corrections; no implied clinical endorsement. |

## P4 — community, leadership and editorial development

| ID | State | Work | Acceptance / dependency |
|---|---|---|---|
| L01 | AUDIT | Crew guides and drills | Review all 10 guides and 24 drills for distinct practical value, facilitation, constraints, inclusion and review; no fixed paragraph requirement. |
| L02 | OPEN | Longitudinal leadership development | Build coherent sequences from newcomer to co-lead, mixed-pace and contingencies; practice, review, follow-up, team feedback; no invented credentials. |
| L03 | OPEN | Crew operations tools | Practical meeting brief, route/exits, role rotation, group accountability, contingency, after-action notes and template exports; protect privacy. |
| L04 | OPEN | Community participation and service | Scalable real-world tasks, welcoming new members, access, mentoring and service with permission; event/challenge pathways. |
| L05 | AUDIT | Crew directory | Verify 12 public entries and contact/status, refresh dates, expand internationally with permission/public listing, no invented endorsements. |
| L06 | OPEN | Authentic reports | Preserve 3 approved first-person accounts verbatim; source new genuine reports, interviews and consent. Distinguish practice cases and third-party accounts. |
| L07 | OPEN | Editorial submissions governance | Manual email workflow exists; define review, rights/permission, attribution, sensitive details, retention and correction. Verify delivery/retention before stronger claims. |
| L08 | OPEN | Participant accounts for international events | Local-language accounts, direct permalink, permission if republishing, clearly attributed summaries and verified archives where possible. P5 source dependency. |
| L09 | PROPOSED | Community campaign resources | Useful monthly share packs, crew participation guides, challenges and branded downloadable material; no auto-posting or mandatory social media. |
| L10 | PROPOSED | Editorial curation and discovery | Thematic pathways linking Learn/Train/Lead, event stories and meaningful next steps; improve discoverability, not blanket article count increase. |

## P1 — My Training and continuity

| ID | State | Work | Acceptance / dependency |
|---|---|---|---|
| W01 | AUDIT | Workspace full real-user journey | New user can set goal, import plan, adapt week, log actual, benchmark, challenge attempt, crew review and backup; no hidden autosaves or record loss. |
| W02 | OPEN | Clear progress and history | Calendar and trends by activity, planned vs actual, load/time/distance, recovery context; no mixed-unit totals, no unsupported performance score. |
| W03 | OPEN | Goal/challenge/event coherence | Retain target date/edition, selected variant, version and chosen target; user can adapt without rewriting historic data; explicitly link plan and completion. |
| W04 | OPEN | Component-level assessment benchmarks | Stable component ID, protocol/version, direction, units, load and setup; historical comparability only when conditions match. Preserve old records and no inferred official pass. |
| W05 | OPEN | Programme discovery and adjustment | Use actual schedules and user capacity; show reason/limits, overlap, target date feasibility and alternatives; adapt future sessions explicitly and preserve actuals. |
| W06 | OPEN | Personal milestones and challenge progress | Use same challenge target/version, cumulative progress records, transparent adapted/stopped outcome; no verified badge claim. |
| W07 | AUDIT | Data portability and reliability | Restore v1/v2/v3, stale tabs, invalid/unsupported backup, quota and corruption, explicit deletion and exports; actual-device check. Maintain critical regression coverage. |
| W08 | PROPOSED | Offline reload resilience | Current site requires initial load; assess service worker, cache/version invalidation and storage behaviour before adding; no inaccurate offline claim. |
| W09 | PROPOSED | Backup reminders/export discoverability | Local explicit workflow with clear device limitations and backup recovery; no background notification implied unless actually implemented. |
| W10 | PROPOSED | Cross-device sync decision | Not currently implemented; default local-first. Evaluate need, threat model, data controller, authentication, deletion and operational cost before any backend. Not a committed feature. |
| W11 | OPEN | Leadership longitudinal history | Link drills to outing/goal and review; show follow-up, explicit record states and progression, no competence ranking. L02. |

## P5 — international research and catalogue maintenance

| ID | State | Work | Acceptance / dependency |
|---|---|---|---|
| R01 | OPEN | All 26 assessment source dossiers | Formal publisher, date/version, actual component protocols, source-specific thresholds, scope and original page references. Q06. |
| R02 | OPEN | SEAL/PJ/CPAT/SFAS/GIGN/FSK/MJK/KJK/vessel operator | Verify PR #34 claims against authoritative versions; enrich where available; current GIGN and SFAS full numerical protocols unconfirmed; do not invent. |
| R03 | OPEN | Renowned assessments across at least ten nations | Coverage exists in ten nations' armed forces tests, not necessarily highest-renown forces/selection tests. Identify exact internationally recognised test per nation when publicly verifiable; distinguish general forces standards. Broaden relevant occupational references. |
| R04 | AUDIT | Luc Léger / beep test diagram | Verify French Foreign Legion version, language translation, length and procedure; accessible exact original illustration matching Illinois quality. Existing diagram presence not proof content accepted. |
| R05 | OPEN | Event catalogue source review | All 46, verify variants, edition dates, routes, qualification, support, load, status; do not delete historical records. |
| R06 | OPEN | Danish Viking legacy long-distance solo march | Owner-described ~250 km lead; identify actual organiser/format and whether rucking, verify distance/date/history in Danish before listing; do not guess event identity. |
| R07 | OPEN | Hungarian military-tradition events | Explore national marches and historical/annual formats; reconcile already-added Hungarian event and date conflict, verify others; no duplication. |
| R08 | OPEN | Europe and Scandinavia | UK, France, Germany, Belgium, Ireland, Greece, Denmark, Sweden, Norway, other Europe, Ukraine where safe/appropriate; organiser rules/conditions and separate history. No claims of safe travel based on event existence. |
| R09 | OPEN | Global endurance and adventure | US/Canada, South America, Africa, Asia, Oceania; significant endurance walks, military-tradition marches, ultra/adventure and hybrid events; prioritise relevance over count. |
| R10 | OPEN | Research lead reconciliation | Compare existing 46 records against P2/P5 handoffs: Toughest, ARWS regional events, Patagonian Expedition Race, Japan Three-Day March (distinct Kyushu), GORUCK Selection/Team Assessment, Spartan Agoge/DEKA, Tough Mudder, Backyard Ultra, Expedition Alaska, UTMB variants, Rat Race Source to City, Barkley (unconfirmed). Some already exist; verify before adding. |
| R11 | OPEN | Historical snapshots | Actual dated Wayback captures with exact inspected URL, claims and timestamp; never substitute wildcard index. Multilingual original-source research. |
| R12 | OPEN | Event photos | Actual relevant licensed event photography for significant entries; attribution and capture provenance; label contextual material, don't use generated as documentary. Q10. |
| R13 | OPEN | Participant account research | Native-language and community discussions with clear attribution and permission; direct source links, source distinction, safe personal-data handling. L06/L08. |
| R14 | AUDIT | Published routes and GPX | Source/route distinction, current access, distance/ascent, maps, transport, no invented track; extend internationally. |
| R15 | PROPOSED | Basemap and route planning | Decide local map/OSM licensing, tile attribution, offline and privacy implications; current bounded GPX view is useful without basemap. No vendor dependency without need. |
| R16 | OPEN | Source-maintenance register | Claim-level dates, publisher revision/edition, uncertainty, review status, corrections and asset rights; optional bounded link review, no remote CI dependency. |
| R17 | AUDIT | Reading and resource catalogue | Verify nine bibliographic records and unresolved lead “The Comrades Way”; review cover permissions, actual links, related content. |

## Cross-cutting user experience and engineering

| ID | State | Work | Acceptance / dependency |
|---|---|---|---|
| X01 | AUDIT | Navigation and information architecture | Learn/Train/Lead, testing comparison, challenges/events, resources and My Training make sense to new/experienced users; no repetitive empty boxes; meaningful cross-links. |
| X02 | AUDIT | Search/facets and counts | Accurate visible totals based on registries, correct same-option matching, filter reset, unknown state; no hidden category ambiguity. |
| X03 | AUDIT | Visual hierarchy and branding | Approved mark/red/glyphs, readable text, unique relevant imagery and sensible layout on desktop/mobile; do not reintroduce credits/dev-history. |
| X04 | OPEN | Exercise imagery | Inventory remaining actual gaps, acquire/produce accurate movement-specific visuals; don't use unrelated image. Q10. |
| X05 | AUDIT | Build and assets | Prune demonstrably unused assets, preserve owner-protected originals, review large images/embedded SVG overhead based on measurement, no tracked dist. |
| X06 | AUDIT | Maintainability | Split only where change risk warrants it (e.g. oversized app or data modules); domain tests, explicit interfaces, no architecture churn by line count. |
| X07 | OPEN | Publication and correction workflow | One roadmap, source register, editorial review, corrections/history, owner-approved standards; change review notes; governance for active issues. |
| X08 | AUDIT | Legal and privacy wording | Public-facing accurate plain English, source/terms rights, provider verification, contributions, no unnecessary telemetry. Q13. |
| X09 | AUDIT | Dependency and CI security | Keep exact Playwright/pinned container, Node22, immutable actions, review changes together; ensure current rules and production build source. |
| X10 | PROPOSED | Final domain and legacy migration decision | `ruckingrevolution.org` older repo Coming Soon history is separate; do not change domain/legacy deployment or resurrect Red Rucker/Product automatically. Owner must deliberately approve cutover and redirects. |

## Competitive review — use as discovery, not feature copying

Prior conversations investigated GORUCK (participation and community/challenges), PATHFINDER (structured progression and challenge choice), SOFLETE (training depth and education), YOMP (ruck/hybrid formats), Green Beret Fitness (remote and tiered challenges and events), Spotter Up (editorial/practical human experience), ARWS (event discovery and formats), and related endurance diaries. Reuse broad ideas, not proprietary plans or content. Re-check current public offering only when it affects a specific implementation decision; this document has not rerun the full competitive web study. RR's differentiator is organiser-independent, civilian, inclusive access with connected preparation, local-first progress, credible source-linked assessments and real experiences. Do not pursue paywalls, mandatory membership, public leaderboards, social account requirements or extreme branding simply because competitors use them.

## Sequencing and exit gates

Wave A: Q01–Q05, Q06/Q08/Q10 audit inventories, Q11. Publish consolidation as a focused test/docs PR; no production content mutation. In parallel research CPAT and highest-risk assessment content. Wave B: C01–C10 and T01–T06, with Q06/Q07/R01/R02 factual support and Q12 checks. Pilot a few ambitious, distinctly authored challenge formats; review before scaling. Wave C: L01–L08, T07–T13, W01–W07/W11; integrate rather than replicate records. Wave D: R03–R17 in prioritised region/source batches, X01–X09 and real-world quality checks. Continuous Q09/Q12–Q14 throughout. Optional proposals C11/C14, L09/L10, W08–W10, R15 and X10 only when actual user value and constraints justify them. Keep old docs as historical records; update this single backlog and record exact merged/deployed/accepted state per ID.

No item is complete merely because a route exists, the source has a URL, a test passes or a preview is ready. Completion requires defined acceptance, verified exact candidate, production state and appropriate editorial/visual review. Mark externally blocked items openly and continue independent work. Do not substitute artificial content or weakening test gates to clear a roadmap item.
