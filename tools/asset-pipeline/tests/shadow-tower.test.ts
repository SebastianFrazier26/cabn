import { describe, expect, test } from "vitest";
import { buildNetherPalette } from "../src/shadow/palette.js";
import { netherTowerPalette } from "../src/shadow/tower.js";
import { buildTower, TOWER_STOREY_COUNTS } from "../src/world-art/tower.js";

const base = Array.from({ length: 70 }, (_, i) => ({ r: i, g: i, b: i }));
const pal = buildNetherPalette(base);

describe("the upside-down tower", () => {
	test.each(TOWER_STOREY_COUNTS)(
		"%i storeys: the normal tower's grid, drawn only in nether tones and ink",
		(n) => {
			const evil = buildTower(netherTowerPalette(pal), n).body;
			const normal = buildTower(
				{
					...netherTowerPalette(pal),
					stoneLight: 1,
					stone: 2,
					stoneDark: 3,
					stoneDeep: 4,
				},
				n,
			).body;
			expect(evil.length).toBe(normal.length);
			expect(evil[0]?.length).toBe(normal[0]?.length);
			const nether = new Set(Object.values(pal.n));
			for (const row of evil)
				for (const v of row)
					if (v !== null) expect(v === pal.ink || nether.has(v)).toBe(true);
		},
	);
});
