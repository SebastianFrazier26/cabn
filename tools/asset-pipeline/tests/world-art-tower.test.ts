import { describe, expect, test } from "vitest";
import * as engine from "../../../packages/engine/src/assetPaths.js";
import { type Grid, gridHeight, gridWidth } from "../src/pixel-shapes.js";
import { TILE_GRID, VARIANT_COUNT } from "../src/world-art/biome-tiles.js";
import {
	BANNER_HEIGHT,
	BANNER_WIDTH,
	buildBanner,
	buildCastleFloorFrames,
	buildClouds,
	buildDragonFrame,
	buildSky,
	buildTorchFrame,
	buildWindowWall,
	type CastlePalette,
	DRAGON_FRAME_COUNT,
	DRAGON_HEIGHT,
	DRAGON_WIDTH,
	inWindow,
	SKY_HEIGHT,
	SKY_WIDTH,
	TORCH_FRAME_COUNT,
	TORCH_HEIGHT,
	TORCH_WIDTH,
	WALL_HEIGHT,
	WALL_WIDTH,
} from "../src/world-art/castle-interior.js";
import {
	buildLanding,
	buildMapTowerIcon,
	buildTower,
	LANDING_HEIGHT,
	LANDING_WIDTH,
	TOWER_FLAG_FRAME_COUNT,
	TOWER_STOREY_COUNTS,
	TOWER_WIDTH,
	type TowerPalette,
	towerHeight,
} from "../src/world-art/tower.js";

const INK = 0;
const TOWER: TowerPalette = {
	ink: INK,
	stoneLight: 1,
	stone: 2,
	stoneDark: 3,
	stoneDeep: 4,
	mossShadow: 5,
	moss: 6,
	woodDark: 7,
	wood: 8,
	brass: 9,
	glow: 10,
	glowWarm: 11,
	tintLight: 20,
	tint: 21,
	tintShadow: 22,
	tintDeep: 23,
};
const TINT_TONES = new Set([20, 21, 22, 23, INK]);
const CASTLE: CastlePalette = {
	ink: INK,
	stoneLight: 1,
	stone: 2,
	stoneDark: 3,
	stoneDeep: 4,
	sand: 12,
	sandLight: 13,
	mossShadow: 5,
	moss: 6,
	woodDark: 7,
	wood: 8,
	brass: 9,
	glow: 10,
	glowWarm: 11,
	flame: 14,
	flameDeep: 15,
	tintLight: 20,
	tint: 21,
	tintShadow: 22,
	tintDeep: 23,
	skyHigh: 30,
	sky: 31,
	skyLow: 32,
	horizon: 33,
	cloud: 34,
	cloudShade: 35,
};
const DRAGON = {
	body: 40,
	bodyShadow: 41,
	belly: 42,
	wing: 43,
	wingShadow: 44,
	horn: 45,
	eye: 46,
};

const filled = (g: Grid, x: number, y: number) => g[y]?.[x] != null;
function cells(g: Grid): [number, number, number][] {
	const out: [number, number, number][] = [];
	g.forEach((row, y) => {
		row.forEach((v, x) => {
			if (v != null) out.push([x, y, v]);
		});
	});
	return out;
}

describe("tower exterior", () => {
	test.each(TOWER_STOREY_COUNTS)(
		"%i storeys: sizes match the engine's frame constants",
		(n) => {
			const art = buildTower(TOWER, n);
			expect(gridWidth(art.body)).toBe(TOWER_WIDTH);
			expect(gridHeight(art.body)).toBe(towerHeight(n));
			// Props density: 2 source px a cell.
			expect(TOWER_WIDTH * 2).toBe(engine.TOWER_FRAME_WIDTH);
			expect(towerHeight(n) * 2).toBe(engine.towerFrameHeight(n));
			expect(art.tintFrames).toHaveLength(TOWER_FLAG_FRAME_COUNT);
			expect(TOWER_FLAG_FRAME_COUNT).toBe(engine.TOWER_FLAG_FRAME_COUNT);
			expect([...TOWER_STOREY_COUNTS]).toEqual([...engine.TOWER_STOREY_COUNTS]);
		},
	);

	test.each(TOWER_STOREY_COUNTS)(
		"%i storeys: body and tint never share a cell, and the tint is only tint tones and ink",
		(n) => {
			const art = buildTower(TOWER, n);
			for (const frame of art.tintFrames) {
				for (const [x, y, v] of cells(frame)) {
					expect(filled(art.body, x, y)).toBe(false);
					expect(TINT_TONES.has(v)).toBe(true);
				}
			}
		},
	);

	test("the flag moves between frames; nothing else does", () => {
		const art = buildTower(TOWER, 3);
		const [a, b] = art.tintFrames;
		if (!a || !b) throw new Error("frames");
		const changed = cells(a)
			.concat(cells(b))
			.filter(([x, y]) => a[y]?.[x] !== b[y]?.[x]);
		expect(changed.length).toBeGreaterThan(0);
		// The flag flies above the roof's apex: the top 14 rows.
		expect(changed.every(([, y]) => y < 14)).toBe(true);
	});

	test("taller towers are taller; the build is deterministic", () => {
		const heights = TOWER_STOREY_COUNTS.map((n) => towerHeight(n));
		expect(heights).toEqual([...heights].sort((x, y) => x - y));
		expect(buildTower(TOWER, 4)).toEqual(buildTower(TOWER, 4));
	});

	test("landing and map icon", () => {
		const landing = buildLanding({
			ink: INK,
			stoneLight: 1,
			stone: 2,
			stoneDark: 3,
			stoneDeep: 4,
			well: 30,
			wellDeep: 31,
			brass: 9,
			glow: 10,
		});
		expect([gridWidth(landing), gridHeight(landing)]).toEqual([
			LANDING_WIDTH,
			LANDING_HEIGHT,
		]);
		// Under the 180px default ring minimum (converter layout), so plots and
		// landings need no minimum radius of their own.
		expect(Math.max(LANDING_WIDTH, TOWER_WIDTH)).toBeLessThan(180 / 2);
		const icon = buildMapTowerIcon({ ...TOWER, roof: 50, roofShadow: 51 });
		expect(cells(icon).some(([, , v]) => v === 50)).toBe(true);
	});
});

describe("castle interior", () => {
	const frames = buildCastleFloorFrames(CASTLE);

	test("floor uses the biome sheet layout: variants, then 16 edge masks", () => {
		expect(frames).toHaveLength(VARIANT_COUNT + 16);
		for (const f of frames)
			expect([gridWidth(f), gridHeight(f)]).toEqual([TILE_GRID, TILE_GRID]);
		for (const f of frames.slice(0, VARIANT_COUNT))
			expect(cells(f)).toHaveLength(TILE_GRID * TILE_GRID);
	});

	test("an edge frame is open exactly on the sides its mask says have no floor", () => {
		const last = TILE_GRID - 1;
		for (let mask = 0; mask < 16; mask++) {
			const f = frames[VARIANT_COUNT + mask] as Grid;
			const mid = TILE_GRID / 2;
			expect(filled(f, mid, 0)).toBe((mask & 1) !== 0);
			expect(filled(f, last, mid)).toBe((mask & 2) !== 0);
			expect(filled(f, mid, last)).toBe((mask & 4) !== 0);
			expect(filled(f, 0, mid)).toBe((mask & 8) !== 0);
			expect(filled(f, mid, mid)).toBe(true);
		}
		expect(cells(frames[VARIANT_COUNT + 15] as Grid)).toHaveLength(
			TILE_GRID * TILE_GRID,
		);
	});

	test("the wall tiles sideways and its window is open", () => {
		const wall = buildWindowWall(CASTLE);
		expect([gridWidth(wall), gridHeight(wall)]).toEqual([
			WALL_WIDTH,
			WALL_HEIGHT,
		]);
		for (let y = 0; y < WALL_HEIGHT; y++) {
			expect(filled(wall, 0, y)).toBe(true);
			expect(filled(wall, WALL_WIDTH - 1, y)).toBe(true);
		}
		let open = 0;
		for (let y = 0; y < WALL_HEIGHT; y++)
			for (let x = 0; x < WALL_WIDTH; x++)
				if (inWindow(x, y) && !filled(wall, x, y)) open++;
		expect(open).toBeGreaterThan(500);
	});

	test("the sky is opaque and its dither repeats across the wrap", () => {
		const sky = buildSky(CASTLE);
		expect(cells(sky)).toHaveLength(SKY_WIDTH * SKY_HEIGHT);
		expect(SKY_WIDTH % 4).toBe(0);
	});

	test("clouds have no holes (a hole softens into a dark speck)", () => {
		for (const { grid } of buildClouds(CASTLE)) {
			for (
				let y = Math.floor(gridHeight(grid) / 3);
				y < gridHeight(grid);
				y++
			) {
				const xs = (grid[y] ?? []).flatMap((v, x) => (v == null ? [] : [x]));
				if (xs.length === 0) continue;
				expect(xs.length).toBe((xs.at(-1) ?? 0) - (xs[0] ?? 0) + 1);
			}
		}
	});

	test("dragon, torch and banner sizes match the engine; frames animate", () => {
		const dragon = Array.from({ length: DRAGON_FRAME_COUNT }, (_, f) =>
			buildDragonFrame(CASTLE, DRAGON, f),
		);
		expect(DRAGON_WIDTH * 2).toBe(engine.CASTLE_DRAGON_FRAME_WIDTH);
		expect(DRAGON_HEIGHT * 2).toBe(engine.CASTLE_DRAGON_FRAME_HEIGHT);
		expect(DRAGON_FRAME_COUNT).toBe(engine.CASTLE_DRAGON_FRAME_COUNT);
		expect(new Set(dragon.map((d) => JSON.stringify(d))).size).toBe(
			DRAGON_FRAME_COUNT,
		);
		const torch = Array.from({ length: TORCH_FRAME_COUNT }, (_, f) =>
			buildTorchFrame(CASTLE, f),
		);
		expect(TORCH_WIDTH * 2).toBe(engine.CASTLE_TORCH_FRAME_WIDTH);
		expect(TORCH_HEIGHT * 2).toBe(engine.CASTLE_TORCH_FRAME_HEIGHT);
		expect(TORCH_FRAME_COUNT).toBe(engine.CASTLE_TORCH_FRAME_COUNT);
		expect(new Set(torch.map((t) => JSON.stringify(t))).size).toBe(
			TORCH_FRAME_COUNT,
		);
		const banner = buildBanner(CASTLE);
		expect([gridWidth(banner.body), gridHeight(banner.body)]).toEqual([
			BANNER_WIDTH,
			BANNER_HEIGHT,
		]);
		for (const [x, y, v] of cells(banner.cloth)) {
			expect(filled(banner.body, x, y)).toBe(false);
			expect(TINT_TONES.has(v)).toBe(true);
		}
	});
});
