# Public launch

The launch candidate puts the [launch research](../launch-research/README.md) into the site. Nothing here is released until the owner decides to merge. Today both paid and signup actions are switched off.

| Read | For |
|---|---|
| [Owner guide](OWNER-GUIDE.md) | Running the newsletter, the kit shop and the switch-over, step by step |
| [Launch checklist](LAUNCH-CHECKLIST.md) | What's built, tested and approved, plus cutover and rollback |
| [Decision register](DECISIONS.md) | Every owner decision still open |
| [Legacy URL decisions](legacy-url-decisions.csv) | One row per v1 URL. `node scripts/legacy-redirects.mjs --write` regenerates the redirects in `vercel.json`. |

## Where things live

| Thing | Place |
|---|---|
| On/off switches, provider links, seller details | `src/data/launch.mjs` |
| Guide, kit page and newsletter page copy | `src/lib/launch-pages.mjs` |
| Canonical links, sitemap, robots | `scripts/site-meta.mjs`, written by `scripts/build.mjs` |
| Paid-file guard | `scripts/asset-exposure.mjs`, run by `scripts/check-site.mjs` and the tests |
| Full kit, print files, comparison exercise | **Owner-held only.** Never in this repository, `public/`, `src/` or a preview. `owner-held/` and `private/` are ignored by Git. |
