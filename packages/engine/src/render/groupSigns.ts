import type Phaser from "phaser";
import {
	assetUrl,
	GROUP_SIGN_SHEET_KEY,
	GROUP_SIGN_SHEET_PATH,
} from "../assetPaths.js";
import {
	ARCH_VARIANTS,
	type ArchVariant,
	archVariantFrame,
} from "../systems/archVariant.js";
import type { GroupSign } from "../systems/worldArches.js";

/** The sheet's grid (tools/asset-pipeline group-signs.ts GROUP_SIGN_SHEET_COLS); frames are cut from the served texture's real size. */
export const GROUP_SIGN_SHEET_COLS = 7;
export const GROUP_SIGN_SHEET_ROWS = 3;
/** A shade smaller than a .seyn signpost (48x64), so the two never read as the same thing. */
export const GROUP_SIGN_W = 42;
export const GROUP_SIGN_H = 56;
/** With the .seyn signposts, just under the guide. */
const GROUP_SIGN_DEPTH = 2.4;
// Feet below the gap's ring point: level with the arches' feet where they
// stand side by side (top and bottom of a ring), and only half the sign's
// height where they stand one above the other (its sides), where the full
// drop would push the sign into the lower arch.
const FEET_DROP_SIDE_BY_SIDE_PX = 88;
const FEET_DROP_STACKED_PX = 28;

/** Where a waymarker's feet stand. */
export function groupSignFeet(sign: Pick<GroupSign, "pos" | "angle">): {
	x: number;
	y: number;
} {
	const across = Math.sin(sign.angle) ** 2;
	return {
		x: sign.pos.x,
		y:
			sign.pos.y +
			FEET_DROP_STACKED_PX +
			(FEET_DROP_SIDE_BY_SIDE_PX - FEET_DROP_STACKED_PX) * across,
	};
}

export function preloadGroupSigns(load: Phaser.Loader.LoaderPlugin): void {
	load.image(GROUP_SIGN_SHEET_KEY, assetUrl(GROUP_SIGN_SHEET_PATH));
}

/** Sheet frame for the group a sign opens: the variant's own, the plain arch's last. */
export function groupSignFrame(variant: ArchVariant): number {
	return archVariantFrame(variant) ?? ARCH_VARIANTS.length;
}

function sliceGrid(texture: Phaser.Textures.Texture): void {
	if (texture.has(String(GROUP_SIGN_SHEET_COLS * GROUP_SIGN_SHEET_ROWS - 1)))
		return;
	const source = texture.source[0];
	if (!source) return;
	const w = Math.floor(source.width / GROUP_SIGN_SHEET_COLS);
	const h = Math.floor(source.height / GROUP_SIGN_SHEET_ROWS);
	for (let i = 0; i < GROUP_SIGN_SHEET_COLS * GROUP_SIGN_SHEET_ROWS; i++)
		texture.add(
			i,
			0,
			(i % GROUP_SIGN_SHEET_COLS) * w,
			Math.floor(i / GROUP_SIGN_SHEET_COLS) * h,
			w,
			h,
		);
}

/** Draws the waymarkers; none when the sheet didn't load. Decoration only: no collision, nothing to read. */
export function drawGroupSigns(
	scene: Phaser.Scene,
	signs: readonly GroupSign[],
): Phaser.GameObjects.Image[] {
	if (!scene.textures.exists(GROUP_SIGN_SHEET_KEY)) return [];
	sliceGrid(scene.textures.get(GROUP_SIGN_SHEET_KEY));
	return signs.map((sign) => {
		const feet = groupSignFeet(sign);
		return scene.add
			.image(feet.x, feet.y, GROUP_SIGN_SHEET_KEY, groupSignFrame(sign.variant))
			.setOrigin(0.5, 1)
			.setDisplaySize(GROUP_SIGN_W, GROUP_SIGN_H)
			.setDepth(GROUP_SIGN_DEPTH);
	});
}
