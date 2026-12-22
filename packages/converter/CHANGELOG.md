# @cabn/converter

## 0.4.0

### Minor Changes

- 14252f3: Folders as towers with layers: the layer manifest gains optional per-space positions (`spaces`), `convertShadow` places shadow clearings per tower space when given towers.json, `cabn serve --owner` passes the bundle's towers.json, and the engine shows the shadow layer inside tower spaces. Pets read every space's files; group signposts sink and rise with their arches.
- 7b0be45: Folders as towers, first part: the converter decides which folders become towers (every folder with subfolders and at least 30 files, single-folder chains merged, the root never) and writes the layout of every tower's space to a new optional `towers.json`. `world.json` is unchanged. cabn.json gains an optional `towers` block (`auto`, `always`, `never`, `minFiles`); `ConvertOptions.towers: "off"` writes no `towers.json`. `@cabn/world-schema` exports the `towers.json` schema and `parseTowers`, which returns null (the flat world) on anything wrong. No engine reads the file yet.
- 139539e: Towers in the upside-down world: a world layer inside a tower recolours the castle floor and leaves the walls and windows; a hidden folder under a tower with no files of its own goes inside that tower (the layer's per-space `spaces` entries gain an optional `parent`); in the shadow realm every tower is its black-and-red self with a reddish glare (new shadow art, `WorldSkin.tower` gains `roofTint` and `glow`). Edge scenery no longer throws for a chunk past the bounds of a layer that adds no ground.
- 6e4086d: World map: one marker per clearing with its file count, drawn as the game's meadow in pixel style; crowded names are dropped rather than stacked. In the world, a clearing's arches stand grouped by file type. Busy clearings lay their arches out as a spider web of concentric rings that never outgrows the space the converter spaced the clearing for, with gaps wherever a road crosses a ring. The converter spaces clearings for that budget (real path angles and roads passing through), so rebuilt world layouts change.

### Patch Changes

- 98c2daa: A line carrying `cabn-allow-secret` (outside the key itself) no longer spawns a LeakedSecret magpie; the value is still redacted from pets and still keeps that file version out of git history.
- Updated dependencies [14252f3]
- Updated dependencies [7b0be45]
- Updated dependencies [139539e]
  - @cabn/world-schema@0.3.0

## 0.3.0

### Minor Changes

- ad0750a: Clearings sit much closer to their parents. The layout used to put every depth on one shared ring sized by the whole tree's leaf width and its biggest clearing, which left empty stretches of thousands of pixels between rings in big worlds. Each subtree now owns an angular wedge sized by what actually sits inside it, and each clearing sits as close to its parent as its wedge allows. Positions change, so worlds need rebuilding.

## 0.2.0

### Minor Changes

- 7a6dd0d: Showcase worlds for a portfolio shelf. cabn.json gains optional `world` (title, description, links, order) and `sites` (file-less web portals, at most one hero), shipped in a new `showcase.json` sidecar. A host can inject a cabn.json from outside the source (`ConvertOptions.config`, `cabn build --config`). The injected config owns the embed allowlist and the showcase (fail closed), and the repo's own `allowedEmbedOrigins`, `world` and `sites` are not used. `cabn build --name` and `cabn shelf --name` set display names. `--name` beats `world.title`, which beats the basename, and world.json and shelf.json agree. `convert()` never writes an absolute `meta.source`. Shelf entries carry description/links/heroUrl/order. The engine places the hero site's arch beside the spawn bonfire with a glow and shows a showcase card on cabin approach. `CabnGame` gains `assetBaseUrl` and `pets` props. `collectEmbedOrigins` and `collectWorldEmbedOrigins` give a host its CSP frame-src union and fail closed on non-origins. New shelf.json fields need @cabn/engine ≥ 0.2.0.

### Patch Changes

- 7a6dd0d: Raise the `zod` dependency floor to ^4.6.7, past GHSA-mrhx-c7xc-m3w5 (memory exhaustion while validating oversized constrained collections).
- Updated dependencies [7a6dd0d]
- Updated dependencies [7a6dd0d]
  - @cabn/world-schema@0.2.0

## 0.1.0

### Minor Changes

- First publishable release: world data model, the directory/zip -> world converter, the Phaser + React game engine, and the `cabn` CLI (build/inspect/shelf/serve).

### Patch Changes

- Updated dependencies
  - @cabn/world-schema@0.1.0
