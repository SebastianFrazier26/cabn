import { describe, expect, it } from "vitest";
import { NETHER_SKIN } from "../src/shadow/skin.js";
import {
	CASTLE_FLOOR_SHEET,
	INTERIOR_SKIN,
	interiorSkin,
} from "../src/systems/towerSkin.js";
import { DEFAULT_SKIN, type WorldSkin } from "../src/systems/worldLayer.js";

describe("a tower's hall under a world layer", () => {
	it("is the plain castle hall without a layer", () => {
		expect(interiorSkin(null)).toBe(INTERIOR_SKIN);
		expect(INTERIOR_SKIN.fieldTiles).toBe(CASTLE_FLOOR_SHEET);
		expect(INTERIOR_SKIN.clearingTiles).toBe(CASTLE_FLOOR_SHEET);
		expect(INTERIOR_SKIN.groundTint).toBeNull();
	});

	it("recolours the castle floor with the layer's colour and keeps the layer's own look for the rest", () => {
		const hall = interiorSkin(NETHER_SKIN);
		// The floor stays the castle's, not the nether's ground.
		expect(hall.fieldTiles).toBe(CASTLE_FLOOR_SHEET);
		expect(hall.clearingTiles).toBe(CASTLE_FLOOR_SHEET);
		expect(hall.decals).toBeNull();
		// Recoloured: the nether names no ground tint, so its skyline tint.
		expect(hall.groundTint).toBe(NETHER_SKIN.skylineTint);
		// Everything the layer draws itself is still the layer's.
		expect(hall.arch).toBe(NETHER_SKIN.arch);
		expect(hall.pathTextures).toBe(NETHER_SKIN.pathTextures);
		expect(hall.grade).toBe(NETHER_SKIN.grade);
		expect(hall.tower).toBe(NETHER_SKIN.tower);
	});

	it("prefers the layer's ground tint, and a layer's own tower floor over the castle's", () => {
		const tinted: WorldSkin = {
			...DEFAULT_SKIN,
			id: "t",
			groundTint: 0x123456,
			skylineTint: 0x654321,
		};
		expect(interiorSkin(tinted).groundTint).toBe(0x123456);
		const floor = {
			key: "f",
			path: "/f.png",
			frameWidth: 32,
			frameHeight: 32,
			frames: 20,
		};
		const redrawn: WorldSkin = {
			...tinted,
			tower: { exterior: {}, floorTiles: floor, roofTint: null, glow: null },
		};
		expect(interiorSkin(redrawn).fieldTiles).toBe(floor);
		expect(interiorSkin(redrawn).clearingTiles).toBe(floor);
	});

	it("the upside-down world draws every tower as its evil self, with a red roof and glare", () => {
		expect(Object.keys(NETHER_SKIN.tower?.exterior ?? {})).toEqual([
			"2",
			"3",
			"4",
		]);
		expect(NETHER_SKIN.tower?.roofTint).not.toBeNull();
		expect(NETHER_SKIN.tower?.glow?.color).toBeGreaterThan(0);
	});
});
