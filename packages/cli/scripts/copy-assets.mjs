#!/usr/bin/env node
// Runs after `tsc` as part of `pnpm -F @cabn/cli build` (see package.json).
// A published `@cabn/cli` has no monorepo `assets/generated/` beside it
// (see src/serve/server.ts's REPO_ASSETS_DIR doc) — this bundles the exact,
// fixed set of sprites `cabn serve` actually references into dist/assets so
// `npx @cabn/cli serve` renders real art instead of PreloadScene's tinted
// fallbacks outside this checkout. Listed explicitly, not the whole 20MB
// assets/generated/ tree, since most of it (recovered/, soften-calibration/,
// the crisp non-"_soft" and "@8x" originals) is never fetched at runtime —
// packages/engine/src/assetPaths.ts is the definitive list of paths a running
// game ever requests, and tests/serve/bundled-assets.test.ts walks its
// exports to fail the build if this list falls behind. The shadow realm's art
// is not here: it ships separately as @cabn/shadow-art (owner-only, ~14MB).
import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoAssetsDir = join(here, "..", "..", "..", "assets", "generated");
const outDir = join(here, "..", "dist", "assets");

export const ORIGINALS = [
	"cabin_256.webp",
	"cabinet_256.webp",
	"key_256.webp",
	"letter_opener_256.webp",
	"file_256.webp",
];

export const PLACEHOLDERS = [
	"character_idle_soft.webp",
	"character_idle_back_soft.webp",
	"portal_arch_soft.webp",
	"portal_arch_strip_soft.webp",
	"ghost_soft.webp",
	"wizard_tower_soft.webp",
	"bonfire_frame0_soft.webp",
	"bonfire_frame1_soft.webp",
	"bonfire_frame2_soft.webp",
	"bonfire_frame3_soft.webp",
	"rot_sprite_idle0_soft.webp",
	"rot_sprite_idle1_soft.webp",
	"warded_mimic_idle0_soft.webp",
	"warded_mimic_idle1_soft.webp",
	"gremlin_idle0_soft.webp",
	"gremlin_idle1_soft.webp",
	"ouroboros_idle0_soft.webp",
	"ouroboros_idle1_soft.webp",
	"will_o_wisp_idle0_soft.webp",
	"will_o_wisp_idle1_soft.webp",
	"npc_guide_strip_soft.webp",
	"npc_guide_bubble_soft.webp",
	"npc_guide_portrait_soft.webp",
	"prop_seyn_sign_soft.webp",
	"prop_group_signs_soft.webp",
	"ui_icon_sign_soft.webp",
	"ui_icon_owner_soft.webp",
	"imp_idle0_soft.webp",
	"imp_idle1_soft.webp",
	"magpie_idle0_soft.webp",
	"magpie_idle1_soft.webp",
	"skeleton_idle0_soft.webp",
	"skeleton_idle1_soft.webp",
	"bramble_idle0_soft.webp",
	"bramble_idle1_soft.webp",
	"shade_idle0_soft.webp",
	"shade_idle1_soft.webp",
	// AI pets (assetPaths.ts petStripPath/petPortraitPath, pets/providers.ts species).
	...["cat", "ferret", "bird", "llama", "owl", "whale"].flatMap((species) => [
		`pet_${species}_strip_soft.webp`,
		`pet_${species}_portrait_soft.webp`,
	]),
	// Battle frames (assetPaths.ts BATTLE_FX_MONSTER_SPECIES): hit + 3 defeat.
	...[
		"ghost",
		"rot_sprite",
		"warded_mimic",
		"gremlin",
		"ouroboros",
		"will_o_wisp",
		"imp",
		"magpie",
		"skeleton",
		"bramble",
		"shade",
	].flatMap((slug) => [
		`${slug}_hit_soft.webp`,
		`${slug}_defeat0_soft.webp`,
		`${slug}_defeat1_soft.webp`,
		`${slug}_defeat2_soft.webp`,
	]),
	"portal_arch_variants_soft.webp",
	// World art (assetPaths.ts WORLD_ART_BIOMES, DECAL_SHEET_PATH,
	// PATH_STAMP_COUNT, PROP_NAMES, CASTLE_KEEP/WORLD_FOUNTAIN/SHELF_CABIN).
	...["meadow", "grove", "glade"].map((biome) => `${biome}_tiles_soft.webp`),
	"decals_soft.webp",
	...[0, 1, 2].map((i) => `path_stamp_${i}_soft.webp`),
	...[
		"fence",
		"hedge",
		"lamp_post",
		"tree_small",
		"tree_large",
		"bush",
		"well",
		"signpost",
		"flower_pot",
		"stone_wall",
		"cottage",
		"flower_bed",
		"bench",
		"castle_keep",
		"world_fountain_strip",
		"world_fountain_gem",
		"shelf_cabin",
	].map((name) => `prop_${name}_soft.webp`),
	"fx_spark.webp",
	// Towers (assetPaths.ts TOWER_STOREY_COUNTS, TOWER_LANDING, MAP_TOWER_ICON,
	// CASTLE_*): tools/asset-pipeline's gen-tower-art.ts.
	...[2, 3, 4].flatMap((n) => [
		`tower_${n}_body_soft.webp`,
		`tower_${n}_tint_strip_soft.webp`,
	]),
	"tower_landing_soft.webp",
	"ui_map_tower_soft.webp",
	"castle_floor_tiles_soft.webp",
	"castle_wall_soft.webp",
	"castle_sky_soft.webp",
	...["large", "small"].map((name) => `castle_cloud_${name}_soft.webp`),
	...["red", "teal"].map((name) => `castle_dragon_${name}_strip_soft.webp`),
	"castle_torch_strip_soft.webp",
	"castle_banner_soft.webp",
	"castle_banner_cloth_soft.webp",
	// React UI art (assetPaths.ts UI_ICON_NAMES, UI_TOOL_ICON_NAMES,
	// UI_SCREEN_NAMES, UI_SPARKLE_COLORS) — ToolHotbar, SpellbookToolbar, the
	// tool screens; ui_icon_sign is listed above with the signpost.
	...["spyglass", "orb", "bag", "quill", "wand", "key"].map(
		(name) => `ui_icon_${name}_soft.webp`,
	),
	...[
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
	].map((name) => `ui_tool_${name}_soft.webp`),
	...["orb", "spyglass", "satchel", "satchel_flap"].map(
		(name) => `ui_screen_${name}_soft.webp`,
	),
	...["cyan", "gold", "violet"].map((color) => `ui_sparkle_${color}@8x.webp`),
	// Atmosphere (assetPaths.ts atmosphereAssetEntries).
	...[
		"pine",
		"oak",
		"blossom_oak",
		"shrub",
		"rock_small",
		"boulder",
		"berry_shrub",
		"flower_patch",
		"reeds",
		"mushroom",
		"fallen_log",
		"stump",
		"ruin",
		"windmill",
		"windmill_sails",
		"pond",
		"waymarker",
	].map((name) => `scenery_${name}_soft.webp`),
	...["castle", "watchtower", "village", "hill", "treeline"].flatMap(
		(piece) => [
			`skyline_${piece}_day_soft.webp`,
			`skyline_${piece}_night_soft.webp`,
		],
	),
	"sky_day.webp",
	"sky_night.webp",
	"sky_moon_soft.webp",
	"sky_star_soft.webp",
	"path_edge_disc_soft.webp",
	"path_bed_disc_soft.webp",
	...[0, 1, 2, 3].map((i) => `path_cobble_${i}_soft.webp`),
];

async function copyInto(subdir, files) {
	const srcDir = join(repoAssetsDir, subdir);
	const destDir = join(outDir, subdir);
	await mkdir(destDir, { recursive: true });
	for (const file of files) {
		try {
			await cp(join(srcDir, file), join(destDir, file));
		} catch (err) {
			// wizard_tower/bonfire/character_idle_back are on a parallel art
			// branch per assetPaths.ts's OPTIONAL_ASSET_KEYS doc — if this build
			// runs before that art has merged, skip rather than fail the build;
			// PreloadScene already has a tinted-fallback path for exactly this.
			console.warn(`cabn cli: skipping missing sprite ${file} (${err.code})`);
		}
	}
}

async function main() {
	// Cleared first so a rename (the 2026-12-21 PNG -> WebP switch) can't leave
	// the old files in dist/ for a host to copy along.
	await rm(outDir, { recursive: true, force: true });
	await copyInto("originals", ORIGINALS);
	await copyInto("placeholders", PLACEHOLDERS);
	console.log(
		`cabn cli: bundled ${ORIGINALS.length + PLACEHOLDERS.length} sprites -> ${outDir}`,
	);
}

// Guarded so a test can import ORIGINALS/PLACEHOLDERS without copying files
// as a side effect (same pattern as apps/demo/scripts/build-world.mjs).
if (import.meta.url === `file://${process.argv[1]}`) {
	await main();
}
