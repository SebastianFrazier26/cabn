# @cabn/cli

## 0.3.1

### Minor Changes

- 86d8a39: The large runtime sprites ship 2-4x smaller per side (decoded sprite set 90.8 MiB to 26.5 MiB, WebPs 8.7 MB to 2.3 MB). The engine sizes them from the served texture's real dimensions, so on-screen sizes are unchanged with either the new set or an older full-size one. The minimap is capped at a third of a narrow game's width, and the player position reaches the store about 10 times a second while walking, with only the minimap's player dot rerendering.
- 4e413e2: Tower art for folders as towers: tower exteriors (2-4 storeys, with a tintable roof, banner and flag layer), the castle interior (flagstone floor sheet, back wall with arched windows, sky, clouds, dragons, torch, banner), the stairwell landing and a map marker. The engine exports their asset paths and frame sizes, `@cabn/cli` bundles them, and `WorldSkin` gains a `tower` field (null by default). Nothing draws them yet.
- 14252f3: Folders as towers with layers: the layer manifest gains optional per-space positions (`spaces`), `convertShadow` places shadow clearings per tower space when given towers.json, `cabn serve --owner` passes the bundle's towers.json, and the engine shows the shadow layer inside tower spaces. Pets read every space's files; group signposts sink and rise with their arches.
- b42ef98: Folders as towers in the game: a world with `towers.json` shows one space at a time, with a tower on a plot for each folder tower (enter at the door, a castle hall inside with a windowed north wall, back down at the landing). Walks to files in other spaces travel there first, and the save keeps a position per space and the last space. Worlds without towers, and worlds while a layer shows, are unchanged.
- 55cebca: Runtime sprites are lossless WebP (pixel-identical to the PNG art, about 58% smaller), battle frames load after the first scene instead of in the preload, the store ignores an unchanged player position (no per-frame minimap redraw while standing still), and the monster counter reads "N monsters roam this world" instead of "N bugs remain in this world". Hosts serving their own copy of the old `.png` sprite names must switch to the `.webp` names `@cabn/cli` bundles.
- 139539e: Towers in the upside-down world: a world layer inside a tower recolours the castle floor and leaves the walls and windows; a hidden folder under a tower with no files of its own goes inside that tower (the layer's per-space `spaces` entries gain an optional `parent`); in the shadow realm every tower is its black-and-red self with a reddish glare (new shadow art, `WorldSkin.tower` gains `roofTint` and `glow`). Edge scenery no longer throws for a chunk past the bounds of a layer that adds no ground.

### Patch Changes

- b7f2292: Cosmetic world fixes: a clearing's edge is one continuous outline instead of a chain of outlined boxes (the ground edge tiles no longer shade the sides they share), and props (cottages, trees, lamps, wells) no longer stack on each other or sit across an arch, including another clearing's.
- 4fcfcd7: World map: clearing markers that would overlap at the map's scale merge into one with the combined counts, and the large map's monster markers show their count. In the world, where a clearing's arches change type the ring opens a small gap (using only room it already has) with a waymarker signpost carrying the next group's emblem. The cli bundles the new signpost sheet.
- Updated dependencies [3fb562c]
- Updated dependencies [86d8a39]
- Updated dependencies [b7f2292]
- Updated dependencies [1ea6139]
- Updated dependencies [b4fb94e]
- Updated dependencies [31be825]
- Updated dependencies [a5bf69e]
- Updated dependencies [4e413e2]
- Updated dependencies [14252f3]
- Updated dependencies [a629f54]
- Updated dependencies [7b0be45]
- Updated dependencies [b42ef98]
- Updated dependencies [4fcfcd7]
- Updated dependencies [34670e9]
- Updated dependencies [3f2bcb6]
- Updated dependencies [55cebca]
- Updated dependencies [98c2daa]
- Updated dependencies [139539e]
- Updated dependencies [6e4086d]
  - @cabn/engine@0.4.1
  - @cabn/shadow-art@0.3.1
  - @cabn/world-schema@0.3.0
  - @cabn/converter@0.4.0

## 0.2.3

### Patch Changes

- ff9e060: `cabn serve` bundles its host page with esbuild 0.28 (was 0.27), which clears GHSA-g7r4-m6w7-qqqr. No behavior change.
- @cabn/shadow-art@0.2.3

## 0.2.2

### Patch Changes

- Updated dependencies [88452a6]
- Updated dependencies [f8d401d]
  - @cabn/engine@0.3.1
  - @cabn/shadow-art@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies [137a85c]
- Updated dependencies [71cd71d]
- Updated dependencies [63fc264]
- Updated dependencies [ad0750a]
- Updated dependencies [f9d56a6]
- Updated dependencies [f30ea7a]
  - @cabn/engine@0.3.0
  - @cabn/converter@0.3.0
  - @cabn/shadow-art@0.2.1

## 0.2.0

### Minor Changes

- 7a6dd0d: Showcase worlds for a portfolio shelf. cabn.json gains optional `world` (title, description, links, order) and `sites` (file-less web portals, at most one hero), shipped in a new `showcase.json` sidecar. A host can inject a cabn.json from outside the source (`ConvertOptions.config`, `cabn build --config`). The injected config owns the embed allowlist and the showcase (fail closed), and the repo's own `allowedEmbedOrigins`, `world` and `sites` are not used. `cabn build --name` and `cabn shelf --name` set display names. `--name` beats `world.title`, which beats the basename, and world.json and shelf.json agree. `convert()` never writes an absolute `meta.source`. Shelf entries carry description/links/heroUrl/order. The engine places the hero site's arch beside the spawn bonfire with a glow and shows a showcase card on cabin approach. `CabnGame` gains `assetBaseUrl` and `pets` props. `collectEmbedOrigins` and `collectWorldEmbedOrigins` give a host its CSP frame-src union and fail closed on non-origins. New shelf.json fields need @cabn/engine ≥ 0.2.0.

### Patch Changes

- 7a6dd0d: Raise the `zod` dependency floor to ^4.6.7, past GHSA-mrhx-c7xc-m3w5 (memory exhaustion while validating oversized constrained collections).
- Updated dependencies [7a6dd0d]
- Updated dependencies [7a6dd0d]
  - @cabn/world-schema@0.2.0
  - @cabn/converter@0.2.0
  - @cabn/engine@0.2.0
  - @cabn/shadow-art@0.2.0

## 0.1.0

### Minor Changes

- First publishable release: world data model, the directory/zip -> world converter, the Phaser + React game engine, and the `cabn` CLI (build/inspect/shelf/serve).

### Patch Changes

- Updated dependencies
  - @cabn/world-schema@0.1.0
  - @cabn/converter@0.1.0
  - @cabn/engine@0.1.0
