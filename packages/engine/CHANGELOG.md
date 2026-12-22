# @cabn/engine

## 0.4.1

### Minor Changes

- 86d8a39: The large runtime sprites ship 2-4x smaller per side (decoded sprite set 90.8 MiB to 26.5 MiB, WebPs 8.7 MB to 2.3 MB). The engine sizes them from the served texture's real dimensions, so on-screen sizes are unchanged with either the new set or an older full-size one. The minimap is capped at a third of a narrow game's width, and the player position reaches the store about 10 times a second while walking, with only the minimap's player dot rerendering.
- b4fb94e: A file opened before its folder's chunk has loaded now waits for it (retrying a failed fetch) instead of showing "binary or unreadable file". New `CabnGame`/`createCabnGame` option `history` (default `true`): `false` never requests the world's `git/meta.json`.
- 4e413e2: Tower art for folders as towers: tower exteriors (2-4 storeys, with a tintable roof, banner and flag layer), the castle interior (flagstone floor sheet, back wall with arched windows, sky, clouds, dragons, torch, banner), the stairwell landing and a map marker. The engine exports their asset paths and frame sizes, `@cabn/cli` bundles them, and `WorldSkin` gains a `tower` field (null by default).
- 14252f3: Folders as towers with layers: the layer manifest gains optional per-space positions (`spaces`), `convertShadow` places shadow clearings per tower space when given towers.json, `cabn serve --owner` passes the bundle's towers.json, and the engine shows the shadow layer inside tower spaces. Pets read every space's files; group signposts sink and rise with their arches.
- a629f54: Folders as towers on the map: tower markers with the file count inside, a monster pip and the timeline ring; a breadcrumb inside towers; a folder list that reaches every tower and clearing; the spyglass at a tower's door lists what's inside; orb results name the tower a file is in.
- b42ef98: Folders as towers in the game: a world with `towers.json` shows one space at a time, with a tower on a plot for each folder tower (enter at the door, a castle hall inside with a windowed north wall, back down at the landing). Walks to files in other spaces travel there first, and the save keeps a position per space and the last space. Worlds without towers, and worlds while a layer shows, are unchanged.
- 4fcfcd7: World map: clearing markers that would overlap at the map's scale merge into one with the combined counts, and the large map's monster markers show their count. In the world, where a clearing's arches change type the ring opens a small gap (using only room it already has) with a waymarker signpost carrying the next group's emblem. The cli bundles the new signpost sheet.
- 34670e9: New `CabnGame` option `markdownImages` (default `false`): the markdown preview loads absolute `https:` images, lazily, without referrer or cookies. The host page must allow `img-src https:` in its CSP; see the README for the privacy trade-off.
- 55cebca: Runtime sprites are lossless WebP (pixel-identical to the PNG art, about 58% smaller), battle frames load after the first scene instead of in the preload, the store ignores an unchanged player position (no per-frame minimap redraw while standing still), and the monster counter reads "N monsters roam this world" instead of "N bugs remain in this world". Hosts serving their own copy of the old `.png` sprite names must switch to the `.webp` names `@cabn/cli` bundles.
- 139539e: Towers in the upside-down world: a world layer inside a tower recolours the castle floor and leaves the walls and windows; a hidden folder under a tower with no files of its own goes inside that tower (the layer's per-space `spaces` entries gain an optional `parent`); in the shadow realm every tower is its black-and-red self with a reddish glare (new shadow art, `WorldSkin.tower` gains `roofTint` and `glow`). Edge scenery no longer throws for a chunk past the bounds of a layer that adds no ground.
- 6e4086d: World map: one marker per clearing with its file count, drawn as the game's meadow in pixel style; crowded names are dropped rather than stacked. In the world, a clearing's arches stand grouped by file type. Busy clearings lay their arches out as a spider web of concentric rings that never outgrows the space the converter spaced the clearing for, with gaps wherever a road crosses a ring. The converter spaces clearings for that budget (real path angles and roads passing through), so rebuilt world layouts change.

### Patch Changes

- 3fb562c: A quick tap of Esc, or of a run's keys (Space, N, 1/2/4, Esc), is no longer dropped. They were read with Phaser's `Keyboard.JustDown`, which a key-up in the same pass of the key queue clears, so a tap on a slow frame did nothing: Esc at a tower's landing or the world's bonfire left you where you were. They now latch on key-down like Enter (`PressLatch`), read once a frame, and a run's keys are dropped while a panel is open in front of it.
- d3a30cb: Switching universes at the rift no longer logs a Content-Security-Policy violation: a file missing from an in-browser world resolved to a `data:,` url, which `connect-src` blocks, and now resolves to one shared empty `blob:` url.
- b7f2292: Cosmetic world fixes: a clearing's edge is one continuous outline instead of a chain of outlined boxes (the ground edge tiles no longer shade the sides they share), and props (cottages, trees, lamps, wells) no longer stack on each other or sit across an arch, including another clearing's.
- 1ea6139: Live embeds fail closed: when the engine cannot tell the host page's own origin (no window, an empty origin, a url that will not parse) it no longer frames the page and shows the static link card instead.
- 31be825: Rust, Go, YAML, TOML and shell files are syntax highlighted in the file view, the spellbook and arch previews, through `@codemirror/legacy-modes` (pinned, loaded per language on first use).
- a5bf69e: The file view colours code: TypeScript/JavaScript, Python, JSON, CSS and HTML files are syntax highlighted on the parchment page with the spellbook's colour roles, darkened to stay readable on parchment. Underscores in the file view are no longer clipped away.
- 3f2bcb6: Markdown files get a rendered preview in the file view: the Preview button or Alt/Option+P shows the file rendered (headings, lists, task lists, tables, quotes, code blocks, links), Esc or the Source button goes back to the page. Raw HTML shows as text, only http(s) links are clickable and open in a new tab without an opener or referrer, and images are described rather than loaded.
- Updated dependencies [14252f3]
- Updated dependencies [7b0be45]
- Updated dependencies [98c2daa]
- Updated dependencies [139539e]
- Updated dependencies [6e4086d]
  - @cabn/world-schema@0.3.0
  - @cabn/converter@0.4.0

## 0.3.1

### Patch Changes

- 88452a6: Smoother walking: streamed ground chunks and the night layer no longer issue one framebuffer capture per tile or per light, which removes the 50-200 ms hitches while walking. Output is unchanged (night differs by at most 5/255 per channel where lights overlap).
- f8d401d: Faster world entry on spread-out worlds: planning the path ribbon (the cobble placement and chunk index) no longer stalls the first frames for about a second. The output is unchanged, stamp for stamp.

## 0.3.0

### Minor Changes

- 63fc264: Every hotbar slot now shows its short label in world mode too (the opener's is now "Enter", not "Use"), and hovering, focusing or tapping a slot shows a card at the top right with the tool's name, key and a one-line description. Tool definitions carry that `description`. The bar shrinks its slots to fit narrow games (down to 360px) and sits above the bug counter below ~960px.

### Patch Changes

- 137a85c: The player walks at the same speed regardless of frame rate. Phaser's time step was replacing any frame slower than 200 ms with a 16.7 ms stand-in, so machines under 5 fps walked in slow motion; frames up to 500 ms now count as real time and the camera follow eases at the same rate at any frame rate.
- 71cd71d: The live page over a url arch no longer loads while the world is still entering, and no longer reloads when you brush past an arch. The first mount waits for world entry plus an idle moment; once mounted it stays until you are well clear of the arch (1.6x the mount radius) for 4 seconds, so turning back keeps the loaded page.
- f9d56a6: Trees no longer look sliced at chunk edges. In larger worlds the lazily planned forest filler was baked only into the 512px chunk that owned each tree, so any part of a tree outside that chunk was clipped by a dead-straight cut. Each chunk now also draws the parts of its neighbours' trees that reach into it.
- f30ea7a: Smoother walking: no more multi-second stalls near large clearings; faster world entry. A big clearing's ground is now baked as 512px tiles that stream in and out like the rest of the world instead of as one texture up to 2752x2784px, streamed chunk textures are recycled through a pool instead of being created and destroyed, the first screen bakes across the loading card's frames instead of in one block, and the unused WebAudio context is no longer created at boot.
- Updated dependencies [ad0750a]
  - @cabn/converter@0.3.0

## 0.2.0

### Minor Changes

- 7a6dd0d: Showcase worlds for a portfolio shelf. cabn.json gains optional `world` (title, description, links, order) and `sites` (file-less web portals, at most one hero), shipped in a new `showcase.json` sidecar. A host can inject a cabn.json from outside the source (`ConvertOptions.config`, `cabn build --config`). The injected config owns the embed allowlist and the showcase (fail closed), and the repo's own `allowedEmbedOrigins`, `world` and `sites` are not used. `cabn build --name` and `cabn shelf --name` set display names. `--name` beats `world.title`, which beats the basename, and world.json and shelf.json agree. `convert()` never writes an absolute `meta.source`. Shelf entries carry description/links/heroUrl/order. The engine places the hero site's arch beside the spawn bonfire with a glow and shows a showcase card on cabin approach. `CabnGame` gains `assetBaseUrl` and `pets` props. `collectEmbedOrigins` and `collectWorldEmbedOrigins` give a host its CSP frame-src union and fail closed on non-origins. New shelf.json fields need @cabn/engine ≥ 0.2.0.

### Patch Changes

- 7a6dd0d: Raise the `zod` dependency floor to ^4.6.7, past GHSA-mrhx-c7xc-m3w5 (memory exhaustion while validating oversized constrained collections).
- Updated dependencies [7a6dd0d]
- Updated dependencies [7a6dd0d]
  - @cabn/world-schema@0.2.0
  - @cabn/converter@0.2.0

## 0.1.0

### Minor Changes

- First publishable release: world data model, the directory/zip -> world converter, the Phaser + React game engine, and the `cabn` CLI (build/inspect/shelf/serve).

### Patch Changes

- Updated dependencies
  - @cabn/world-schema@0.1.0
  - @cabn/converter@0.1.0
