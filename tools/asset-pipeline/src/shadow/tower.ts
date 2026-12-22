import type { TowerPalette } from "../world-art/tower.js";
import type { NetherPalette } from "./palette.js";

/**
 * The upside-down world's tower (owner ruling 2026-12-22: hidden folders
 * live in the red world, so a tower there is "evil": black and red with a
 * reddish glare). Same grid as the normal tower (world-art/tower.ts), so it
 * stands exactly where the normal one does: blackstone masonry like the
 * nether arches, ember-lit windows and door, a charred door leaf, nether
 * moss at the foot. The roof, banner and flag stay the normal tint layer;
 * the nether skin tints them a dark red.
 */
export function netherTowerPalette(pal: NetherPalette): TowerPalette {
	const n = pal.n;
	return {
		ink: pal.ink,
		stoneLight: n.blackstoneLight,
		stone: n.blackstone,
		stoneDark: n.blackstoneDark,
		stoneDeep: n.obsidianDeep,
		mossShadow: n.netherDeep,
		moss: n.netherBase,
		woodDark: n.char,
		wood: n.charLight,
		brass: n.iron,
		glow: n.emberOrange,
		glowWarm: n.emberRed,
		// Unused by the body; the tint layer is the normal tower's.
		tintLight: n.ashLight,
		tint: n.ashMid,
		tintShadow: n.blackstoneLight,
		tintDeep: n.blackstone,
	};
}
