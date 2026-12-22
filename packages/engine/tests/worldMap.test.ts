import type { WorldManifest } from "@cabn/world-schema";
import { describe, expect, it } from "vitest";
import { createCabnStore } from "../src/bridge/store.js";
import {
	mapClearings,
	mapProjection,
	mapTowers,
	pixelDiscPoints,
	placeMapLabels,
	roadMonsters,
	summarizeWorldMap,
	type WorldMapSummary,
} from "../src/systems/worldMap.js";

const empty: WorldMapSummary = {
	name: "Empty",
	clusters: [],
	paths: [],
	portals: [],
	monsters: [],
};

describe("world map geometry", () => {
	it("projects an empty world without NaN and keeps remote players at the edge", () => {
		const point = mapProjection(empty, 200, 140)({ x: 0, y: 0 });
		expect(point).toEqual({ x: 100, y: 70 });
		const single = {
			...empty,
			clusters: [{ id: "one", label: "One", pos: { x: 0, y: 0 } }],
		};
		expect(mapProjection(single, 200, 140)({ x: 0, y: 0 })).toEqual(point);
		expect(mapProjection(empty, 200, 140)({ x: 10000, y: -10000 })).toEqual({
			x: 192,
			y: 8,
		});
	});
	it("preserves proportions with negative coordinates and fits all markers", () => {
		const map = {
			...empty,
			clusters: [
				{ id: "a", label: "a", pos: { x: -500, y: -50 } },
				{ id: "b", label: "b", pos: { x: 500, y: 50 } },
			],
		};
		const project = mapProjection(map, 720, 400);
		const a = project({ x: -500, y: -50 });
		const b = project({ x: 500, y: 50 });
		expect((b.x - a.x) / (b.y - a.y)).toBeCloseTo(10);
		for (const p of [a, b]) {
			expect(p.x).toBeGreaterThan(16);
			expect(p.x).toBeLessThan(704);
			expect(p.y).toBeGreaterThan(16);
			expect(p.y).toBeLessThan(384);
		}
	});
	it("copies portal anchors, resolves path monsters and skips absent references", () => {
		const manifest = {
			meta: { name: "Test" },
			clusters: [
				{ id: "a", label: "A", pos: { x: 0, y: 0 } },
				{ id: "b", label: "B", pos: { x: 100, y: 80 } },
			],
			paths: [
				{ from: "a", to: "b", kind: "directory" },
				{ from: "missing", to: "a", kind: "directory" },
			],
			portals: [
				{ id: "file", clusterId: "a", file: { path: "a.ts" } },
				{ id: "missing", file: { path: "missing.ts" } },
			],
			monsters: [
				{
					id: "portal",
					portalId: "file",
					species: "ghost",
					error: { message: "bug" },
				},
				{
					id: "path",
					pathId: "a::b",
					species: "ouroboros",
					error: { message: "cycle" },
				},
				{ id: "invalid", pathId: "a::missing", error: {} },
			],
		} as unknown as WorldManifest;
		const anchor = { x: 20, y: 30 };
		const map = summarizeWorldMap(manifest, new Map([["file", anchor]]));
		expect(map.paths).toHaveLength(1);
		expect(map.portals).toHaveLength(1);
		expect(map.portals[0]?.clusterId).toBe("a");
		expect(map.monsters.map((m) => m.clusterId)).toEqual(["a", undefined]);
		expect(map.monsters.map((m) => m.pos)).toEqual([
			{ x: 20, y: 30 },
			{ x: 50, y: 40 },
		]);
		anchor.x = 999;
		expect(map.portals[0]?.pos.x).toBe(20);
	});
});

describe("world map clearings", () => {
	const map: WorldMapSummary = {
		...empty,
		clusters: [
			{ id: "root", label: "root", pos: { x: 0, y: 0 } },
			{ id: "src", label: "src", pos: { x: 400, y: 0 } },
			{ id: "empty", label: "empty", pos: { x: -400, y: 0 } },
		],
		portals: [
			{
				id: "README.md",
				label: "README.md",
				pos: { x: 10, y: 0 },
				clusterId: "root",
			},
			{
				id: "src/a.ts",
				label: "src/a.ts",
				pos: { x: 410, y: 0 },
				clusterId: "src",
			},
			{
				id: "src/b.ts",
				label: "src/b.ts",
				pos: { x: 390, y: 0 },
				clusterId: "src",
			},
		],
		monsters: [
			{ id: "m1", label: "bug", pos: { x: 410, y: 0 }, clusterId: "src" },
			{ id: "m2", label: "bug", pos: { x: 390, y: 0 }, clusterId: "src" },
			{ id: "road", label: "cycle", pos: { x: 200, y: 0 } },
		],
	};
	it("gives each clearing one marker with its file and monster counts", () => {
		const out = mapClearings(map, ["m2"], new Set(["src/b.ts"]));
		expect(
			out.map((c) => [
				c.id,
				c.portalCount,
				c.firstPortalId,
				c.monsters,
				c.changed,
			]),
		).toEqual([
			["root", 1, "README.md", 0, []],
			["src", 2, "src/a.ts", 1, ["src/b.ts"]],
			["empty", 0, null, 0, []],
		]);
	});
	it("keeps road monsters as their own markers until defeated", () => {
		expect(roadMonsters(map).map((m) => m.id)).toEqual(["road"]);
		expect(roadMonsters(map, ["road"])).toEqual([]);
	});
	it("drops a name that would overlap a placed name or clearing, keeping the root's", () => {
		const labels = placeMapLabels([
			{
				id: "leaf",
				label: "a-long-leaf-name",
				center: { x: 120, y: 100 },
				r: 10,
				weight: 1,
			},
			{
				id: "root",
				label: "root",
				center: { x: 100, y: 100 },
				r: 10,
				weight: 0,
			},
			{ id: "far", label: "far", center: { x: 400, y: 100 }, r: 10, weight: 3 },
		]);
		expect(labels.map((l) => l.id).sort()).toEqual(["far", "root"]);
		expect(labels.find((l) => l.id === "root")?.y).toBeLessThan(100 - 10);
	});
	it("draws a pixel disc that is symmetric and stays inside its radius", () => {
		const points = pixelDiscPoints(50, 50, 8, 2)
			.split(" ")
			.map((p) => p.split(",").map(Number) as [number, number]);
		for (const [x, y] of points) {
			expect(x % 2).toBe(0);
			expect(y % 2).toBe(0);
			expect(Math.abs(x - 50)).toBeLessThanOrEqual(8);
			expect(Math.abs(y - 50)).toBeLessThanOrEqual(8);
		}
		const xs = points.map(([x]) => x);
		expect(Math.max(...xs) - 50).toBe(50 - Math.min(...xs));
	});
});

describe("world map lifecycle", () => {
	it("requires world geometry, closes on file entry, replaces geometry and clears visited history", () => {
		const store = createCabnStore();
		store.getState().setMapOpen(true);
		expect(store.getState().mapOpen).toBe(false);
		store.getState().setWorldMap(empty);
		store.getState().setGuideOpen(true);
		store.getState().setMapOpen(true);
		expect(store.getState().mapOpen).toBe(false);
		store.getState().setGuideOpen(false);
		store.getState().setVisitedClusterIds(["old"]);
		store.getState().setMapOpen(true);
		expect(store.getState().mapOpen).toBe(true);
		store.getState().enterPortal("file", "unsaved");
		expect(store.getState().mapOpen).toBe(false);
		store.getState().setMapOpen(true);
		expect(store.getState().mapOpen).toBe(false);
		store.getState().setWorldMap({ ...empty, name: "Next" });
		expect(store.getState().visitedClusterIds).toEqual([]);
		store.getState().setTimeOfDayOverride("night");
		const buffer = store.getState().activeFileState;
		store.getState().clearWorldContext();
		expect(store.getState().worldMap).toBeNull();
		expect(store.getState().activeFileState).toBe(buffer);
		expect(store.getState().timeOfDayOverride).toBe("night");
	});
});

describe("world map towers", () => {
	const manifest = {
		meta: { name: "Towered" },
		clusters: [
			{
				id: "root",
				label: "root",
				pos: { x: 0, y: 0 },
				chunk: "chunks/root.json",
			},
			{ id: "@tower/lib", label: "lib", pos: { x: 400, y: 0 }, chunk: "" },
			{ id: "@landing/@tower/x", label: "", pos: { x: 0, y: 900 }, chunk: "" },
		],
		paths: [{ from: "root", to: "@tower/lib", kind: "vine" }],
		portals: [],
		monsters: [],
	} as unknown as WorldManifest;
	const towers = [
		{
			id: "@tower/lib",
			label: "lib",
			pos: { x: 400, y: 0 },
			fileCount: 31,
			portalIds: ["lib/a.ts", "lib/x/b.ts"],
			monsterIds: ["m1", "m2"],
		},
	];

	it("draws plots as towers and the landing as stairs, never as clearings, and still draws their roads", () => {
		const map = summarizeWorldMap(manifest, new Map(), null, towers);
		expect(map.clusters.map((c) => c.id)).toEqual(["root"]);
		expect(map.towers?.map((t) => [t.id, t.fileCount])).toEqual([
			["@tower/lib", 31],
		]);
		expect(map.landing).toEqual({ x: 0, y: 900 });
		expect(map.paths).toHaveLength(1);
		// The projection keeps the tower on the map even though it's no clearing.
		const project = mapProjection(map, 720, 400);
		expect(project({ x: 400, y: 0 }).x).toBeLessThan(704);
	});

	it("a world without towers has no towers or landing in its summary", () => {
		const flat = summarizeWorldMap(
			{ ...manifest, clusters: manifest.clusters.slice(0, 1), paths: [] },
			new Map(),
		);
		expect(flat.towers).toBeUndefined();
		expect(flat.landing).toBeUndefined();
	});

	it("counts a tower's undefeated monsters and its files the selected commit changed", () => {
		const map = summarizeWorldMap(manifest, new Map(), null, towers);
		expect(
			mapTowers(map, ["m2"], new Set(["lib/x/b.ts", "elsewhere.ts"])),
		).toEqual([
			{
				id: "@tower/lib",
				label: "lib",
				pos: { x: 400, y: 0 },
				fileCount: 31,
				monsters: 1,
				changed: ["lib/x/b.ts"],
			},
		]);
	});
});
