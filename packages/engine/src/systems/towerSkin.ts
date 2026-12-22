import {
	CASTLE_FLOOR_SHEET_KEY,
	CASTLE_FLOOR_SHEET_PATH,
} from "../assetPaths.js";
import { DEFAULT_SKIN, type SkinSheet, type WorldSkin } from "./worldLayer.js";

export const CASTLE_FLOOR_SHEET: SkinSheet = {
	key: CASTLE_FLOOR_SHEET_KEY,
	path: CASTLE_FLOOR_SHEET_PATH,
	frameWidth: 32,
	frameHeight: 32,
	frames: 20,
};

/**
 * Inside a tower the world is a castle hall: the castle floor for both the
 * continuous field and every clearing (its kerbed edges give each clearing a
 * raised dais), no outdoor ground tint. Everything else is the default look.
 */
export const INTERIOR_SKIN: WorldSkin = {
	...DEFAULT_SKIN,
	id: "tower-interior",
	fieldTiles: CASTLE_FLOOR_SHEET,
	clearingTiles: CASTLE_FLOOR_SHEET,
};

/**
 * A tower's hall under a world layer (owner ruling 2026-12-22): the layer
 * recolours the floor and keeps its own look for everything it draws
 * (arches, paths, monsters, light), but the hall stays a hall: the castle
 * floor (or the layer's own tower floor, when it redraws one) rather than
 * its outdoor ground, no outdoor decals, and the castle walls, windows and
 * sky behind them (drawn by the tower seam, not the skin) untouched. The
 * floor takes the layer's ground tint, else its skyline tint, else its
 * transition colour: the colour the layer already gives the world.
 */
export function interiorSkin(layer: WorldSkin | null): WorldSkin {
	if (!layer) return INTERIOR_SKIN;
	const floor = layer.tower?.floorTiles ?? CASTLE_FLOOR_SHEET;
	return {
		...layer,
		fieldTiles: floor,
		clearingTiles: floor,
		decals: null,
		groundTint: layer.tower?.floorTiles
			? layer.groundTint
			: (layer.groundTint ?? layer.skylineTint ?? layer.transitionColor),
	};
}
