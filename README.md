# Rucking Revolution

A civilian rucking website for training, fitness assessments, resources and community leadership.

## Run locally

Use Node.js 22 or later.

```sh
npm test
npm run build
node scripts/check-site.mjs
npm run dev
```

Open http://127.0.0.1:4173/. The build exports the current route catalogue to `dist/`, including complete pre-rendered page content. Interactive controls use JavaScript. Counts on the site are derived from the actual catalogues.

Generated `dist/` is ignored by Git. Build locally or let CI/Vercel build from source. See [repository maintenance](docs/repository-maintenance.md) for the route inventory, header policy and dependency update procedure.

## Structure

- `src/app.mjs`: shared layout, route dispatch and testing-library interactions.
- `src/data/assessments.mjs`: structured fitness tests and official publisher links.
- `src/data/content.mjs`: section introductions, navigation and supporting guidance.
- `src/data/guides.mjs`: searchable catalogues of workouts, exercises, articles, route templates, field-note exercises, published first-person reports, crew guides and organiser-linked events.
- `src/data/event-route-editorial.mjs`: organiser-linked event dates, published route profiles and article source notes.
- `src/lib/landing.mjs`: home, Learn, Lead, illustrated resource navigation and publication guide.
- `src/data/launch.mjs`: launch switches (`hidden`, `preview`, `live`) and approved provider links for the newsletter and organiser kit. Invalid live settings fail the build.
- `src/lib/launch-pages.mjs`: *The First Three Rucks*, the organiser kit page and the newsletter page.
- `src/lib/legal.mjs`: legal documents, local choice export and privacy contact pathways.
- `src/lib/progression.mjs`: deadline-based training blocks and assessment-specific preparation.
- `src/lib/resource-pages.mjs`: collection rendering, pace and assessment calculations, training-week planning, checklists and local exports.
- `src/data/crew-development.mjs`: crew guides and leadership practice exercises.
- `src/lib/crew-practice.mjs`: filtered exercise selection and local practice plan export.
- `src/lib/icons.mjs`: transparent semantic SVG stencil symbols; legacy PNG files are retained but are not used as UI glyphs.
- `src/lib/catalog.mjs`: filter and comparison logic.
- `public/`: local images, icons, flags, branding and styles.
- `test/` and `e2e/`: Node and Playwright tests.
- `archive/nb-NO.json`: unpublished Norwegian interface strings.

## Editorial and operational principles

Use clear conversational English. Preserve official test names, requirements and publisher references. Do not imply that an illustrative route is a verified GPS route or that an event is currently accepting registrations. The website does not administer the assessments. Editorial images are illustrative.

Keep training guidance practical, adaptable and appropriate to the demands of the user's goal. Verify event and test requirements with their organisers. Review legal and privacy wording when hosting, tracking, forms or accounts change. No claim of accessibility conformance follows from automated testing alone.

GitHub Actions runs unit tests, the static build, asset checks and browser tests in the version- and digest-pinned Playwright container. Both jobs use Node.js 22. The GitHub actions themselves use their own Node.js 24 runtimes and are pinned to full release commit SHAs. Merge only after the checks pass for the reviewed commit.

For local browser testing, run `npm ci --include=dev --ignore-scripts`, `npx --no-install playwright install chromium`, `npm run build`, then `npx --no-install playwright test --config=playwright.config.mjs`. Update the exact Playwright version, npm lockfile, pinned container tag and digest together; verify Chromium before running the suite. Do not replace the locked install with an untracked ad hoc installation.

The privacy notice describes the application as implemented. Confirm controller identity, mail handling, hosting/log retention and data-processing arrangements with the responsible person before making compliance claims. Route profiles link to the published maps and elevation profiles; the site does not claim to have independently surveyed them. Training blocks are adjustable planning templates, not personalised coaching or readiness predictions.

## Local route inspection and field worksheets

The route hub reads user-selected GPX files in memory, with a 5 MB / 50,000-point limit. It renders the supplied track and estimates distance and, only when complete elevation is available, ascent/descent. The preview has no base map, routing engine or live location. Published route profiles continue to link to their actual source maps; no third-party track data is reproduced without permission. Five local editable worksheets are available in Tools & templates.

The delivery policy blocks native form submissions with CSP `form-action 'none'`; browser tools use event handlers and local downloads. Referrer information is suppressed and camera, microphone, geolocation and payment permissions are disabled. Verify these headers on the deployed site before claiming enforcement. Provider logs, identity, mail handling and retention still require operator confirmation.

The Testing Library retains early edits to prerendered search, select and comparison checkbox controls when JavaScript starts. Query-string choices still apply where controls have not been edited. Search updates immediately; clearing filters preserves the selected comparison items. Other static pages retain their form input during initialization. The comparison link reports clipboard success or failure without changing the button's accessible name. Static checks enforce English document language, a matching `no-referrer` meta policy and image `alt` attributes; these are limited checks, not an accessibility certification.

The event directory also filters by inclusive published start-date ranges and known/unknown dates. The local GPX track preview supports bounded pan and zoom using native buttons or mouse dragging; no map tiles or external requests are used. Geographical route profiles remain linked to their source maps.

International event entries distinguish organiser-confirmed dates from conflicting calendars. The detailed NSW activity disclosures separate published procedures from independent preparation. Flag artwork is locally bundled from flag-icons v7.5.0 under its MIT license. Any imported historical event photograph retains its source and date; no remote image is required at runtime.

## Public launch

The free guide, organiser kit page and newsletter page are switched in `src/data/launch.mjs`. Both offerings ship `hidden`, so they're unlinked, noindexed and left out of the sitemap. A `live` offering needs an exact allowlisted HTTPS provider link and its consumer details. The site has no checkout, signup form, subscriber store or order data. Paid files stay owner-held, and the build fails if document or archive files appear in `dist/`. Every host except `ruckingrevolution.org` gets `X-Robots-Tag: noindex`. Legacy v1 URLs are decided in `docs/launch/legacy-url-decisions.csv` and generated into `vercel.json`. See [docs/launch](docs/launch/README.md) for the owner guide, checklist and decision register.
