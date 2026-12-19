# Ruck Rush

A free 3D browser game for [RuckingRevolution.org](https://ruckingrevolution.org) that teaches rucking while you play. Phone and desktop, no download, solo or with friends from a shared link.

- **Score = pack weight × distance** (pound-miles or kilogram-kilometres), 4-minute rounds.
- **Real rucking, not running:** the default gait is a 15:00 min/mile march (the US Army 12-miles-in-3-hours standard) and the ruck shuffle (about 12:00 min/mile) is for short bursts; a long shuffle breaks form. One real second is one trail minute, so a round is a 4-hour ruck and the on-screen speed matches the pace on the HUD.
- Pick 10 / 20 / 30 / 45 lb (5 / 10 / 15 / 20 kg) before every round: heavier scores more per mile but drains stamina faster.
- Sand, mud, water and hills slow you. Water restores stamina, electrolytes halve the drain, gold plates double points.
- Hotspots become blisters unless you stop and tape them. Wet feet blister faster.
- The team flag must never touch the ground. Pass it, catch it, or everyone does burpees.
- Buddy carry a bonked or struggling teammate: their body weight counts for your score.
- Streak multipliers, cadre orders mid-round (including a one-mile time hack) and a ×2 final push in the last 30 seconds.
- Packs modelled on real rucks, unbranded: GORUCK-style slab rucks, a YOMP-style ruck and the classic ALICE pack, one per weight class.
- Shareable result card with score, placing, rank tier and Rucking Revolution branding.
- Email gate before the first match (name, email, unchecked marketing consent, privacy note).

This folder is a separate app with its own `package.json` and its own Vercel project. The main site build (`scripts/build.mjs` at the repository root) does not include it.

## Run it locally

```bash
cd game
npm install
npm run dev          # http://127.0.0.1:5173
npm test             # simulation, scoring and sign-up API tests
npm run typecheck
npm run build        # production build in dist/
npm run calibrate    # bot-only matches -> score distribution per pack weight
```

URL parameters for testing: `?dur=30` (short rounds), `?room=ABCDE` (invite link), `?server=ws://127.0.0.1:8787` (use the optional server), `?peer=host:port` (self-hosted PeerServer).

## How multiplayer works

One authoritative `Host` (`src/shared/host.ts`) runs the match: scoring, pickups, hotspots, flags, buddy carries, bots and the leaderboard. Each player's own movement is predicted in their browser and validated by the host (speed caps, no teleport credit).

- **Solo:** the host runs in the same tab.
- **Rooms (default):** the creator's browser is the host. Friends connect directly over WebRTC data channels; the public PeerJS service (`0.peerjs.com`) only introduces the browsers (and relays when a direct path is blocked). No game server to run or pay for. The room lives as long as the host keeps the game open; a worker timer keeps it running when the tab is in the background.
- **Optional dedicated server:** `server/index.ts` runs the same host code behind WebSockets, so rooms survive the creator leaving. Deploy it anywhere that runs a long-lived Node process (Render, Fly.io, Railway, a VPS; `Dockerfile` included), then build the client with `VITE_GAME_SERVER_URL=wss://your-server` and add that origin to `connect-src` in `vercel.json`. Vercel Functions are not suitable for this: rooms hold in-memory state and every player of a room must reach the same process.

## Sign-ups (email gate)

`api/lead.ts` stores each sign-up as a JSON file in a **private** Vercel Blob store: name, email, marketing consent (opt-in), the consent wording, privacy notice version, browser language, source and timestamp. No IP address or user agent is stored. A honeypot field, an origin check and a per-instance rate limit keep basic spam out. If the request fails, the game still unlocks and retries from the browser later.

Export or erase sign-ups with the admin key (`LEADS_ADMIN_KEY` environment variable in Vercel, at least 16 characters):

```bash
curl -H "Authorization: Bearer $LEADS_ADMIN_KEY" https://<game-domain>/api/leads -o signups.csv        # latest per email
curl -H "Authorization: Bearer $LEADS_ADMIN_KEY" "https://<game-domain>/api/leads?all=1&format=json"    # full history
curl -X DELETE -H "Authorization: Bearer $LEADS_ADMIN_KEY" "https://<game-domain>/api/leads?email=someone@example.com"
```

Only email people whose `marketingConsent` is `true`.

## Deploy (Vercel)

Project settings: root directory `game`, framework Vite (see `vercel.json` for build settings, security headers and caching). Connect a private Blob store to the project so `BLOB_READ_WRITE_TOKEN` is set, and add `LEADS_ADMIN_KEY`. `VERCEL_PROJECT_PRODUCTION_URL` is used at build time to make the social preview image URL absolute (or set `PUBLIC_SITE_URL`).

## Privacy and content

`public/privacy.html` is the game's privacy notice. Review it (and link it from the main site's privacy policy) whenever the sign-up, storage or multiplayer services change. Health wording in the game is deliberately cautious: real rucking is mostly brisk walking, start light and build gradually.

## Code map

| Path | What |
| --- | --- |
| `src/shared/` | Course generation, movement physics, protocol, host match logic, bots, units and tiers (runs in browser and Node) |
| `src/net/` | Solo, WebRTC (PeerJS) and WebSocket transports |
| `src/render/` | Three.js scene, terrain, characters, props, particles, camera |
| `src/game/match.ts` | Client match: local movement, interpolation, events, feedback |
| `src/ui/` | HUD, touch and keyboard controls, menus, result card |
| `src/audio/` | All sound and music, synthesized with WebAudio (no audio files): `library.ts` is the catalogue, `engine.ts` the buses and generated textures, `sfx.ts` what the game calls, `scene.ts` what is around the listener |
| `soundboard/` | The sound review page: `npm run soundboard` builds it into `soundboard/dist` with the game's own audio code |
| `art/` | The Blender asset pipeline and the style guide (`art/STYLE.md`, sound included) |
| `api/` | Sign-up endpoint and admin export (Vercel Functions) |
| `server/` | Optional dedicated WebSocket game server |

Fonts: Barlow Condensed (SIL Open Font License, `public/fonts/OFL.txt`).
