# Ruck Rush art style guide

A living document: what the game should look like, and how to tell when something
doesn't. Every asset and every look change is held against it. The measurable rules are
enforced by `npm run art:check` (marked **[check]** below); the rest are judged by eye,
with the [looks-wrong checklist](#10-looks-wrong-checklist) as the shared vocabulary for
feedback.

Colours, budgets and names come from [`palette.json`](palette.json), the single source of
truth for the Blender scripts, the renderer and the checker. Change a colour there, not in
a script.

Sound has its own section: [12. Sound](#12-sound).

## 1. The look in one paragraph

A sunlit late-afternoon trail race in the mountains. Stylised-real: real human proportions
and real gear, low-poly shapes with smooth shading, matte materials, and no
photographic textures. The palette is natural greens, packed-dirt browns and hazy
blue-grey mountains, with brand red and black on everything the event put there: arches,
flags, the aid-station canopy and the team kit. It must read instantly on a phone: the
runner, the trail ahead, the next checkpoint and the pickups stand out from the scenery.

## 2. Reference and what we take from it

Genre and quality bar: trail and ultrarunning games such as *Beware the Chair*. We take
the conventions: a chase camera behind a runner on a trail, finish arches with banners,
aid stations staffed by volunteers in hi-vis, and runners who visibly tire. We do **not**
take its look. Ours is warmer and brighter, with our own brand dressing and rucks on every
back.

## 3. Palette

All values are sRGB hex from `palette.json`.

| Group | Names | Use |
|---|---|---|
| Brand | `brand_red` #e23b2e, `brand_gold` #ffd24a | Arches, banner bands, flags, the golden plate, UI accents |
| Teams | `team_red` #e23b2e, `team_blue` #2f7fe0 | Rucker tees (tinted at runtime); must equal `TEAM_COLORS` **[check]** |
| Staff | `hivis` #d6f52a, `reflective` #d9dde0 | Course-staff vests |
| Kit | `kit_olive`, `kit_ranger`, `kit_coyote`, `kit_brown`, `kit_black`, `kit_charcoal`, `kit_sage` | Shorts and trousers; muted, outdoorsy. Rucker kit must use these **[check]** |
| Gear | `ruck_coyote`, `ruck_ranger`, `ruck_black`, `ruck_multicam`, `webbing`, `buckle` | Rucks and straps |
| Course | `trail`, `grass`, `grass_dry`, `sand`, `mud`, `mud_wet`, `rock`, `water` | Terrain; the renderer's terrain table must stay within 12/255 **[check]** |
| Vegetation | `pine`, `pine_dark`, `pine_light`, `bark`, `birch`, `birch_mark`, `leaf*`, `moss`, `grass_tip`, `grass_base` | Trees, bushes, rocks, grass tufts |
| Event | `tent_red`, `tent_white`, `table_top`, `cooler`, `flag_tape`, `arch`, `wood`, `metal` | Aid stations, stakes, arch feet |
| Sky and light | `sky_top`, `sky_mid`, `horizon`, `fog`, `sun` | Sky dome, haze, sunlight |

Rules:
- No pure black (#000) or pure white (#fff) surfaces. The darkest kit is `kit_black`
  #232427 and the brightest is `tent_white` #efece4.
- Saturated colour is reserved for things the player must notice: team colours, brand
  red, pickups (blue water, orange electrolytes, gold plate) and hi-vis.
- Every palette name a Blender script uses must exist **[check]**.

## 4. People: ruckers and course staff

Built from MakeHuman CC0 assets with MPFB in Blender
([`blender/build_ruckers.py`](blender/build_ruckers.py), variants in
[`ruckers.json`](ruckers.json)). Clothing and gear are programmed: garments are fitted by
MakeHuman's proxy fitting, then recoloured and adjusted in code.

- **Proportions:** real adult anatomy, no heroic or cartoon proportions. Heights 1.55 to
  1.98 m **[check]**.
- **Variety:** 8 rucker variants mixing sex, age, build, skin tone and hair; every match
  uses the least-used variants first, so a squad never looks cloned.
- **Kit:** a team-coloured tee (built near-white, tinted at runtime), shorts or tights in
  a `kit_*` colour, trail shoes, optional cap. Ruckers have a `kit_top` material **[check]**.
- **Course staff:** two cadre volunteers in a hi-vis vest with reflective bands, and a cap.
  They have a `kit_vest` material **[check]**.
- **Gear:** a ruck sized by pack weight (`ruck_10` / `_20` / `_30` / `_45`), shoulder and
  sternum straps fitted to each body, and a dark brand patch with the hex R mark. The team
  flag pole rides in the ruck's top-left pocket (`*_mount_flag`) **[check]**, its cloth
  trailing at 45 degrees so the chase camera sees it.
- **Materials:** matte. Roughness at least 0.82, skin 0.62, no metalness except buckles
  **[check]**. No image textures: colour lives in materials and vertex colours, and the
  only runtime texture is the brand mark.
- **Rig:** one 53-bone game skeleton shared by every part **[check]**, plus the sockets
  `socket_ruck`, `socket_head`, `socket_hand_l` and `socket_hand_r` **[check]**.

## 5. Motion

All animation is procedural (`src/render/human/motion.ts`), driven by the simulation.

- Cadence follows ground speed: about 120 steps a minute walking, 175 running and 205
  sprinting. The stride matches speed, so feet never slide.
- Load shows: the body leans further forward with a heavier pack, about 11 degrees more at
  45 lb. It leans into hills, uphill and down.
- Fatigue shows: below 60 stamina the head drops and the arm swing shortens. A bonk is a
  hands-on-knees stop.
- A blister becomes a limp; fixing it is a crouch to tape the foot.
- Turning banks the body into the turn.
- The buddy carry is a fireman's carry: the rider lies across the carrier's shoulders,
  belly down, head to the carrier's left. The carrier's right arm wraps the rider's legs.
- Celebrations and the volunteers' cheer are short and readable from 15 m.
- A body is never shown in its bind pose. The low-poly figure stands in until the model
  has loaded.
- The course is never dead still: trees, bushes and grass sway in the wind, with gust
  waves rolling across the field (`aSway` weights in `src/render/decor.ts`). Far trees,
  rocks and course furniture stay put.

## 6. The course

- **Trail:** a 6.8 m packed-dirt ribbon with darker, worn edges. Stakes with orange
  flagging tape mark it every 22 m, alternating sides.
- **Terrain:** smooth shading, coloured by type (grass, dry meadow, sand, mud, rock), with
  a tiling grass and dirt detail texture sampled at two scales so the repeat doesn't show.
  The ground darkens softly under every tree.
- **Vegetation:** three pine shapes, two birches, two bushes, three rocks and two grass
  tufts. Groves cluster where the forest field is dense, and a broken row of trees lines
  the trail. Grass tufts are lit like the ground they grow from.
- **Event dressing:**
  - Inflatable arches in brand red with the dark banner (11.6 m span at start and finish,
    10 m at checkpoints), flanked by feather flags.
  - An aid station at every third water spot: red canopy with an "AID STATION · WATER"
    valance, a table with two orange coolers, and a volunteer who cheers when you pass.
- **Pickups:** a blue water bottle, an orange electrolyte shaker and the golden bumper
  plate. They bob, spin and glow faintly in their colour, each with a light beam and a
  ground ring.
- **Backdrop:** a continuous mountain range around the course with baked haze (warm at the
  foot, cool blue-grey on the heights, snow on the highest peaks), and soft white
  billboard clouds.
- **Grounding:** props stand on the terrain at its height minus a few centimetres. Arches
  stand on the lower of their feet.

## 7. Light, atmosphere and camera

- **Sun:** low, warm late-afternoon light (`#ffe0b5`, intensity 2.6) from `SUN_DIR`.
  Shadows on high quality only: a 2048 map covering about 34 m around the player.
- **Sky light:** hemisphere sky `#cfe3ff` and ground `#6b5a3a` at 1.35, plus a cool fill
  (`#b9cbe6`, 0.85) opposite the sun, so a runner seen from behind while running into the
  sun keeps their colours.
- **Tone mapping:** ACES Filmic, exposure 1.05.
- **Haze:** warm fog `#e7c9a2` from 110 m to 520 m. The mountains carry their own baked
  haze instead.
- **Camera:** chase camera 6.4 m behind with a 3 m look-ahead and a slight downward pitch.
  Field of view 62 degrees in landscape, 74 in portrait (phones see more of the trail).

## 8. Brand in the world

- **Type:** Barlow Condensed, italic 900 for titles and 700 for subtitles.
- **Banner:** dark `#0d151a` with brand-red bands at top and bottom, the hex R mark at both
  ends, the title in `#f4efe6` and the subtitle in `#f0b9a8`.
- **Runtime textures:** canvas textures on glTF meshes need `flipY = false`, otherwise text
  appears upside down. Meshes that take a runtime texture (`banner_*`, `ruck_patch`) keep
  their UVs through optimization **[check]**.

## 9. Performance budgets

| Budget | Desktop (high) | Phone (low) |
|---|---|---|
| Triangles per frame | 400k | 200k |
| Draw calls per frame | 130 | 80 |
| Measured on the title screen, Dec 2026 | ~320k, 92 | ~160k, 53 |

To measure: `renderer.info.render` in the browser, with the dev hook `window.__rr` in
`npm run dev`.

| Asset | Budget **[check]** |
|---|---|
| Rucker | 12k tris, 10 draw calls, 650 KB |
| Course staff | 12k tris, 12 draw calls, 650 KB |
| Gear (all four rucks) | 5 draw calls per ruck, 150 KB |
| Props file | 8000 tris total, 300 KB, one draw call per prop plus its banner |
| Trees | full 700, LOD 120, far 40 tris |
| Bushes and rocks | 300 / 350 full, 80 / 100 LOD |
| Grass tuft | 40 tris |
| Small props, pickups, landmarks | 300, 500 and 900 tris |
| Textures | at most 1024 px |

LOD distances (`src/render/decor.ts`):
- Trees: full detail to 95 m, casting shadows to 50 m; LOD to 230 m; the far shape beyond.
- Bushes: full to 60 m, LOD to 150 m, then hidden.
- Rocks: full to 80 m, then LOD.
- Grass: a field of tufts 36 m around the camera (24 m on phones) that grows in at its
  edge.

## 10. Looks-wrong checklist

Use these names in feedback ("the arch text is mirrored", "the grass goes black"). Each
item lists the usual cause.

**People**
- *T-pose or bind pose on screen:* the model was shown before its first motion update.
- *Feet sliding (moonwalking):* stride or cadence out of step with ground speed.
- *Arms through the torso or ruck:* swing amplitude or clavicle too wide for the build.
- *Plastic or shiny skin and clothes:* roughness below 0.6, or metalness on fabric **[check]**.
- *Tee not in the team colour:* `kit_top` missing or not neutral **[check]**.
- *Feet floating or sunk:* root offset against ground height.
- *Flag pole growing out of the spine:* the ruck's flag mount was lost in optimization **[check]**.
- *Carried rucker clipping through the carrier's head, or legs sticking out stiffly:* carry
  poses or placement.
- *A black back when running into the sun:* fill light missing.

**Scenery**
- *Banner text upside down or mirrored:* `flipY`, or the panel's UV winding. Check
  `/lookdev.html?props=1`.
- *Plain colour where a logo should be:* UVs pruned in optimization **[check]**.
- *Props hovering over or buried in slopes:* placement ignores terrain height.
- *Near-black grass:* blades lit from the side; their normals must point up.
- *Grass you can't see from the camera:* blades thinner than a pixel at a few metres. Keep
  them 4 to 7 cm wide.
- *Smooth balls for bushes or tree crowns:* foliage is faceted like the pines (flat shaded,
  lumpy), never smooth spheres.
- *A lawn instead of a meadow:* one flat green with no tussocks or colour patches.
- *Lake or stream drawn as flat dark green:* something is drawn above the water plane.
- *Black mountains, or mountains floating over a band of sky:* inverted triangle winding.
- *Trees popping in nearer than about 60 m:* an LOD distance is too short.
- *A visible repeating tile on ground or water:* a single detail scale, or waves on a grid.
- *Everything one flat, saturated green:* missing detail texture or colour variation.
- *Trees that look pasted on:* the ground shade under trees is missing.

**Light and colour**
- *Garish primaries, pure black or pure white:* a colour that isn't in the palette.
- *Blown-out highlights:* exposure or emissive too high.
- *Pure black shadows:* hemisphere or fill light too low.

**Performance**
- *Stutter on phones:* over the frame budget. Measure before adding detail.

## 11. How to work

- **Toolchain:** `RR_TOOLS=/opt bash art/setup.sh` installs the pinned Blender, MPFB and the
  CC0 MakeHuman packs. See [`README.md`](README.md) and [`ASSETS.md`](ASSETS.md).
- **Rebuild everything:** `npm run art`, which runs the Blender scripts and then
  `art/optimize.mjs`. For one part: `npm run art -- props` (or `ruckers`, `gear`).
- **Check:** `npm run art:check`. Fix every FAIL before committing assets.
- **Look:** `npm run dev`, then open `/lookdev.html`:
  - `?v=r3&view=quad` shows a character from four sides.
  - `?lineup=1` shows every character.
  - `?anim=run&load=1` shows a motion strip.
  - `?carry=1&v=r2&rider=r6` shows the buddy carry.
  - `?props=1&only=tent,arch_cp` shows props.
- **Adding an asset:**
  1. Colours by palette name only.
  2. Stay within its budget.
  3. Add it to the required list in `art/check.mjs` if the game depends on it.
  4. Look at it in lookdev under game lighting.
  5. Update this guide when it adds a rule.

## 12. Sound

The sound follows the look: grounded and real first, with a warm, clear reward voice on
top. Everything is synthesized in the browser by `src/audio` (no recordings, nothing to
download). The sound board page (`soundboard/`, built with `npm run soundboard` into
`soundboard/dist`) plays the same code and collects a verdict and notes for each sound.

**What it should sound like**
- *The world is real.* Feet on gravel, sand, grass, mud, water and rock; a ruck that
  rattles harder the heavier it is; breathing that climbs with effort and turns ragged
  when stamina runs out; wind, leaves, birds, streams and the lake shore around you;
  volunteers chatting and cheering at the aid stations.
- *The race is a real race.* A start clock, an air horn, timing-mat chirps, cowbells, a
  cadre's pea whistle and big drums for the final push. No arcade beeps.
- *Rewards have one voice.* A wooden mallet (marimba-like) plays every "that was good":
  pickups, checkpoints, streaks, saves. It climbs in pitch with the streak. Bad news
  (blister, bonk, flag down) never uses the mallet: it gets thuds, sour tones and groans.
- *The music sits under the effects.* A driving electronic track in A minor that builds
  in layers from the start line to the final push. It never covers footsteps or rewards.

**Levels** (measured in a full mix, loudest 400 ms; keep new sounds in these bands)

| Layer | Level | Notes |
|---|---|---|
| Footsteps at ruck pace | about −27 dB | sprint about 3 dB louder; heavier packs a little louder |
| Breathing | −32 dB at ruck pace, −28 dB sprinting | spent breathing gets a faint voiced edge |
| Ambience beds | −32 to −37 dB | wind louder in the open, birds and leaves in the woods |
| Music | about −25 dB | the mute toggle is separate from effects |
| Pickups and small rewards | −16 to −20 dB | |
| Big moments (GO, lap, flag down, final push) | −11 to −13 dB | the master compressor and limiter catch the peaks |

**Sounds-wrong checklist**
- *Machine-gun footsteps:* the same take twice in a row; every surface needs several takes.
- *Chiptune, square-wave beeps:* off-style. Use the mallet, a bell or a real-world source.
- *A sound that stutters the game when it first plays:* its texture was built on the spot;
  add it to `TEX_ORDER` so `warm()` builds it ahead.
- *Music drowning the footsteps:* music bus too high.
- *Silence on phone speakers:* the sound lives below about 150 Hz; add an upper knock.
- *Clicks at loop points:* a texture without `loopable()`.

**Revising a sound:** change its recipe in `src/audio/library.ts`, bump its `rev`, rebuild
the board and update the artifact. Reviewers see "changed since your note" on that card.
