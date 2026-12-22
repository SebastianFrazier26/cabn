// Root-relative convention, independent of worldUrl: hosting apps copy
// assets/generated/{originals,placeholders} verbatim to <publicRoot>/assets/
// (see apps/demo/scripts/build-world.mjs). Keeping this separate from the
// world bundle means the same sprite set works across many converted worlds
// without duplicating sprites per-world.
//
// Every path below is written against this canonical base and rewritten at
// the point of use by assetUrl(), so a host can serve the sprites elsewhere
// (CabnGame's assetBaseUrl) without these import-time constants changing.
const ASSET_BASE = "/assets";
export const DEFAULT_ASSET_BASE_URL = ASSET_BASE;

let assetBaseUrl: string = ASSET_BASE;

/** Where the host serves the sprite set ("/assets" by default; a trailing slash is dropped). Process-wide: one base for every game on the page. */
export function setAssetBaseUrl(url: string | undefined): void {
	assetBaseUrl = (url ?? ASSET_BASE).replace(/\/+$/, "");
}

export function getAssetBaseUrl(): string {
	return assetBaseUrl;
}

/** A canonical "/assets/..." path as the host actually serves it. Apply exactly once, where the path is handed to a loader or an <img>. */
export function assetUrl(path: string): string {
	if (assetBaseUrl === ASSET_BASE || !path.startsWith(`${ASSET_BASE}/`))
		return path;
	return `${assetBaseUrl}${path.slice(ASSET_BASE.length)}`;
}

export const ASSET_KEYS = {
	cabin: "cabin",
	cabinet: "cabinet",
	characterIdle: "character-idle",
	portalArchStrip: "portal-arch-strip",
} as const;

export const ASSET_PATHS = {
	[ASSET_KEYS.cabin]: `${ASSET_BASE}/originals/cabin_256.webp`,
	[ASSET_KEYS.cabinet]: `${ASSET_BASE}/originals/cabinet_256.webp`,
	[ASSET_KEYS.characterIdle]: `${ASSET_BASE}/placeholders/character_idle_soft.webp`,
	[ASSET_KEYS.portalArchStrip]: `${ASSET_BASE}/placeholders/portal_arch_strip_soft.webp`,
} as const;

// portal_arch_strip_soft.png is 6 frames of 256x256 laid out horizontally
// (1536x256 total) — see assets/generated/placeholders.
export const PORTAL_ARCH_FRAME_SIZE = 256;
export const PORTAL_ARCH_FRAME_COUNT = 6;

// Portal-type overlays (2026-09-28): one static 256px frame per
// systems/archVariant.ts ARCH_VARIANTS entry, 5 per row, stacked over the
// animated base strip — tools/asset-pipeline's portal-variants.ts. Optional:
// without it every arch stays the plain generic one.
export const PORTAL_VARIANT_SHEET_KEY = "portal-arch-variants";
export const PORTAL_VARIANT_SHEET_PATH = `${ASSET_BASE}/placeholders/portal_arch_variants_soft.webp`;

// Arch-group waymarkers (2026-12-22): one frame per ARCH_VARIANTS entry, then
// the plain arch's, 7 per row — tools/asset-pipeline's group-signs.ts.
// Optional: without it the gaps between arch groups stay empty.
export const GROUP_SIGN_SHEET_KEY = "arch-group-signs";
export const GROUP_SIGN_SHEET_PATH = `${ASSET_BASE}/placeholders/prop_group_signs_soft.webp`;

export const BONFIRE_FRAME_COUNT = 4;

// M6 monster sprites. Ghost (M2) is a single static image — no idle animation
// — so it gets its own key rather than the frame-pair shape every other
// species uses (each rendered as two idle frames by tools/asset-pipeline, see
// its pixelmaps/*.ts). Species are keyed by string, not @cabn/world-schema's
// Species enum, so art can ship ahead of (or behind) the schema that names
// it; render/monsterSprite.ts falls back to shade, then ghost, for any
// species with no loaded frames.
const MONSTER_FILE_SLUG: Record<string, string> = {
	"rot-sprite": "rot_sprite",
	"warded-mimic": "warded_mimic",
	gremlin: "gremlin",
	ouroboros: "ouroboros",
	"will-o-wisp": "will_o_wisp",
	imp: "imp",
	magpie: "magpie",
	skeleton: "skeleton",
	bramble: "bramble",
	shade: "shade",
};

export const MONSTER_GHOST_KEY = "monster-ghost";
export const MONSTER_GHOST_PATH = `${ASSET_BASE}/placeholders/ghost_soft.webp`;

export function monsterFrameKey(species: string, frame: 0 | 1): string {
	return `monster-${species}-${frame}`;
}

export function monsterFramePath(species: string, frame: 0 | 1): string {
	const slug = MONSTER_FILE_SLUG[species] ?? species;
	return `${ASSET_BASE}/placeholders/${slug}_idle${frame}_soft.webp`;
}

/** Species with a real two-frame idle animation — everything except ghost. */
export const ANIMATED_MONSTER_SPECIES = [
	"rot-sprite",
	"warded-mimic",
	"gremlin",
	"ouroboros",
	"will-o-wisp",
	"imp",
	"magpie",
	"skeleton",
	"bramble",
	"shade",
] as const;

// Battle frames (2026-09-28): one hit flash + a three-frame defeat poof per
// species, ghost included, derived from each idle0 by tools/asset-pipeline's
// monster-fx.ts at the idle frame's exact size. Optional: FileScene falls
// back to its old tween-only shrug/fade when a species' frames didn't load.
export const MONSTER_DEFEAT_FRAME_COUNT = 3;

export const BATTLE_FX_MONSTER_SPECIES = [
	"ghost",
	...ANIMATED_MONSTER_SPECIES,
] as const;

function monsterSlug(species: string): string {
	return MONSTER_FILE_SLUG[species] ?? species;
}

export function monsterHitKey(species: string): string {
	return `monster-${species}-hit`;
}

export function monsterHitPath(species: string): string {
	return `${ASSET_BASE}/placeholders/${monsterSlug(species)}_hit_soft.webp`;
}

export function monsterDefeatKey(species: string, frame: number): string {
	return `monster-${species}-defeat${frame}`;
}

export function monsterDefeatPath(species: string, frame: number): string {
	return `${ASSET_BASE}/placeholders/${monsterSlug(species)}_defeat${frame}_soft.webp`;
}

function bonfireFrameKey(index: number): string {
	return `bonfire-frame-${index}`;
}

// Art for these three keys is being drawn on a parallel branch (feat/art-
// hierarchy-sprites) and may not exist in assets/generated yet. PreloadScene
// tracks per-key load failures and the world/shelf scenes fall back to an
// existing sprite (tinted cabinet for the tower, tinted portal frame0 for
// the bonfire, front sprite for the back view) so this branch runs green
// standalone and picks up the real art once both branches merge.
export const OPTIONAL_ASSET_KEYS = {
	wizardTower: "wizard-tower",
	characterIdleBack: "character-idle-back",
	bonfireFrame: bonfireFrameKey,
} as const;

export const OPTIONAL_ASSET_PATHS = {
	[OPTIONAL_ASSET_KEYS.wizardTower]: `${ASSET_BASE}/placeholders/wizard_tower_soft.webp`,
	[OPTIONAL_ASSET_KEYS.characterIdleBack]: `${ASSET_BASE}/placeholders/character_idle_back_soft.webp`,
	bonfireFrame: (index: number) =>
		`${ASSET_BASE}/placeholders/bonfire_frame${index}_soft.webp`,
} as const;

// M10b batch 1 (world art) — see tools/asset-pipeline/src/gen-world-art.ts,
// which renders all of these, and assets/generated/world-art/tile-index.json
// for the human-readable frame index this hardcodes. Optional, same
// graceful-fallback shape as wizardTower/bonfire above: WorldScene/ShelfScene
// fall back to the old tinted-ellipse-and-dashed-line ground/paths if any
// piece is missing, rather than a half-tiled scene.
export const WORLD_ART_BIOMES = ["meadow", "grove", "glade"] as const;
export type WorldArtBiome = (typeof WORLD_ART_BIOMES)[number];

export const BIOME_TILE_FRAME_SIZE = 32;
export const BIOME_TILE_SHEET_COLS = 5;
/** Base grass-variant frames are 0..VARIANT_COUNT-1; edge frames start at VARIANT_COUNT (see groundTiles.ts#tileFrameFor). */
export const BIOME_TILE_VARIANT_COUNT = 4;

export function biomeTileSheetKey(biome: WorldArtBiome): string {
	return `biome-tiles-${biome}`;
}
export function biomeTileSheetPath(biome: WorldArtBiome): string {
	return `${ASSET_BASE}/placeholders/${biome}_tiles_soft.webp`;
}

export const DECAL_SHEET_KEY = "world-decals";
export const DECAL_SHEET_PATH = `${ASSET_BASE}/placeholders/decals_soft.webp`;
export const DECAL_FRAME_SIZE = 24;
export const DECAL_COUNT = 6;

export const PATH_STAMP_COUNT = 3;
export function pathStampKey(index: number): string {
	return `path-stamp-${index}`;
}
export function pathStampPath(index: number): string {
	return `${ASSET_BASE}/placeholders/path_stamp_${index}_soft.webp`;
}

// M10b batch 2: "stone-lantern" -> "lamp-post" (upgraded design) and
// "log-pile" -> "stone-wall" (replaced, weaker of the batch-1 set per
// review) plus 3 new cottagecore props. Renamed rather than kept alongside
// the old names since nothing outside this pool ever names a prop directly.
export const PROP_NAMES = [
	"fence",
	"hedge",
	"lamp-post",
	"tree-small",
	"tree-large",
	"bush",
	"well",
	"signpost",
	"flower-pot",
	"stone-wall",
	"cottage",
	"flower-bed",
	"bench",
] as const;
export type PropName = (typeof PROP_NAMES)[number];

export function propKey(name: PropName): string {
	return `prop-${name}`;
}
export function propPath(name: PropName): string {
	return `${ASSET_BASE}/placeholders/prop_${name.replace(/-/g, "_")}_soft.webp`;
}

// The shelf's one-off decorative keep near the tower — not part of the
// PROP_NAMES scatter pool (see props.ts's castleKeep doc comment), so it
// gets its own optional key/path pair, same shape as wizardTower/bonfire.
export const CASTLE_KEEP_KEY = "castle-keep";
export const CASTLE_KEEP_PATH = `${ASSET_BASE}/placeholders/prop_castle_keep_soft.webp`;

// WorldScene's in-world directory marker (2026-09-28 playtest round 2
// replaced the procedural curio cabinet with an animated stone fountain —
// tools/asset-pipeline's world-art/world-fountain.ts). A horizontal strip of
// frames drawn unscaled (props' 2 screen px per cell), plus a gem overlay the
// scene tints with the world theme. Part of the worldArt bundle: without it
// WorldScene falls back to the photographic ASSET_KEYS.cabinet.
export const WORLD_FOUNTAIN_KEY = "world-fountain";
export const WORLD_FOUNTAIN_PATH = `${ASSET_BASE}/placeholders/prop_world_fountain_strip_soft.webp`;
export const WORLD_FOUNTAIN_FRAME_WIDTH = 112;
export const WORLD_FOUNTAIN_FRAME_HEIGHT = 116;
export const WORLD_FOUNTAIN_FRAME_COUNT = 6;
export const WORLD_FOUNTAIN_IDLE_ANIM = "world-fountain-idle";
export const WORLD_FOUNTAIN_GEM_KEY = "world-fountain-gem";
export const WORLD_FOUNTAIN_GEM_PATH = `${ASSET_BASE}/placeholders/prop_world_fountain_gem_soft.webp`;

// M10 art-consistency pass: replaces ASSET_KEYS.cabin (the photographic
// cabin_256.webp) for ShelfScene's per-world cabins — see
// tools/asset-pipeline's world-art/shelf-cabin.ts. Optional, same fallback
// shape as WORLD_FOUNTAIN_KEY: ShelfScene keeps the old cabin if this fails.
export const SHELF_CABIN_KEY = "shelf-cabin";
export const SHELF_CABIN_PATH = `${ASSET_BASE}/placeholders/prop_shelf_cabin_soft.webp`;

// Towers (2026-12-22, docs/superpowers/specs/2026-12-22-cabn-towers.md):
// tools/asset-pipeline's gen-tower-art.ts (world-art/tower.ts and
// castle-interior.ts). Props density, drawn unscaled; frame sizes are source
// px and checked against the grids by the pipeline's tower-art test. A
// tower is two layers with disjoint pixels: the body (never tinted) and a
// tint strip (roof, banner, flag; one frame per flag pose) the scene
// multiplies by the world colour.
export const TOWER_STOREY_COUNTS = [2, 3, 4] as const;
export type TowerStoreys = (typeof TOWER_STOREY_COUNTS)[number];
export const TOWER_FRAME_WIDTH = 96;
export const TOWER_FLAG_FRAME_COUNT = 4;
export function towerFrameHeight(storeys: TowerStoreys): number {
	return 100 + 40 * storeys;
}
export function towerBodyKey(storeys: TowerStoreys): string {
	return `tower-${storeys}-body`;
}
export function towerBodyPath(storeys: TowerStoreys): string {
	return `${ASSET_BASE}/placeholders/tower_${storeys}_body_soft.webp`;
}
export function towerTintKey(storeys: TowerStoreys): string {
	return `tower-${storeys}-tint`;
}
export function towerTintPath(storeys: TowerStoreys): string {
	return `${ASSET_BASE}/placeholders/tower_${storeys}_tint_strip_soft.webp`;
}
/** The stairwell at a tower space's centre, in place of the bonfire. */
export const TOWER_LANDING_KEY = "tower-landing";
export const TOWER_LANDING_PATH = `${ASSET_BASE}/placeholders/tower_landing_soft.webp`;
export const MAP_TOWER_ICON_PATH = `${ASSET_BASE}/placeholders/ui_map_tower_soft.webp`;
/** Same layout as the biome sheets (BIOME_TILE_*), so groundTiles.ts autotiles it unchanged. */
export const CASTLE_FLOOR_SHEET_KEY = "castle-floor-tiles";
export const CASTLE_FLOOR_SHEET_PATH = `${ASSET_BASE}/placeholders/castle_floor_tiles_soft.webp`;
/** One bay of the hall's back wall, tiling horizontally; its window glass is transparent. */
export const CASTLE_WALL_KEY = "castle-wall";
export const CASTLE_WALL_PATH = `${ASSET_BASE}/placeholders/castle_wall_soft.webp`;
/** The sky behind the windows, tiling horizontally. */
export const CASTLE_SKY_KEY = "castle-sky";
export const CASTLE_SKY_PATH = `${ASSET_BASE}/placeholders/castle_sky_soft.webp`;
export const CASTLE_CLOUD_NAMES = ["large", "small"] as const;
export type CastleCloudName = (typeof CASTLE_CLOUD_NAMES)[number];
export function castleCloudKey(name: CastleCloudName): string {
	return `castle-cloud-${name}`;
}
export function castleCloudPath(name: CastleCloudName): string {
	return `${ASSET_BASE}/placeholders/castle_cloud_${name}_soft.webp`;
}
export const CASTLE_DRAGON_NAMES = ["red", "teal"] as const;
export type CastleDragonName = (typeof CASTLE_DRAGON_NAMES)[number];
export const CASTLE_DRAGON_FRAME_WIDTH = 56;
export const CASTLE_DRAGON_FRAME_HEIGHT = 36;
export const CASTLE_DRAGON_FRAME_COUNT = 4;
export function castleDragonKey(name: CastleDragonName): string {
	return `castle-dragon-${name}`;
}
export function castleDragonPath(name: CastleDragonName): string {
	return `${ASSET_BASE}/placeholders/castle_dragon_${name}_strip_soft.webp`;
}
export const CASTLE_TORCH_KEY = "castle-torch";
export const CASTLE_TORCH_PATH = `${ASSET_BASE}/placeholders/castle_torch_strip_soft.webp`;
export const CASTLE_TORCH_FRAME_WIDTH = 24;
export const CASTLE_TORCH_FRAME_HEIGHT = 48;
export const CASTLE_TORCH_FRAME_COUNT = 4;
/** Two layers like the tower: the cloth (tinted, drawn first) and the rod, trim and emblem over it. */
export const CASTLE_BANNER_KEY = "castle-banner";
export const CASTLE_BANNER_PATH = `${ASSET_BASE}/placeholders/castle_banner_soft.webp`;
export const CASTLE_BANNER_CLOTH_KEY = "castle-banner-cloth";
export const CASTLE_BANNER_CLOTH_PATH = `${ASSET_BASE}/placeholders/castle_banner_cloth_soft.webp`;

// The guide NPC (tools/asset-pipeline's pixelmaps/guide-npc.ts): three idle
// frames on the player's own 24x32 grid at soften's cellSize 16, so she's
// drawn at the player's 0.125 scale and stands exactly as tall. Frame size
// and scale are of the source art: the served strip may be shrunk
// (artDownscale.ts), so guideNpc.ts slices it into GUIDE_NPC_FRAME_COUNT
// frames and scales it by its real size (render/sourceScale.ts). The bubble
// is the same density; the portrait is a React <img> in the dialogue box,
// not a Phaser texture. Optional: without the strip WorldScene draws a
// tinted player sprite in her place.
export const GUIDE_NPC_KEY = "npc-guide";
export const GUIDE_NPC_PATH = `${ASSET_BASE}/placeholders/npc_guide_strip_soft.webp`;
export const GUIDE_NPC_FRAME_WIDTH = 384;
export const GUIDE_NPC_FRAME_HEIGHT = 512;
export const GUIDE_NPC_FRAME_COUNT = 3;
export const GUIDE_NPC_SCALE = 0.125;
export const GUIDE_NPC_IDLE_ANIM = "npc-guide-idle";
export const GUIDE_NPC_BUBBLE_KEY = "npc-guide-bubble";
export const GUIDE_NPC_BUBBLE_PATH = `${ASSET_BASE}/placeholders/npc_guide_bubble_soft.webp`;
export const GUIDE_NPC_PORTRAIT_PATH = `${ASSET_BASE}/placeholders/npc_guide_portrait_soft.webp`;

// The .seyn signpost (tools/asset-pipeline's pixelmaps/signpost.ts): the
// guide NPC's 24x32 grid and density, drawn 48x64 like her.
// Optional: without it render/signposts.ts draws a small wooden board itself.
export const SIGNPOST_KEY = "seyn-signpost";
export const SIGNPOST_PATH = `${ASSET_BASE}/placeholders/prop_seyn_sign_soft.webp`;

// AI pets (tools/asset-pipeline's pixelmaps/pets.ts): four frames (idle,
// blink, walk A, walk B) on a 16x16 grid at cellSize 16, drawn at the
// player's 0.125 scale (source-art numbers; sliced and scaled by the served
// strip's real size like the guide's). Optional, like the guide: a missing
// strip draws a tinted spark instead.
export const PET_FRAME_SIZE = 256;
export const PET_FRAME_COUNT = 4;
export const PET_SCALE = 0.125;
export function petTextureKey(species: string): string {
	return `pet-${species}`;
}
export function petStripPath(species: string): string {
	return `${ASSET_BASE}/placeholders/pet_${species}_strip_soft.webp`;
}
export function petPortraitPath(species: string): string {
	return `${ASSET_BASE}/placeholders/pet_${species}_portrait_soft.webp`;
}

// The one shared sprite behind every ambient particle effect (fireflies,
// motes, embers, smoke — see render/effects.ts) — a smooth radial-gradient
// dot, not pixel art, so it isn't run through soften() the way everything
// else in placeholders/ is.
export const FX_SPARK_KEY = "fx-spark";
export const FX_SPARK_PATH = `${ASSET_BASE}/placeholders/fx_spark.webp`;

// M10a: the hand-drawn item icons (plus the opener's key, redrawn in the
// same style by the M10 art-consistency pass) and three sparkle particles from the
// approved UI mockup (assets/generated/ui/), copied into placeholders/ under
// their existing filenames rather than adding a fourth synced source
// directory to apps/demo/scripts/build-world.mjs — that directory also holds
// the mockup's own .html/.md files, which have no reason to reach a public
// asset folder. These are plain <img>/React assets (ToolHotbar, the
// per-tool open-burst effects), not Phaser textures.
export const UI_ICON_NAMES = [
	"spyglass",
	"orb",
	"bag",
	"quill",
	"wand",
	"key",
	"sign",
	// The owner's toolkit item (2026-09-29), drawn beside the sign item by
	// tools/asset-pipeline's signpost.ts.
	"owner",
] as const;
export type UiIconName = (typeof UI_ICON_NAMES)[number];

export function uiIconPath(name: UiIconName): string {
	return `${ASSET_BASE}/placeholders/ui_icon_${name}_soft.webp`;
}

// Spellbook toolbar icons (2026-09-28) — tools/asset-pipeline's
// ui-tool-icons.ts, same soft-rendered family and placeholders/ location as
// the hotbar item icons above.
export const UI_TOOL_ICON_NAMES = [
	"find",
	"replace",
	"rename",
	"format",
	"comment",
	"goto",
	"symbol",
	"fold",
	"unfold",
	"save",
] as const;
export type UiToolIconName = (typeof UI_TOOL_ICON_NAMES)[number];

export function uiToolIconPath(name: UiToolIconName): string {
	return `${ASSET_BASE}/placeholders/ui_tool_${name}_soft.webp`;
}

// Art-density pass (2026-09-28): pixel-art frames for the literal tool
// screens (crystal ball, spyglass lens, open satchel + its flap) from
// tools/asset-pipeline's ui-screen-*.ts — plain <img>/CSS assets like the
// icons above, laid out 1:1 at 3 CSS px per art cell.
export const UI_SCREEN_NAMES = [
	"orb",
	"spyglass",
	"satchel",
	"satchel_flap",
] as const;
export type UiScreenName = (typeof UI_SCREEN_NAMES)[number];

export function uiScreenPath(name: UiScreenName): string {
	return `${ASSET_BASE}/placeholders/ui_screen_${name}_soft.webp`;
}

export const UI_SPARKLE_COLORS = ["cyan", "gold", "violet"] as const;
export type UiSparkleColor = (typeof UI_SPARKLE_COLORS)[number];

export function uiSparklePath(color: UiSparkleColor): string {
	return `${ASSET_BASE}/placeholders/ui_sparkle_${color}@8x.webp`;
}

// M10 atmosphere pass (2026-09-28) — edge scenery, horizon skyline, night sky
// ornaments and the path-ribbon pieces, all from gen-world-art.ts (see
// world-art/scenery.ts). Optional as a group, same graceful-fallback shape as
// worldArt: missing any one skips edge scenery/skyline and keeps the old
// strip-stamp paths (PreloadScene's `atmosphereArt`).
export const SCENERY_NAMES = [
	"pine",
	"oak",
	"blossom-oak",
	"shrub",
	"rock-small",
	"boulder",
	"berry-shrub",
	"flower-patch",
	"reeds",
	"mushroom",
	"fallen-log",
	"stump",
	"ruin",
	"windmill",
	"windmill-sails",
	"pond",
	"waymarker",
] as const;
export type SceneryName = (typeof SCENERY_NAMES)[number];

export function sceneryKey(name: SceneryName): string {
	return `scenery-${name}`;
}
export function sceneryPath(name: SceneryName): string {
	return `${ASSET_BASE}/placeholders/scenery_${name.replace(/-/g, "_")}_soft.webp`;
}

export const SKYLINE_PIECES = [
	"castle",
	"watchtower",
	"village",
	"hill",
	"treeline",
] as const;
export type SkylinePiece = (typeof SKYLINE_PIECES)[number];
export type SkyVariant = "day" | "night";

export function skylineKey(piece: SkylinePiece, variant: SkyVariant): string {
	return `skyline-${piece}-${variant}`;
}
export function skylinePath(piece: SkylinePiece, variant: SkyVariant): string {
	return `${ASSET_BASE}/placeholders/skyline_${piece}_${variant}_soft.webp`;
}

export const SKY_DAY_KEY = "sky-day";
export const SKY_DAY_PATH = `${ASSET_BASE}/placeholders/sky_day.webp`;
export const SKY_NIGHT_KEY = "sky-night";
export const SKY_NIGHT_PATH = `${ASSET_BASE}/placeholders/sky_night.webp`;
export const SKY_MOON_KEY = "sky-moon";
export const SKY_MOON_PATH = `${ASSET_BASE}/placeholders/sky_moon_soft.webp`;
export const SKY_STAR_KEY = "sky-star";
export const SKY_STAR_PATH = `${ASSET_BASE}/placeholders/sky_star_soft.webp`;

export const PATH_EDGE_DISC_KEY = "path-edge-disc";
export const PATH_EDGE_DISC_PATH = `${ASSET_BASE}/placeholders/path_edge_disc_soft.webp`;
export const PATH_BED_DISC_KEY = "path-bed-disc";
export const PATH_BED_DISC_PATH = `${ASSET_BASE}/placeholders/path_bed_disc_soft.webp`;
export const PATH_COBBLE_COUNT = 4;
export function pathCobbleKey(index: number): string {
	return `path-cobble-${index}`;
}
export function pathCobblePath(index: number): string {
	return `${ASSET_BASE}/placeholders/path_cobble_${index}_soft.webp`;
}

/** Every key the atmosphere pass needs, as [key, path] pairs — PreloadScene loads these and derives `atmosphereArt` from them in one place. */
export function atmosphereAssetEntries(): [string, string][] {
	return [
		...SCENERY_NAMES.map((n): [string, string] => [
			sceneryKey(n),
			sceneryPath(n),
		]),
		...SKYLINE_PIECES.flatMap((p): [string, string][] => [
			[skylineKey(p, "day"), skylinePath(p, "day")],
			[skylineKey(p, "night"), skylinePath(p, "night")],
		]),
		[SKY_DAY_KEY, SKY_DAY_PATH],
		[SKY_NIGHT_KEY, SKY_NIGHT_PATH],
		[SKY_MOON_KEY, SKY_MOON_PATH],
		[SKY_STAR_KEY, SKY_STAR_PATH],
		[PATH_EDGE_DISC_KEY, PATH_EDGE_DISC_PATH],
		[PATH_BED_DISC_KEY, PATH_BED_DISC_PATH],
		...Array.from({ length: PATH_COBBLE_COUNT }, (_, i): [string, string] => [
			pathCobbleKey(i),
			pathCobblePath(i),
		]),
	];
}
