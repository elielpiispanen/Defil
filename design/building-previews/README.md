# Building Design Previews

Rendered with the in-game iso primitives (`drawIsoPrism`, `drawPitchedRoof`,
`drawCylinderTower`, `drawWallWindows`) through a small software rasterizer
(`../miniCanvas.ts`) so the previews match the battle look. No game code is
changed by these images; the rasterizer reuses the exact production drawing
primitives.

Regenerate with `npx tsx design/render-previews.ts` (node stdlib only).

Proposed new categories and archetypes (36 total, roster 39 -> 75):

- `military/` — barracks, command post, armory, ammo dump, checkpoint, motor pool, field hospital
- `religious/` — chapel, minaret, mausoleum, monastery
- `transport/` — bus depot, parking garage, metro entrance, lighthouse, control tower
- `commercial/` — hotel, bank, supermarket, cafe, auto garage
- `recreation/` — stadium, gymnasium, library, bathhouse
- `agricultural/` — greenhouse, stable, tractor shed, water tower, haystack
- `heavy-industrial/` — refinery tower, brick kiln, sawmill, scrapyard, container stack, mine headframe

Per-category contact sheets and `all-buildings.png` sit alongside the numbered
individual renders (file numbers match across sheets). These are design
artifacts for review and can be dropped before merge.
