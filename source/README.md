# Flight-sim foundation kit

Engines, maps, model kits and tools for the UAP test-flight simulator. This is the foundation only: there is no game here yet.
Produced by Jack Orville Rose Jr.

## What is in it
| Folder | Contents |
|---|---|
| `src/universe` | Real solar system (orbits, spin, moons), real star catalogue access, 51 real galaxies, generator for every other galaxy, star system and planet, and the nested coordinate frames that keep precision from 1 m to a billion light-years |
| `src/planet` | Planet renderer (whole globe down to metre-scale ground), ocean surface and underwater, clouds, rings; real Earth and Moon terrain, modelled Mars, generated worlds |
| `src/render` | Sky and haze (physically based scattering), HDR pipeline with quality presets up to 4K, camera modes that copy the released footage (infrared white-hot / black-hot, short-wave IR, night vision, film, hand-held) |
| `src/sky` | 42,288 real stars in true 3D, 89 constellation figures that distort correctly as you travel, volumetric galaxies |
| `src/flight` | Flight engine (workbook envelope per craft + "origin" drive from hover to other galaxies), wind, gravity, failures, formations, 8 camera views |
| `src/input` | Keyboard, mouse, gamepad, touch; one control scheme per flight class |
| `src/craft` | Craft catalogue from the workbook and a hull kit with a model for all 18 object types plus the craft shapes named in the alien accounts |
| `src/alien` | Trait reader and figure builder for all 500 beings |
| `data/maps`, `data/stars.*`, `data/galaxies.json` | Real map pack |
| `data/workbook` | The workbook as game data + `coverage.md` (every row accounted for) |
| `dist/engine-test-bench.html` | One-file test bench: double-click to open |

## Commands
- `node tools/import-workbook.mjs <workbook.xlsx>`  re-import after editing the workbook
- `node tests/run.mjs`  30 engine checks (orbits, sky, terrain, flight against the workbook's numbers)
- `python3 tools/build_bench.py .`  rebuild the test bench
- `python3 tools/leaktest.py dist/engine-test-bench.html`  memory and crash check
- `python3 tools/build_data.py ...`  rebuild the map pack from source files

## Reported, estimated, assumed
- Workbook facts and estimates are used exactly as written. `aliens.json` lists, per being, which body traits the account did not state and were filled from that family's usual look (`filled`).
- Not in the workbook and therefore this kit's assumptions: pilot g-tolerance, eye height and eyesight; sizes of craft from the alien accounts; rocket burn time; place coordinates (approximate, city level; 14 sightings have no public location).
- The "origin" drive is invented for play; the "as built" drive is the workbook's engineering estimate.

## Known limits
- Real Earth maps are about 10-20 km per pixel; ground closer than that is generated detail. Mars relief is a feature model (Olympus Mons, Tharsis, Valles Marineris, Hellas, polar caps), not measured elevation. Other planets use real colour maps with generated relief.
- Alien figures and several craft are simple generated models: correct size and proportions, not finished art.
- Checked in a software renderer only; speed on a real graphics card and at 4K has not been measured.

## Data credits (check each licence before publishing)
Earth imagery and elevation: NASA Blue Marble / Visible Earth (via the three-globe package). Moon elevation: NASA LRO LOLA. Planet colour maps: Solar System Scope (CC BY 4.0).
Stars: HYG Database v3.8 (CC BY-SA 4.0). Constellation figures: d3-celestial (BSD-3). Rendering: three.js (MIT). Planet maps were fetched from public GitHub mirrors of those sources.
