import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { runtimeDownscale } from "../src/artDownscale.js";
import {
	GUIDE_NPC_FRAME_COUNT,
	GUIDE_NPC_FRAME_HEIGHT,
	GUIDE_NPC_SCALE,
	PET_FRAME_COUNT,
	PET_FRAME_SIZE,
	PET_SCALE,
} from "../src/assetPaths.js";
import {
	GROUP_SIGN_H,
	GROUP_SIGN_SHEET_ROWS,
} from "../src/render/groupSigns.js";
import {
	BONFIRE_RAW_SIZE_PX,
	BONFIRE_SCALE,
	MONSTER_FILE_SIZE,
	MONSTER_HOVER_SIZE,
	SHELF_CABIN_RAW_HEIGHT_PX,
	SHELF_CABIN_SCALE,
	WIZARD_TOWER_RAW_HEIGHT_PX,
	WIZARD_TOWER_SCALE,
	worldMonsterPx,
} from "../src/render/scale.js";
import { scaleForSource } from "../src/render/sourceScale.js";

const placeholders = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../../../assets/generated/placeholders",
);

/** Width and height of a lossless (VP8L) WebP, which is all runtime-webp writes. */
function webpSize(file: string): { width: number; height: number } {
	const b = readFileSync(path.join(placeholders, file));
	if (b.toString("ascii", 12, 16) !== "VP8L")
		throw new Error(`${file}: not VP8L`);
	const bits = b.readUInt32LE(21);
	return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
}

const larger = (file: string) => {
	const { width, height } = webpSize(file);
	return Math.max(width, height);
};

/** monsterOrbit's perspective scale tops out at 1.08 (systems/monsterOrbit.ts). */
const MONSTER_MAX_PERSPECTIVE = 1.08;
/** FileScene's defeat burst grows a monster to 1.5x its file size. */
const FILE_DEFEAT_BURST = 1.5;

const MONSTER_SLUGS: Record<string, string> = {
	ghost: "ghost",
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

/** A sprite drawn at `sourceScale` of its source art: texels per CSS px, from the served texture's real height. */
const sourceScaled = (
	file: string,
	sourceHeight: number,
	sourceScale: number,
) => 1 / scaleForSource(webpSize(file).height, sourceHeight, sourceScale);

/** [file, texels per CSS px at the largest steady on-screen size, rendered by] */
function cases(): [string, number, "canvas" | "dom"][] {
	const out: [string, number, "canvas" | "dom"][] = [
		[
			"character_idle_soft.webp",
			sourceScaled("character_idle_soft.webp", 512, 0.125),
			"canvas",
		],
		[
			"npc_guide_strip_soft.webp",
			sourceScaled(
				"npc_guide_strip_soft.webp",
				GUIDE_NPC_FRAME_HEIGHT,
				GUIDE_NPC_SCALE,
			),
			"canvas",
		],
		[
			"pet_cat_strip_soft.webp",
			sourceScaled("pet_cat_strip_soft.webp", PET_FRAME_SIZE, PET_SCALE),
			"canvas",
		],
		[
			"wizard_tower_soft.webp",
			sourceScaled(
				"wizard_tower_soft.webp",
				WIZARD_TOWER_RAW_HEIGHT_PX,
				WIZARD_TOWER_SCALE,
			),
			"canvas",
		],
		[
			"prop_shelf_cabin_soft.webp",
			sourceScaled(
				"prop_shelf_cabin_soft.webp",
				SHELF_CABIN_RAW_HEIGHT_PX,
				SHELF_CABIN_SCALE,
			),
			"canvas",
		],
		[
			"bonfire_frame0_soft.webp",
			sourceScaled(
				"bonfire_frame0_soft.webp",
				BONFIRE_RAW_SIZE_PX,
				BONFIRE_SCALE,
			),
			"canvas",
		],
		// The signpost is drawn 48x64 by setDisplaySize.
		[
			"prop_seyn_sign_soft.webp",
			larger("prop_seyn_sign_soft.webp") / 64,
			"canvas",
		],
		// Arch-group waymarkers: 3 rows of frames, each drawn 56 px tall.
		[
			"prop_group_signs_soft.webp",
			webpSize("prop_group_signs_soft.webp").height /
				GROUP_SIGN_SHEET_ROWS /
				GROUP_SIGN_H,
			"canvas",
		],
		// Hotbar slot 40 px; the wand also fills the 96 px cast backdrop.
		...["spyglass", "orb", "bag", "quill", "key", "sign", "owner"].map(
			(n): [string, number, "dom"] => [
				`ui_icon_${n}_soft.webp`,
				larger(`ui_icon_${n}_soft.webp`) / 40,
				"dom",
			],
		),
		["ui_icon_wand_soft.webp", larger("ui_icon_wand_soft.webp") / 96, "dom"],
		["ui_tool_find_soft.webp", larger("ui_tool_find_soft.webp") / 24, "dom"],
		[
			"pet_cat_portrait_soft.webp",
			larger("pet_cat_portrait_soft.webp") / 40,
			"dom",
		],
	];
	for (const [species, slug] of Object.entries(MONSTER_SLUGS)) {
		const file =
			species === "ghost" ? "ghost_soft.webp" : `${slug}_idle0_soft.webp`;
		// Largest of: the world's boosted size with perspective, and the file
		// view's defeat burst.
		const px = Math.max(
			worldMonsterPx(species, 0) * MONSTER_MAX_PERSPECTIVE,
			(MONSTER_FILE_SIZE[species] ?? 0) * FILE_DEFEAT_BURST,
		);
		expect(px).toBeGreaterThan(MONSTER_HOVER_SIZE[species] ?? 0);
		out.push([file, larger(file) / px, "canvas"]);
	}
	return out;
}

describe("runtime art downscale policy", () => {
	test("strips divide into their frame counts", () => {
		const guide = webpSize("npc_guide_strip_soft.webp");
		expect(guide.width % GUIDE_NPC_FRAME_COUNT).toBe(0);
		expect(guide.width / GUIDE_NPC_FRAME_COUNT / guide.height).toBe(384 / 512);
		const pet = webpSize("pet_owl_strip_soft.webp");
		expect(pet.width / PET_FRAME_COUNT).toBe(pet.height);
	});

	// Canvas: at least 2 texels per CSS px (Phaser draws 1 px per CSS px at any
	// DPR). <img>: at least 3, so a DPR 3 phone never upscales. Each factor is
	// the largest power of two up to 4 that keeps to that.
	test.each(cases())(
		"%s keeps enough texels per px (%f, %s)",
		(file, texelsPerPx, by) => {
			const floor = by === "canvas" ? 2 : 3;
			const factor = runtimeDownscale(file);
			expect(texelsPerPx).toBeGreaterThanOrEqual(floor);
			if (factor < 4) expect(texelsPerPx / 2).toBeLessThan(floor);
		},
	);

	test("art shown near 1:1 ships at source size", () => {
		for (const file of [
			"portal_arch_strip_soft.webp",
			"portal_arch_variants_soft.webp",
			"npc_guide_portrait_soft.webp",
			"npc_guide_bubble_soft.webp",
			"ui_screen_orb_soft.webp",
			"prop_tree_large_soft.webp",
			"scenery_pond_soft.webp",
			"meadow_tiles_soft.webp",
			"ui_sparkle_gold@8x.webp",
		]) {
			expect(runtimeDownscale(file)).toBe(1);
		}
	});
});
