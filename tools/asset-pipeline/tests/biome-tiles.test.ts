import { describe, expect, test } from "vitest";
import {
	buildBiomeTileFrames,
	TILE_GRID,
	VARIANT_COUNT,
} from "../src/world-art/biome-tiles.js";

const TONES = { shadow: 1, base: 2, highlight: 3 };
const N = 1;
const E = 2;
const S = 4;
const W = 8;
const frames = buildBiomeTileFrames(TONES);
const edgeFrame = (mask: number) => frames[VARIANT_COUNT + mask] ?? [];
const last = TILE_GRID - 1;

describe("blob-lite edge tiles", () => {
	test("a side shared with another ground tile carries no shadow line", () => {
		for (let mask = 0; mask < 16; mask++) {
			const grid = edgeFrame(mask);
			const mid = TILE_GRID / 2;
			if (mask & N) expect(grid[0]?.[mid]).toBe(TONES.base);
			if (mask & S) expect(grid[last]?.[mid]).toBe(TONES.base);
			if (mask & W) expect(grid[mid]?.[0]).toBe(TONES.base);
			if (mask & E) expect(grid[mid]?.[last]).toBe(TONES.base);
		}
	});

	test("a vertical run of tiles joins without a seam", () => {
		const middle = edgeFrame(N | S);
		for (const y of [0, last]) {
			const row = middle[y] ?? [];
			expect(row.filter((c) => c === TONES.shadow)).toHaveLength(2);
		}
	});

	test("an exposed side still gets its shadow line", () => {
		const grid = edgeFrame(N | S);
		const mid = TILE_GRID / 2;
		const row = grid[mid] ?? [];
		const firstGrass = row.findIndex((c) => c !== null);
		expect(row[firstGrass]).toBe(TONES.shadow);
		expect(row[row.length - 1]).toBeNull();
	});
});
