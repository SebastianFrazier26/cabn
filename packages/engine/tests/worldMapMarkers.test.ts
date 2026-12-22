import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createCabnBus } from "../src/bridge/events.js";
import { createCabnStore } from "../src/bridge/store.js";
import { WorldMap } from "../src/react/WorldMap.js";
import {
	mapClearings,
	mapProjection,
	mergeOverlappingClearings,
	type WorldMapSummary,
} from "../src/systems/worldMap.js";

const portal = (id: string, clusterId: string, x: number) => ({
	id,
	label: id,
	pos: { x, y: 0 },
	clusterId,
});

// Three clearings in a row: a and b close, c further out, the root apart.
const map: WorldMapSummary = {
	name: "Row",
	clusters: [
		{ id: "root", label: "root", pos: { x: 0, y: 0 } },
		{ id: "a", label: "a", pos: { x: 2000, y: 0 } },
		{ id: "b", label: "b", pos: { x: 2300, y: 0 } },
		{ id: "c", label: "c", pos: { x: 2700, y: 0 } },
	],
	paths: [],
	portals: [
		portal("README.md", "root", 0),
		portal("a/1.ts", "a", 2000),
		portal("b/1.ts", "b", 2300),
		portal("b/2.ts", "b", 2300),
		portal("b/3.ts", "b", 2300),
		portal("c/1.ts", "c", 2700),
	],
	monsters: [
		{ id: "m1", label: "bug", pos: { x: 2000, y: 0 }, clusterId: "a" },
		{ id: "m2", label: "bug", pos: { x: 2300, y: 0 }, clusterId: "b" },
		{ id: "m3", label: "bug", pos: { x: 2700, y: 0 }, clusterId: "c" },
	],
};

const radius = (n: number) => (n > 0 ? 8 : 5);

function markersAt(width: number, visited: string[] = []) {
	const project = mapProjection(map, width, width / 2);
	return mergeOverlappingClearings(
		mapClearings(map, [], new Set(["b/2.ts", "c/1.ts"])).map((c) => ({
			...c,
			center: project(c.pos),
		})),
		radius,
		new Set(visited),
	);
}

describe("merging overlapping map markers", () => {
	it("keeps every clearing its own marker when the map is wide enough", () => {
		const out = markersAt(4000);
		expect(out.map((m) => m.clusterIds)).toEqual([
			["root"],
			["a"],
			["b"],
			["c"],
		]);
	});

	it("merges clearings that overlap at this zoom into one marker with the combined counts", () => {
		// 300 world px between a and b is ~11 map px here: their 8px discs overlap.
		const out = markersAt(120);
		const merged = out.find((m) => m.clusterIds.includes("a"));
		expect(merged?.clusterIds).toEqual(["b", "a", "c"]);
		expect(merged?.id).toBe("b");
		expect(merged?.label).toBe("b");
		expect(merged?.labels).toEqual(["b", "a", "c"]);
		expect(merged?.portalCount).toBe(5);
		expect(merged?.monsters).toBe(3);
		expect(merged?.changed).toEqual(["b/2.ts", "c/1.ts"]);
		expect(merged?.firstPortalId).toBe("b/1.ts");
		expect(out.find((m) => m.id === "root")?.clusterIds).toEqual(["root"]);
	});

	it("re-checks after a merge: the larger merged disc can swallow a neighbour", () => {
		const at = (id: string, x: number) => ({
			id,
			label: id,
			pos: { x, y: 0 },
			portalCount: 1,
			firstPortalId: `${id}/1`,
			monsters: 0,
			changed: [],
			center: { x, y: 0 },
		});
		const grows = (n: number) => 8 + 6 * (n - 1);
		// c is exactly clear of b (8 + 8 + 1 = 17 apart) but not of a+b's
		// 14px disc centred between them.
		const out = mergeOverlappingClearings(
			[at("a", 0), at("b", 10), at("c", 27)],
			grows,
		);
		expect(out).toHaveLength(1);
		expect(out[0]?.portalCount).toBe(3);
		expect(out[0]?.r).toBe(grows(3));
		// Without the a+b merge, c stays apart.
		expect(
			mergeOverlappingClearings([at("b", 10), at("c", 27)], grows),
		).toHaveLength(2);
	});

	it("merges more the further out the map is zoomed, never less", () => {
		const counts = [100, 120, 140, 160, 200, 260, 400, 800, 4000].map(
			(w) => markersAt(w).length,
		);
		expect(counts).toEqual([...counts].sort((x, y) => x - y));
		expect(counts[0]).toBeLessThan(counts[counts.length - 1] ?? 0);
	});

	it("leaves no two markers overlapping, and is deterministic", () => {
		for (const width of [100, 160, 400, 4000]) {
			const out = markersAt(width);
			for (let i = 0; i < out.length; i++)
				for (let j = i + 1; j < out.length; j++) {
					const p = out[i];
					const q = out[j];
					if (!p || !q) continue;
					expect(
						Math.hypot(p.center.x - q.center.x, p.center.y - q.center.y),
					).toBeGreaterThanOrEqual(p.r + q.r + 1);
				}
			expect(markersAt(width)).toEqual(out);
		}
	});

	it("keeps the root the representative, and counts a merged marker visited only when all of it is", () => {
		const near: WorldMapSummary = {
			...map,
			clusters: [
				{ id: "root", label: "root", pos: { x: 0, y: 0 } },
				{ id: "big", label: "big", pos: { x: 10, y: 0 } },
			],
			portals: [
				portal("README.md", "root", 0),
				portal("big/1.ts", "big", 10),
				portal("big/2.ts", "big", 10),
			],
			monsters: [],
		};
		const project = mapProjection(near, 200, 100);
		const clearings = mapClearings(near).map((c) => ({
			...c,
			center: project(c.pos),
		}));
		const [one] = mergeOverlappingClearings(
			clearings,
			radius,
			new Set(["root"]),
		);
		expect(one?.id).toBe("root");
		expect(one?.firstPortalId).toBe("README.md");
		expect(one?.visited).toBe(false);
		expect(
			mergeOverlappingClearings(clearings, radius, new Set(["root", "big"]))[0]
				?.visited,
		).toBe(true);
	});
});

describe("map monster markers", () => {
	function renderMap(defeated: string[] = []): string {
		const store = createCabnStore();
		store.getState().setWorldMap(map);
		store.setState({
			mode: "world",
			mapOpen: true,
			defeatedMonsterIds: defeated,
		});
		return renderToStaticMarkup(
			createElement(WorldMap, { store, bus: createCabnBus() }),
		);
	}

	it("shows the undefeated monster count as a number inside the red marker", () => {
		const html = renderMap(["m1"]);
		const pips = [
			...html.matchAll(
				/data-testid="map-monster" data-monsters="(\d+)"[^>]*>(?:(?!<\/g>).)*?<text[^>]*>([^<]+)<\/text>/g,
			),
		].map((m) => [m[1], m[2]]);
		expect(pips.length).toBeGreaterThan(0);
		for (const [count, text] of pips) expect(text).toBe(count);
		expect(pips.map(([count]) => Number(count))).toContain(1);
	});

	it("caps the number at 99+", () => {
		const many: WorldMapSummary = {
			...map,
			monsters: Array.from({ length: 120 }, (_, i) => ({
				id: `m${i}`,
				label: "bug",
				pos: { x: 0, y: 0 },
				clusterId: "root",
			})),
		};
		const store = createCabnStore();
		store.getState().setWorldMap(many);
		store.setState({ mode: "world", mapOpen: true });
		const html = renderToStaticMarkup(
			createElement(WorldMap, { store, bus: createCabnBus() }),
		);
		expect(html).toContain('data-monsters="120"');
		expect(html).toMatch(/>99\+<\/text>/);
	});
});
