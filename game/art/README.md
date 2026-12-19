# Art pipeline

The game's 3D models are generated, not hand-modelled: Blender scripts build them from
code and CC0 MakeHuman assets, an optimizer turns the exports into small glTF files, and a
checker holds them to the style guide.

```
art/blender/*.py  --Blender-->  art/build/**.glb  --optimize.mjs-->  public/models/**.glb + manifest.json
     palette.json, ruckers.json                                          |
                                                          check.mjs  <---+  (STYLE.md rules)
```

| File | What it is |
|---|---|
| [`STYLE.md`](STYLE.md) | The style guide: the look, the palette, budgets and the looks-wrong checklist |
| [`palette.json`](palette.json) | Colours and budgets: the single source for scripts, renderer and checker |
| [`ruckers.json`](ruckers.json) | The characters: MakeHuman macros, skin, hair, garments and kit colour per variant |
| [`ASSETS.md`](ASSETS.md) | Third-party sources and their licences (CC0 only) |
| `blender/build_ruckers.py` | Ruckers and course staff: body, rig, fitted clothing, caps, straps and sockets, merged into one mesh and one texture atlas per character |
| `blender/build_gear.py` | The four rucks (10/20/30/45 lb) with flag mount and brand patch, one mesh each |
| `blender/build_props.py` | Trees, rocks, grass, arches, aid station, flags, stakes and pickups, with LODs |
| `blender/rr_common.py` | Shared Blender helpers (materials, palette lookups, export) |
| `optimize.mjs` | Material intent to glTF, joins, prunes, quantizes (no WASM decoder needed), writes the manifest |
| `check.mjs` | Validates the shipped models against the style guide (`npm run art:check`) |
| `build.mjs` | Runs the whole chain (`npm run art`) |
| `setup.sh` | Installs the pinned toolchain: Blender 4.5.18, MPFB 2.0.18 and the CC0 packs |

## Use

```bash
RR_TOOLS=/opt bash art/setup.sh   # once: toolchain into /opt (Linux x64)
npm run art                        # rebuild all models, optimize, check
npm run art -- props               # just one part: ruckers | gear | props
npm run art:check                  # check what is in public/models
npm run dev                        # then open /lookdev.html to inspect under game lighting
```

`BLENDER` and `RR_MH` override where the scripts find Blender and the MakeHuman assets.

Characters and rucks are drawn in one call each, so the Blender scripts merge their parts
and carry each part's material per vertex: its colour in the vertex colour, and its team
tint, roughness, metalness and emissive in the custom `_MAT` attribute (see
[`STYLE.md`](STYLE.md), section 4). Frame budgets are measured in the browser with
`node scripts/frame-budget.cjs` (section 9).

The generated files in `public/models` are committed, so the game builds without the
toolchain; the raw exports in `art/build` are not.
