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
take its look, and we do not take its running. Ours is warmer and brighter, with our own
brand dressing and rucks on every back, and our ruckers march (see [5. Motion](#5-motion)).
The game teaches rucking, so what the ruckers do on screen must be what a good rucker does
on a trail.

## 3. Palette

All values are sRGB hex from `palette.json`.

| Group | Names | Use |
|---|---|---|
| Brand | `brand_red` #e23b2e, `brand_gold` #ffd24a | Arches, banner bands, flags, the golden plate, UI accents |
| Teams | `team_red` #e23b2e, `team_blue` #2f7fe0 | Rucker tees (tinted at runtime); must equal `TEAM_COLORS` **[check]** |
| Staff | `hivis` #d6f52a, `reflective` #d9dde0 | Course-staff vests |
| Kit | `kit_olive`, `kit_ranger`, `kit_coyote`, `kit_brown`, `kit_black`, `kit_charcoal`, `kit_sage` | Shorts and trousers; muted, outdoorsy. Rucker kit must use these **[check]** |
| Gear | `ruck_ranger`, `ruck_black`, `ruck_coyote`, `alice_od`, `alice_frame`, `webbing`, `webbing_charcoal`, `buckle`, `yomp_orange` | Rucks, frame and straps (see [Rucks](#rucks)) |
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
  a `kit_*` colour, trail shoes, optional cap. The tee is what takes the team tint
  **[check]**.
- **Course staff:** two cadre volunteers in a hi-vis vest with reflective bands, and a cap.
  Nothing on them takes a team tint, and the vest glows faintly **[check]**.
- **Gear:** a ruck chosen by pack weight (see [Rucks](#rucks)), shoulder and sternum
  straps fitted to each body, and a dark brand patch with the hex R mark. The team flag
  pole rides at the ruck's top left (`*_mount_flag`) **[check]**: in the side pocket of
  the slab rucks, on the frame of the ALICE pack. Its cloth trails at 45 degrees so the
  chase camera sees it.
- **Materials:** matte. Roughness at least 0.82, skin 0.62, no metalness except the
  reflective bands **[check]**. Skin, hair, eyes and garments keep their MakeHuman
  textures; every other colour is a flat palette colour.
- **One draw call per body** **[check]**: `merge_character()` in the script joins every
  part (body, garments, hair, eyes, brows, cap) into one skinned mesh with one material.
  The parts' textures share one 2048 × 1280 atlas and their normal maps a half-size normal
  atlas; each part's colour rides in the vertex colour, and its team tint, roughness,
  metalness and emissive in the custom `_MAT` attribute **[check]**, which
  `useMaterialValues()` in `src/render/assets.ts` reads. Every part casts a shadow, shoes
  and cap included.
- **Rig:** one 53-bone game skeleton shared by every part **[check]**, plus the sockets
  `socket_ruck`, `socket_head`, `socket_hand_l` and `socket_hand_r` **[check]**.

### Rucks

Four real rucking packs, recognisable by shape and colour, never by a logo
([`blender/build_gear.py`](blender/build_gear.py)). A heavier class gets a bigger, more
serious pack:

| Class | Pack | Recognisable by |
|---|---|---|
| 10 lb / 5 kg, `ruck_10` | Compact slab ruck in `ruck_ranger` (GORUCK Rucker style) | A boxy slab with rounded corners, thinner at the top; a hook-and-loop field with the patch over three rows of sewn PALS webbing; grab handles top and bottom |
| 20 lb / 10 kg, `ruck_20` | Classic slab ruck in `ruck_black` (GORUCK GR1 style) | The same build, a size up, with `webbing_charcoal` so the webbing reads on black |
| 30 lb / 15 kg, `ruck_30` | Tall low-profile ruck in `ruck_coyote` (YOMP style) | A laser-cut slot panel instead of sewn webbing, a full hook-and-loop field, a zip-down front with `yomp_orange` pulls, twin side compression straps, padded hip-belt wings piped in orange |
| 45 lb / 20 kg, `ruck_45` | Medium ALICE pack in `alice_od` (the classic US military rucksack) | The aluminium frame (`alice_frame`) showing at the sides and below the bag, with its shelf and kidney pad; a top flap with two straps; three external pockets with flaps and buckles |

- **Unbranded:** no maker names, logos, labels or tags on any pack. The one mark is the
  game's brand patch.
- **The patch is 3:2** and its outer face maps to the 192 × 128 brand-mark area at the
  top of the ruck's canvas (`patch()` in the script, `ruckMaterial()` in
  `src/render/assets.ts`). Keep both at 3:2.
- **One draw call per ruck** **[check]**: `merge_ruck()` joins the parts into one mesh.
  Each part's colour rides in the vertex colour and its roughness in `_MAT`; every face
  but the patch samples the white strip at the bottom of the canvas.
- **Fit:** the contact face sits at the origin and the pack extends behind the body. The
  slab and YOMP-style rucks ride high, between the shoulder blades; the ALICE pack rides
  low, its kidney pad on the lower back. No part may clip the hips, buttocks or swinging
  arms in the march or the shuffle; check with `/lookdev.html?packs=1&vs=r4,r2,r7,r8`.

## 5. Motion

All animation is procedural (`src/render/human/motion.ts`), driven by the simulation.

**Ruckers march; they never run.** Running under load multiplies the forces on knees,
ankles and shins (see the sources below), and the game teaches rucking. There are two
gaits:

| Gait | When | Speed (20 lb, trail) | HUD pace | Cadence |
|---|---|---|---|---|
| March | Always, by default | 1.79 m/s | 15:00 min/mile, 9:19 min/km | ~130 steps/min |
| Ruck shuffle | Shift or the SHUFFLE button, in bursts | 2.24 m/s | 12:00 min/mile | ~178 steps/min |

- **Speeds are real rucking speeds** (`src/shared/constants.ts`). The march is the US Army
  standard of 12 miles in 3 hours; the shuffle is a strong selection-course pace. A
  heavier pack slows the march (45 lb: about 17:00 min/mile) and terrain slows it further.
- **Time and distance are compressed by the same factor** (`TRAIL_SCALE`: 1 real second
  is 1 trail minute, 1 m in the world is 60 m of trail), so a 4-minute round is a 4-hour
  ruck and the HUD pace is the pace you see on screen.
- **The march:** a brisk walk with a heel strike, a near-straight knee at contact and
  about 58 degrees of knee bend in the swing. One foot is always on the ground.
- **The ruck shuffle:** short, quick, low steps (about 0.77 m against the march's 0.83 m),
  a midfoot landing with the knee already bent, feet kept low (the swing knee bends about
  70 degrees, where a run passes 100),
  elbows bent to about 80 degrees with a compact swing, and a slight forward lean. Only a
  small lift, never a running flight phase. Shuffling longer than 8 seconds breaks form:
  the HUD says so and the stamina cost climbs to double.
- **Feet under the hips:** feet land about 15 cm apart (`STEP_HALF_WIDTH`). The
  MakeHuman rest pose stands with the feet 40 cm apart, so the driver turns the legs in
  (`footIn`) and rolls the feet flat. Never a wide, bow-legged stance.
- The stride matches speed, so feet never slide.
- Load shows: the body leans further forward with a heavier pack, about 8 degrees more at
  45 lb, and the knees bend a little more. It leans into hills, uphill and down.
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

Sources for the paces, the gaits and the load-carriage risks:
- Paces and standards: [Ruck march (Wikipedia)](https://en.wikipedia.org/wiki/Ruck_march),
  [Army ruck march standards (Combat Fitness)](https://www.combatfitness.co/post/ruck-march-army-standards),
  [GORUCK: ruck march standards](https://www.goruck.com/blogs/news-stories/ruck-march-standards),
  [GORUCK: the 12-mile ruck](https://www.goruck.com/blogs/news-stories/12-mile-ruck),
  [SOFREP: rucking tips, hills and a 45 lb ruck](https://sofrep.com/specialoperations/rucking-tips-revisiting-hills-45-lb-ruck/),
  [British Army Annual Fitness Test (Wikipedia)](https://en.wikipedia.org/wiki/Annual_Fitness_Test),
  [GORUCK City Ruck events](https://www.goruck.eu/pages/city-rucks).
- Technique: [Military.com: fundamentals of rucking](https://www.military.com/military-fitness/general-fitness/running-and-cardio/fundamentals-rucking),
  [GORUCK: rucking tips](https://www.goruck.com/blogs/news-stories/rucking-tips),
  [HPRC: load carriage strategies](https://www.hprc-online.org/physical-fitness/training-performance/load-carriage-strategies),
  [The airborne shuffle](https://www.thewholehealthpractice.com/post/the-airborne-shuffle-why-faster-isn-t-always-better-when-rucking-with-a-heavy-pack).
- Load and injury: [Xu et al. 2017, tibial stress walking and running with load](https://pmc.ncbi.nlm.nih.gov/articles/PMC5363036),
  [PubMed 32058282](https://pubmed.ncbi.nlm.nih.gov/32058282/),
  [PubMed 28330449](https://pubmed.ncbi.nlm.nih.gov/28330449/).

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

| Measured in a solo match (4 ruckers), Dec 2026 | Desktop (high) | Phone (low) |
|---|---|---|
| Marching, after six seconds | 304k, 88 | 141k, 63 |
| Worst of 260 views around the course | 381k, 89 | 155k, 61 |
| Before the work below: marching | 401k, 241 | 245k, 185 |
| Before the work below: worst view | 509k, 338 | 264k, 191 |

What keeps a match in budget:

- **One draw call per body and one per ruck** (section 4): four ruckers cost 8 draws, not
  about 50.
- **Terrain and mountain range: one draw each.** Their chunks (32 m of terrain, 15 degrees
  of range) are tested against the view every frame, and the visible ones are written into
  the index whenever that set changes (`ChunkedMesh` in `src/render/chunked.ts`).
- **Clouds: one draw.** Every puff is a camera-facing quad in one mesh, sorted back to front
  (`CloudLayer` in `src/render/worldView.ts`).
- **Static props: one draw** (two on desktop: with and without shadows). Stakes, flag
  poles, tent frames, tables, jugs and arch frames are merged into one mesh at load.
- **Instanced, and only what shows:** trees, bushes, rocks and grass are one draw call per
  model and detail level; pickups, blob shadows and glow rings one per kind (desktop adds
  the shadow pass). Only the instances that show are packed into them: those on the field
  and, for pickups and the scenery, in view. An instance hidden by scaling it to zero would
  still count its triangles.
- **Out of view, shadow only:** scenery that casts shadows keeps everything near the camera
  in the shadow pass, since a tree behind the camera can shade the trail ahead, but the
  colour pass draws only what is in view.
- **Transparent rings and beams draw once:** `forceSinglePass` on double-sided transparent
  materials, which three.js otherwise draws twice (back faces, then front).
- **Scenery out of view is skipped** with 30 degrees of margin, and everything within 24 m
  stays. On phones a tree's near and middle levels (shadows to 50 m on desktop, detail to
  95 m) are one draw.

To measure: `npm run dev`, then `node scripts/frame-budget.cjs phone --sweep` (or
`desktop`). It plays a solo match with a 45 lb pack and reads `renderer.info.render` while
marching. With `--sweep` it then pauses, puts the camera every 15 m around the course looking
four ways with the squad alongside, and reports the worst view. It needs Playwright with
Chromium (`CHROMIUM=` points it at another browser) and fails when a frame is over budget.
The title screen costs less than a match: it has no ruckers.

| Asset | Budget **[check]** |
|---|---|
| Rucker | 12k tris, 1 draw call, 650 KB |
| Course staff | 12k tris, 1 draw call, 650 KB |
| Gear (all four rucks) | 1 draw call per ruck, 150 KB |
| Props file | 8000 tris total, 300 KB, one draw call per prop plus its banner |
| Trees | full 700, LOD 120, far 40 tris |
| Bushes and rocks | 300 / 350 full, 80 / 100 LOD |
| Grass tuft | 40 tris |
| Small props, pickups, landmarks | 300, 500 and 900 tris |
| Textures | at most 1024 px; a character's atlas 2048 px |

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
- *Running under a ruck (flight phase, high knees, long reach, fists pumping):* a gait
  table or a speed beyond `MAX_SPEED`. Ruckers march or shuffle, never run.
- *Riding a horse (feet wide apart, bowed legs):* the rest pose's A-stance leaking
  through; `footIn` or `STEP_HALF_WIDTH` in `motion.ts`.
- *HUD pace that doesn't match the speed on screen:* `MI_PER_UNIT` is not
  `TRAIL_SCALE / 1609.344`, or a speed constant drifted from the table in section 5.
- *Feet sliding (moonwalking):* stride or cadence out of step with ground speed.
- *Arms through the torso or ruck:* swing amplitude or clavicle too wide for the build.
- *Plastic or shiny skin and clothes:* roughness below 0.6, or metalness on fabric **[check]**.
- *Tee not in the team colour:* the tee lost its tint flag (`_MAT.x`) or isn't built
  near-white **[check]**.
- *A part in the wrong colour, or glowing, after a rebuild:* its vertex colour or `_MAT`
  values were not written; `merge_character()` or `merge_ruck()` in the Blender scripts.
- *Feet floating or sunk:* root offset against ground height.
- *Flag pole growing out of the spine:* the ruck's flag mount was lost in optimization **[check]**.
- *A maker's name or logo on a pack:* packs are unbranded; the only mark is our patch.
- *Only a corner of the hex mark on the patch:* the patch box lost its face-mapped UVs, or
  the canvas is not 3:2.
- *A pack floating off the back, or its frame through the hips:* the ruck's drop or depth
  in `build_gear.py`, or the body's `socket_ruck`.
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
- *Trees, rocks or pickups popping in at the edge of the screen:* the view-cone margin
  (`VIEW_MARGIN` in `decor.ts`) or the pickups' culling margin is too tight.
- *A hole in the ground at the edge of the screen:* a terrain chunk's bounds are wrong
  (`src/render/chunked.ts`).

## 11. How to work

- **Toolchain:** `RR_TOOLS=/opt bash art/setup.sh` installs the pinned Blender, MPFB and the
  CC0 MakeHuman packs. See [`README.md`](README.md) and [`ASSETS.md`](ASSETS.md).
- **Rebuild everything:** `npm run art`, which runs the Blender scripts and then
  `art/optimize.mjs`. For one part: `npm run art -- props` (or `ruckers`, `gear`).
- **Check:** `npm run art:check`. Fix every FAIL before committing assets.
- **Look:** `npm run dev`, then open `/lookdev.html`:
  - `?v=r3&view=quad` shows a character from four sides.
  - `?lineup=1` shows every character.
  - `?anim=march&load=1` (or `shuffle`, `walk`) shows a motion strip: side view on top,
    rear view below.
  - `?packs=1&vs=r4,r2,r7,r8&anim=shuffle` shows the four rucks on bodies, mid-stride.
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
| Footsteps at the march | about −27 dB | the ruck shuffle about 3 dB louder; heavier packs a little louder |
| Breathing | −32 dB on the march, −28 dB shuffling | spent breathing gets a faint voiced edge |
| Ambience beds | −32 to −37 dB | wind louder in the open, birds and leaves in the woods |
| Music | about −25 dB | the mute toggle is separate from effects |
| Pickups and small rewards | −16 to −20 dB | |
| Big moments (GO, time hack, flag down, final push) | −11 to −13 dB | the master compressor and limiter catch the peaks |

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
