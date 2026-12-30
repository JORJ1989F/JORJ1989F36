# JORJ1989F36: Unidentified: Test Flight

**Unidentified: Test Flight**. Choose one of 500 reported beings, take out one of the 18 kinds of object seen in the released UAP videos, and find out what it can do. Start on a dry lake bed on Earth and go anywhere, including other galaxies.

- 500 pilots, each sculpted from what its account says, with a real skeleton: they breathe, blink, look around and walk
- 18 kinds of craft, flown two ways: as an engineer could build them today, or on the invented Origin drive
- 68 test cards, 285 sightings that start where they were filmed, and seven voyages
- 100 real places on Earth, the Moon and Mars, built from measured elevation, each with a fact card and a timed ring race; landmarks such as the pyramids, Stonehenge, the Green Bank Telescope and the Apollo landers stand at their published sizes
- Realistic physics for as-built craft: the U.S. Standard Atmosphere, lift, drag, stall, gusts, buoyancy, and a two-stage rocket that reaches orbit
- Photographed ground, 3D clouds you can fly through, sea, mountains, the Moon, Mars, the planets, 42,288 real stars and 51 named galaxies
- A cockpit with working instruments, live sound, dust, spray, vapor and g-force
- Get out and walk, under the real gravity of wherever you are
- Keyboard and mouse, or controller

Part of [J@ck's Projects](https://jorj1989f.github.io/JORJ1989F10/).

| Title | Folder |
| --- | --- |
| Unidentified: Test Flight | `games/unidentified-test-flight/` |

## Turn the site on

1. Open **Settings**, then **Pages** in this repository.
2. Under **Branch**, choose **main** and **/ (root)**, then **Save**.
3. After a few minutes it is at https://jorj1989f.github.io/JORJ1989F36/games/unidentified-test-flight/

Everything it needs is in its folder. Browsers block this kind of page when it is opened straight from a disk, so run a small server in this folder first, such as `python3 -m http.server`, and open http://localhost:8000/games/unidentified-test-flight/

## What is inside

| Folder | What it holds |
| --- | --- |
| `games/unidentified-test-flight/` | The finished game: `index.html`, `game.js`, the pictures in `maps/` and the measured ground of each place in `sites/` |
| `games/unidentified-test-flight/art/` | Cover, banner and screenshots for the library |
| `source/` | The code it is built from. `source/src/` is the engine, `source/game/` the game, `source/data/` the maps and the workbook catalogues |

To build it again: `cd source`, `npm install`, then `python3 tools/build_bench.py . game web`. The result is in `source/dist/web/`.

## Where the facts come from

The videos, places and dates come from public releases, listed in the game under **Sources and notes**. Most of them have ordinary explanations, and the game says so where one is known. The build and flight figures are estimates, not official findings, and the Origin drive is invented. Heights are measured: about 90 m apart for the named places on Earth, about 470 m on the Moon and Mars, with finer rock, dunes and small craters added on top. Colours, trees and a few cliffs the grid is too coarse for (such as the buttes of Monument Valley and Uluru) are modelled.

Pictures and data by others are listed in `games/unidentified-test-flight/LICENSES.txt`.

Produced by Jack Orville Rose Jr 2026
