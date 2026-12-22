# cabn towers: folders as structures you enter

Date: 2026-12-22. Status: approach approved by the owner (2026-12-22); this doc records it.
Proposal written 2026-12-21 against `feat/world-map-clearings` (PR #58, merged as 6e4086d).

## Intent

The owner, reviewing the PR #58 images: "if a repo (represented by a CABIN) has a ton of
portals, we should represent those portals as a new type (some structure like a tower or
something) as folders and that way we have full foldered file structures to prevent an
overflow of portals on any one page."

## Where the clutter is

- Each world is one flat plane. Every folder holding files is a clearing joined by roads;
  folders over 40 files split into annex clearings (`converter/src/cluster.ts`). Pass-through
  folders (no files of their own) are dropped (`tree.ts` `buildClusterTree`).
- One radial layout per world (`layout.ts` `computeLayout`). `world.json` is parsed strictly,
  so new data goes in sidecars and `CABN_VERSION` stays 1.
- Inside one clearing the problem is solved (annexes, spider webs). Across a world it is not:
  published worlds on 2026-12-21: cabn 107 clearings / 900 arches; safeascent 47 / 385;
  loosy-goose 21 / 183; fansent 8 / 77; savimae 18 / 72; skid 2 / 9.

## The concept (option A, approved)

- A **tower** is one folder subtree taken out of its parent's page. It is decided on the raw
  folder tree, so pass-through folders such as `packages/` can be towers.
- **Outside**: a small plot at the end of the road that led to that folder (a file-less layout
  node). Webs inside clearings are untouched.
- **Enter**: door animation, loading tracker ("Climbing into packages/engine..."), WorldScene
  restarts with `space: <towerId>` (the same restart path as switching layers).
- **Inside**: the folder's own clearing at the centre with a stairwell landing instead of the
  bonfire (or a bare landing when the folder has no files of its own), its inline subfolders as
  clearings, its sub-towers as plots. Each space has its own layout.
- **Leave**: step on the landing, or Esc at the hub, returns to the parent space at the tower's
  door. Esc in the root space goes to the shelf. The save keeps a position per space and the
  last space.
- **Converter owns all layout** (option A): it plans towers, lays out every space and writes the
  optional sidecar `towers.json`. `world.json` is unchanged, byte for byte.

## Owner's answers (2026-12-22)

| # | Question | Answer |
|---|----------|--------|
| 1 | Where a tower stands | (a) own plot at the road's end |
| 2 | Inside | **Indoor castle look, stone floors, windows with clouds and dragons in the background** (owner's words: "Indoor castle look/stone floors/etc. windows with clouds/dragons in the background") |
| 3 | When a folder becomes a tower | **(b) every folder with subfolders and at least 30 files** (not the page-budget rule) |
| 4 | cabn.json control | (a) automatic, plus `always`/`never` lists |
| 5 | Huge single folders | (a) keep webs and annexes; floors later |
| 6 | Map | (a) current space, breadcrumb, folder-tree list to jump |
| 7 | Search into a tower | (a) travel in and walk to the arch |
| 8 | Single-child chains | (a) merge ("packages / engine") |
| 9 | Look | (a) one design, 2-4 storeys by size, roof/banner in the world colour, lit door, flag |
| 10 | Rollout | **(b) on as soon as it ships** |

Release: the owner releases cabn (npm, then the site bump) once towers are built; no
intermediate release.

## The tower rule, precisely (Q3 + Q8)

Applied to the raw folder tree of the world's files (`.seyn` signs and `cabn.json` excluded,
cabn.json `sites` not counted):

1. **Chains merge first.** A folder with no files of its own and exactly one subfolder is the
   same node as that subfolder; the merged node runs from the chain's head to its tail
   (`docs` → `docs/specs` is one node). The tower stands where the head is and its label joins
   the names: `docs / specs`.
2. A merged node becomes a tower when its tail has **at least one subfolder** and its subtree
   holds **at least 30 files** (`towers.minFiles` in cabn.json, default 30).
3. **The root never becomes a tower**, nor does a chain hanging straight off the root's own
   chain (a source whose root holds a single folder and nothing else).
4. cabn.json `towers.always` forces a folder (any path along a merged chain names the node) to
   be a tower whatever its size; `towers.never` stops one; `towers.auto: false` leaves only the
   `always` list. A folder named in both lists is a config error, including by two different
   paths along one merged chain (`always: ["docs"]`, `never: ["docs/specs"]`). A path naming no folder is a warning,
   not an error (a branch's universe may not have it).
5. Towers nest: the rule runs again inside each tower. Order is deterministic (sorted walk,
   pre-order).

Pending the owner's confirmation of this reading, it is one switch, `TOWER_RULE_ON_MERGED_CHAIN` in
`converter/src/towers.ts`: `false` asks "has a subfolder" of the folder itself and exempts only
the root (the literal reading).

Note on rule 1: without it, a pass-through folder with one leaf subfolder of 30+ files would be
a tower holding a single clearing. Merging first means "has subfolders" is asked of the folder
whose contents the player actually sees.

### What the rule gives on the published worlds (2026-12-22)

Pinned by `converter/test/towers.test.ts` on the file lists of the published cabn and
safeascent worlds (`converter/test/fixtures/towers/`); the other four from a one-off run.

| World | Files / clearings | Towers | Deepest nesting | Root page after |
|-------|-------------------|--------|-----------------|-----------------|
| cabn | 899 / 107 | 18 | 4 (packages ▸ converter ▸ test ▸ fixtures) | 6 clearings, 16 arches, 3 towers |
| safeascent | 384 / 47 | 6 | 3 (backend ▸ app ▸ ml) | 10 clearings, 36 arches, 2 towers |
| loosy-goose | 182 / 21 | 4 | 1 | 7 clearings, 18 arches, 4 towers |
| fansent | 77 / 8 | 1 (`src / fansent`) | 1 | 6 clearings, 38 arches |
| savimae | 71 / 18 | 1 (`VideoMAE`) | 1 | 7 clearings, 23 arches |
| skid | 8 / 2 | 0 | - | unchanged |

The busiest single space on cabn is `packages/engine/tests` (7 clearings, 105 arches): the rule
stops at folders without subfolders, so huge flat folders stay webs and annexes (Q5). Some
towers hold little besides doors (`packages/converter`: one clearing of 5 files and two towers;
`packages/engine`: two clearings and two towers), so reaching `engine/src/systems` takes three
doors from the root.

## Data: `towers.json` (towersVersion 1)

```
{ towersVersion: 1,
  spaces: [ { id, path, label, parent, hub, clusters: [{ id, pos }], nodes: [{ id, kind, pos }],
              paths: [{ from, to, kind }] } ],
  towers: [ { id, path, label, host, fileCount } ] }
```

- `spaces[0]` is the root space (`id` `@root`, `path` `.`, `parent` null, `hub` the root
  cluster). Every other space has the id of its tower (`@tower/<head path>`), `path` is the
  chain's tail (the folder whose contents it shows), `parent` the space the tower stands in.
- `hub` is the cluster at the space's centre; null when the folder has no files of its own, in
  which case a `landing` node stands at the centre.
- `nodes` are the file-less layout nodes: a `landing` (`@landing/<space id>`) at the centre of a
  tower space with no hub (when there is a hub, the stairwell is drawn in the hub clearing), and
  `tower` plots (a plot's id is its tower's id).
- Every world.json cluster is in exactly one space (annexes go with their main clearing).
  Cluster ids are unchanged, so chunks, the search index, saves, visited clusters, signs and
  monsters keep working.
- Written only when the world has at least one tower; a flat world ships no `towers.json`.
- **Optional-sidecar contract**: the engine reads it with `parseTowers(json, manifest)`, which
  returns null on anything wrong (missing, garbled, future version, a cluster missing from every
  space or in two); null means the flat world.
- Compatibility: old bundle + new engine → flat; new bundle + old engine → flat (it never
  fetches the file); new + new → towers.
- `ConvertOptions.towers`: `"auto"` (default, Q10) or `"off"` (no sidecar).

## Plan of PRs

1. **Schema + converter planning.** `world-schema/src/towers.ts` (strict zod, `parseTowers`),
   cabn.json `towers` block; `converter/src/towers.ts` (`planTowers`, `layoutSpaces`,
   `buildTowers`); `cluster.ts` returns its shard-group tree; `convert.ts` writes `towers.json`.
   Tests: fixtures → expected towers; root never a tower; chains merge; deterministic; cluster ids
   identical; world.json byte-identical with towers on and off; sidecar validates.
2. **Engine pure module** `systems/towerSpaces.ts`: space view, space of a portal, route between
   spaces, totals inside a tower. Tests: fixture unit tests; `layoutWorldArches` per space.
3. **Art.** Outside: tower 2-4 storeys by size, roof/banner in the world colour, lit door, flag;
   map icon. Inside: **castle interior tileset** (stone floor tiles with edge and corner pieces,
   wall/rim pieces, rugs or flagstone variation, torches/banners as props), stairwell landing,
   and a **window backdrop**: tall arched castle windows framing sky with drifting clouds and
   distant dragons (parallax background layer). Pixel-RPG direction: colourful, Stardew /
   Pokemon B/W feel. Shadow-skin `tower` field (null default). Generated in
   `tools/asset-pipeline/src/world-art/tower.ts` (+ interior module). Tests: asset-pipeline,
   bundled-assets, check:packs.
   Delivered (2026-12-22): `pnpm -F @cabn/asset-pipeline tower-art`. Tower 96px wide (2/3/4
   storeys: 180/220/260px tall), landing 112x92px: inside the 180px default ring, so the converter
   needs no minimum radius for plots or landings. Tower and banner are two layers with disjoint
   pixels: the body (never tinted, carries every outline) and the tint layer (light neutrals,
   multiplied by the world colour). Storeys by folder size: `towerStoreysFor` in
   `engine/systems/towerSpaces.ts` (< 100 files 2, < 300 files 3, else 4).
4. **Scene**: space restart, enter/exit, loading tracker, per-space save, Esc, cross-space walks,
   chunk guard (file-less nodes never load a chunk), interior drawing with the castle tileset and
   window backdrop. Tests: forced-tower demo fixture; Playwright enter/exit/orb walk; one @core.
   Delivered (2026-12-22, PR 4): `scenes/towerSeam.ts` plus hooks in `WorldScene`. The scene
   restarts per space (`space`, `spawnAtCentre`, `pendingWalk` in `WorldSceneData`) and sees a
   per-space manifest (`spaceManifest`: plots and landing are file-less clusters, chunk "", so
   roads, clearings, arch budgets and the map take them unchanged; path monsters on a road into a
   tower stand on its door road). The interior is a world skin (`INTERIOR_SKIN`: castle floor for
   field and clearings) plus the north-wall backdrop in place of the sky. Positions are saved
   under `world:<space id>` (not "world": the flat layout a layer shows differs). Not done yet:
   map tower markers and breadcrumb (PR 5; the map shows plots as empty clearings meanwhile),
   layers inside spaces (PR 6; a layer shows the flat world), the map-details note on moving
   group signposts with the layer sink/raise.
5. **Map/HUD**: breadcrumb (`cabn ▸ packages ▸ engine`), tower markers with file badge, monster
   pip and timeline ring, folder-tree list, spyglass at doors, orb names the tower.
   Tests: worldMap.test, map.spec.
   Delivered (2026-12-22, PR 5): `summarizeWorldMap` takes the page's towers (`TowerSeam.mapTowers`,
   contents from `towerContents`) and drops plots and the landing from the clearings; `mapTowers`
   counts undefeated monsters and changed files; `react/MapFolders.tsx` (breadcrumb from
   `spaceTrail`, folder list from `towerTree`); the spyglass reads `nearTowerId`; the orb labels
   hits with `spacePathLabel`. New bus event `tool:enter-space`. Not done: moving group signposts
   with a layer's sink/raise.
6. **Layers, universes, pets** across spaces: hidden clusters go into the nearest visible
   ancestor's space, `placeShadowClusters` per space, hidden folders never towers in MVP;
   universes load `towers.json` too. Tests: shadowLayout, shadow-owner.spec.
   Delivered (2026-12-22, PR 6): the layer manifest gains optional `spaces` ({id, space, pos} per
   layer cluster); `convertShadow` fills it when given the base bundle's towers.json
   (`placeShadowInSpaces`: per space, centre first, plots and landing as obstacles); the engine
   shows `layerForSpace` (`systems/towerSpaces.ts`) of it in each space and keeps the space
   through a layer switch; a layer without `spaces` keeps the flat world. Universes needed no
   change (in-browser `convert` writes towers.json; the memory world serves it). Pets read the
   whole world's files. Group signs join the base arch riser.
7. **Docs and checks**: USER_GUIDE, guide tips, CHANGELOG, changesets; `CABN_LARGE_WORLD` spec
   times tower entry (< 1.5 s), RenderTexture count bounded. Then the owner releases and the site
   PR bumps engine/cli/world-schema and rebuilds the worlds.
8. Optional later: floors inside huge single folders (option D).

Rollout (Q10): the converter writes `towers.json` by default from PR 1, but no engine reads it
until PR 4, and nothing is released until the set is complete, so the site sees towers only
after the owner's release.

## Alternatives considered

- B. Engine computes towers at load: no schema change, but two layout owners and load cost on
  phones; serve-side shadow would need the same code. Rejected.
- C. A tower as a panel listing its contents: cheapest, but loses walkable arches. Rejected.
- D. Floors (Dragonspiral style): strong look, fixes huge single folders; new art and scene
  logic. Later, on top of A.
