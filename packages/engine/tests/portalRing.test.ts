import * as converter from "@cabn/converter/browser";
import { describe, expect, it } from "vitest";
import {
	clusterBudgetRadius,
	GROUP_GAP_SLOTS,
	GROUP_SIGN_MIN_SLOTS,
	layoutPortalRing,
	layoutPortalWeb,
	type PortalRing,
	type PortalWeb,
	portalRingBaseRadius,
	portalRingBudgetRadius,
	type ThroughRoad,
	WEB_INNER_MIN_RADIUS_PX,
	webRingRadii,
} from "../src/systems/portalRing.js";

const SIZES = { archSlotPx: 192, pathGatePx: 96, minRadiusPx: 180 };
const TAU = Math.PI * 2;
const deg = (d: number) => (d * Math.PI) / 180;

function angularDistance(a: number, b: number): number {
	const d = (((a - b) % TAU) + TAU) % TAU;
	return Math.min(d, TAU - d);
}

/** Smallest along-the-ring distance (px) from any arch to any path. */
function pathClearance(ring: PortalRing, paths: number[]): number {
	let min = Number.POSITIVE_INFINITY;
	for (const a of ring.angles)
		for (const p of paths)
			min = Math.min(min, angularDistance(a, p) * ring.radius);
	return min;
}

/** Along-the-ring spacing, the same measure the old circumference / count sizing used. */
function minArchSpacing(ring: PortalRing): number {
	let min = Number.POSITIVE_INFINITY;
	for (let i = 0; i < ring.angles.length; i++)
		for (let j = i + 1; j < ring.angles.length; j++) {
			const d = angularDistance(ring.angles[i] ?? 0, ring.angles[j] ?? 0);
			min = Math.min(min, d * ring.radius);
		}
	return min;
}

const REQUIRED_CLEARANCE = (SIZES.archSlotPx + SIZES.pathGatePx) / 2;

describe("layoutPortalRing", () => {
	it("keeps the old evenly-spaced, top-first ring when no path leaves the hub", () => {
		const ring = layoutPortalRing(4, [], SIZES);
		expect(ring.radius).toBe(180);
		expect(ring.angles).toEqual([-Math.PI / 2, 0, Math.PI / 2, Math.PI]);
	});

	// The playtest's "linked to just a portal": a one-file cluster ("docs")
	// directly below the root. Its lone arch always went at the top — exactly
	// where the path from the root arrives — so the path ended at the arch.
	it("puts a lone arch opposite the single path into its cluster", () => {
		const ring = layoutPortalRing(1, [-Math.PI / 2], SIZES);
		expect(angularDistance(ring.angles[0] ?? 0, Math.PI / 2)).toBeLessThan(
			1e-9,
		);
	});

	it("keeps two arches off an incoming path and symmetric about it", () => {
		const ring = layoutPortalRing(2, [deg(200)], SIZES);
		expect(pathClearance(ring, [deg(200)])).toBeGreaterThanOrEqual(
			REQUIRED_CLEARANCE,
		);
		const [a = 0, b = 0] = ring.angles;
		expect(angularDistance(a, deg(200))).toBeCloseTo(
			angularDistance(b, deg(200)),
		);
	});

	// The demo root: four files and eight paths fanning out evenly. At the old
	// fixed 180px ring every arch landed across one of the paths.
	it("threads the root's arches between eight evenly spread paths", () => {
		const paths = Array.from({ length: 8 }, (_, i) => deg(5 + i * 45));
		const ring = layoutPortalRing(4, paths, SIZES);
		expect(ring.angles).toHaveLength(4);
		expect(pathClearance(ring, paths)).toBeGreaterThanOrEqual(
			REQUIRED_CLEARANCE - 1e-6,
		);
		expect(minArchSpacing(ring)).toBeGreaterThanOrEqual(SIZES.archSlotPx);
		expect(ring.radius).toBeGreaterThanOrEqual(
			portalRingBaseRadius(4, 8, SIZES),
		);
	});

	it("grows the ring when paths bunch up and leave too little arc", () => {
		const paths = [deg(0), deg(15), deg(30), deg(45), deg(60), deg(75)];
		const ring = layoutPortalRing(9, paths, SIZES);
		expect(ring.angles).toHaveLength(9);
		expect(pathClearance(ring, paths)).toBeGreaterThanOrEqual(
			REQUIRED_CLEARANCE - 1e-6,
		);
		expect(minArchSpacing(ring)).toBeGreaterThanOrEqual(
			SIZES.archSlotPx - 1e-6,
		);
	});

	it("never lets arches overlap or cover a path, across many shapes", () => {
		for (let portals = 1; portals <= 14; portals++) {
			for (let pathCount = 1; pathCount <= 7; pathCount++) {
				const paths = Array.from({ length: pathCount }, (_, i) =>
					deg((i * 137 + portals * 31) % 360),
				);
				const ring = layoutPortalRing(portals, paths, SIZES);
				expect(ring.angles).toHaveLength(portals);
				expect(pathClearance(ring, paths)).toBeGreaterThanOrEqual(
					REQUIRED_CLEARANCE - 1e-6,
				);
				if (portals > 1)
					expect(minArchSpacing(ring)).toBeGreaterThanOrEqual(
						SIZES.archSlotPx - 1e-6,
					);
			}
		}
	});

	it("orders arches clockwise from the top so portal order reads the same way round every ring", () => {
		const ring = layoutPortalRing(5, [deg(10), deg(250)], SIZES);
		const fromTop = ring.angles.map(
			(a) => (((a + Math.PI / 2) % TAU) + TAU) % TAU,
		);
		expect([...fromTop].sort((a, b) => a - b)).toEqual(fromTop);
	});

	it("is deterministic", () => {
		const paths = [deg(33), deg(140), deg(290)];
		expect(layoutPortalRing(6, paths, SIZES)).toEqual(
			layoutPortalRing(6, paths, SIZES),
		);
	});
});

// 2026-12-21 owner ruling c2-roads: a road between two other clusters ran
// under the arches of a ring it passed through (cabn's engine tests -> tests
// (3) trail across tests (2)). Then the PR #58 review ruling ("a and b"):
// the ring may not grow past the clearing the converter budgeted for it, so
// what doesn't fit goes on inner rings, a spider web.
describe("layoutPortalWeb", () => {
	const center = { x: 1000, y: -500 };
	const pos = (web: PortalWeb, i: number) => {
		const a = web.arches[i] ?? { radius: 0, angle: 0 };
		return {
			x: center.x + Math.cos(a.angle) * a.radius,
			y: center.y + Math.sin(a.angle) * a.radius,
		};
	};
	const toRoad = (road: ThroughRoad, p: { x: number; y: number }) => {
		const dx = road.to.x - road.from.x;
		const dy = road.to.y - road.from.y;
		const t = Math.max(
			0,
			Math.min(
				1,
				((p.x - road.from.x) * dx + (p.y - road.from.y) * dy) /
					(dx * dx + dy * dy),
			),
		);
		return Math.hypot(
			p.x - (road.from.x + t * dx),
			p.y - (road.from.y + t * dy),
		);
	};
	const closest = (web: PortalWeb, roads: ThroughRoad[]) => {
		let min = Number.POSITIVE_INFINITY;
		for (let i = 0; i < web.arches.length; i++)
			for (const road of roads) min = Math.min(min, toRoad(road, pos(web, i)));
		return min;
	};
	const pathRoads = (paths: number[]): ThroughRoad[] =>
		paths.map((a) => ({
			from: center,
			to: {
				x: center.x + Math.cos(a) * 5000,
				y: center.y + Math.sin(a) * 5000,
			},
		}));
	/** Straight-line distance between any two arches of the web. */
	const minGap = (web: PortalWeb) => {
		let min = Number.POSITIVE_INFINITY;
		for (let i = 0; i < web.arches.length; i++)
			for (let j = i + 1; j < web.arches.length; j++) {
				const p = pos(web, i);
				const q = pos(web, j);
				min = Math.min(min, Math.hypot(p.x - q.x, p.y - q.y));
			}
		return min;
	};
	const budget = (count: number, paths: number[], roads: ThroughRoad[]) =>
		clusterBudgetRadius(count, paths, center, roads, SIZES);
	// Ring sampling is 8px of arc, so a gate can land up to that far off.
	const SAMPLING = 8;
	// A straight chord between neighbours is a touch shorter than the arc.
	const CHORD = 0.97;

	it("is today's single ring, at the budget, when one ring holds every arch", () => {
		const paths = [deg(180)];
		const r = budget(12, paths, []);
		const web = layoutPortalWeb(12, paths, center, [], r, SIZES);
		expect(web.ringRadii).toEqual([r]);
		expect(web.arches.map((a) => a.angle)).toEqual(
			layoutPortalRing(12, paths, { ...SIZES, minRadiusPx: r }).angles,
		);
	});

	it("budgets a big clearing as a web, far smaller than the one ring it used to need", () => {
		const r = budget(40, [deg(90)], []);
		expect(r).toBeLessThan(portalRingBaseRadius(40, 1, SIZES) * 0.7);
		const web = layoutPortalWeb(40, [deg(90)], center, [], r, SIZES);
		expect(web.radius).toBe(r);
		expect(web.ringRadii.length).toBeGreaterThan(1);
		expect(web.arches).toHaveLength(40);
		web.ringRadii.forEach((radius, k) => {
			if (k > 0)
				expect((web.ringRadii[k - 1] ?? 0) - radius).toBe(
					SIZES.archSlotPx + SIZES.pathGatePx,
				);
			expect(radius).toBeGreaterThanOrEqual(WEB_INNER_MIN_RADIUS_PX);
		});
		expect(minGap(web)).toBeGreaterThanOrEqual(SIZES.archSlotPx * CHORD);
		expect(closest(web, pathRoads([deg(90)]))).toBeGreaterThanOrEqual(
			REQUIRED_CLEARANCE * CHORD,
		);
	});

	it("never grows past the budget: arches a crossing road displaces go to an inner ring", () => {
		const paths = [deg(180)];
		const r = budget(24, paths, []);
		const roads = [
			{
				from: { x: center.x - 3000, y: center.y + r * 0.6 },
				to: { x: center.x + 3000, y: center.y + r * 0.6 },
			},
		];
		const plain = layoutPortalWeb(24, paths, center, [], r, SIZES);
		expect(closest(plain, roads)).toBeLessThan(REQUIRED_CLEARANCE);
		const web = layoutPortalWeb(24, paths, center, roads, r, SIZES);
		expect(web.radius).toBe(r);
		expect(web.arches).toHaveLength(24);
		for (const a of web.arches) expect(a.radius).toBeLessThanOrEqual(r);
		expect(closest(web, roads)).toBeGreaterThanOrEqual(
			REQUIRED_CLEARANCE - SAMPLING,
		);
		expect(closest(web, pathRoads(paths))).toBeGreaterThanOrEqual(
			REQUIRED_CLEARANCE * CHORD,
		);
		expect(minGap(web)).toBeGreaterThanOrEqual(SIZES.archSlotPx * CHORD);
	});

	it("keeps every ring clear of a slanting road and of one straight through the hub", () => {
		const roads = [
			{
				from: { x: center.x - 4000, y: center.y + 100 },
				to: { x: center.x + 4000, y: center.y + 900 },
			},
			{
				from: { x: center.x, y: center.y - 4000 },
				to: { x: center.x, y: center.y + 4000 },
			},
		];
		const r = budget(40, [deg(0)], roads);
		const web = layoutPortalWeb(40, [deg(0)], center, roads, r, SIZES);
		expect(web.arches).toHaveLength(40);
		expect(web.radius).toBe(r);
		expect(closest(web, roads)).toBeGreaterThanOrEqual(
			REQUIRED_CLEARANCE - SAMPLING,
		);
		expect(minGap(web)).toBeGreaterThanOrEqual(SIZES.archSlotPx * CHORD);
		expect(layoutPortalWeb(40, [deg(0)], center, roads, r, SIZES)).toEqual(web);
	});

	it("orders portals outer ring first, each ring clockwise from the top, so a kind's arches stay together", () => {
		const r = budget(30, [deg(90)], []);
		const web = layoutPortalWeb(30, [deg(90)], center, [], r, SIZES);
		const rings = web.arches.map((a) => a.radius);
		expect(rings).toEqual([...rings].sort((a, b) => b - a));
		let start = 0;
		for (const ring of web.ringAngles) {
			const fromTop = ring.map((a) => (((a + Math.PI / 2) % TAU) + TAU) % TAU);
			expect(fromTop).toEqual([...fromTop].sort((a, b) => a - b));
			expect(
				web.arches.slice(start, start + ring.length).map((a) => a.angle),
			).toEqual(ring);
			start += ring.length;
		}
	});

	it("shares arches between rings by what each holds, so the rings are spaced alike", () => {
		const r = budget(30, [], []);
		const web = layoutPortalWeb(30, [], center, [], r, SIZES);
		expect(web.ringAngles.length).toBe(2);
		const [outer, inner] = web.ringAngles.map((a) => a.length);
		const ratio = (web.ringRadii[1] ?? 0) / (web.ringRadii[0] ?? 1);
		expect(
			Math.abs(
				(inner ?? 0) / ((outer ?? 0) + (inner ?? 0)) - ratio / (1 + ratio),
			),
		).toBeLessThan(0.05);
	});

	describe("group gaps (2026-12-22)", () => {
		const kinds = (sizes: number[]) =>
			sizes.flatMap((n, k) => Array.from({ length: n }, () => `k${k}`));
		/** Along-the-ring distance between consecutive arches of one ring, px. */
		const steps = (web: PortalWeb, ring: number) => {
			const angles = web.ringAngles[ring] ?? [];
			const radius = web.ringRadii[ring] ?? 0;
			return angles.map(
				(a, i) =>
					angularDistance(a, angles[(i + 1) % angles.length] ?? a) * radius,
			);
		};

		it("opens a gap with room for a signpost where a roomy ring changes kind, arches still a slot apart", () => {
			const groups = kinds([3, 2, 3]);
			const web = layoutPortalWeb(8, [], center, [], 600, SIZES, groups);
			expect(web.ringRadii).toEqual([600]);
			expect(web.groupGaps.map((g) => g.next)).toEqual([3, 5, 0]);
			for (const gap of web.groupGaps) {
				expect(gap.radius).toBe(600);
				expect(gap.widthPx).toBeCloseTo(SIZES.archSlotPx * GROUP_GAP_SLOTS);
			}
			const s = steps(web, 0);
			const boundary = [2, 4, 7];
			const inGroup = s.filter((_, i) => !boundary.includes(i));
			const across = s.filter((_, i) => boundary.includes(i));
			for (const d of inGroup)
				expect(d).toBeGreaterThanOrEqual(SIZES.archSlotPx - 1e-6);
			for (const d of across)
				expect(d - (inGroup[0] ?? 0)).toBeCloseTo(
					SIZES.archSlotPx * GROUP_GAP_SLOTS,
				);
			// The first arch still stands at the top.
			expect(web.arches[0]?.angle).toBeCloseTo(deg(270));
		});

		it("stands each signpost in the middle of its gap, on the ring", () => {
			const web = layoutPortalWeb(
				8,
				[],
				center,
				[],
				600,
				SIZES,
				kinds([3, 2, 3]),
			);
			const angles = web.ringAngles[0] ?? [];
			for (const gap of web.groupGaps) {
				const before = angles[(gap.next + 7) % 8] ?? 0;
				const after = angles[gap.next] ?? 0;
				expect(angularDistance(gap.angle, before)).toBeCloseTo(
					angularDistance(gap.angle, after),
				);
			}
		});

		it("never moves an arch nearer a path or a road, or the web past its budget", () => {
			const paths = [deg(0), deg(200)];
			const roads = [
				{
					from: { x: center.x - 3000, y: center.y + 500 },
					to: { x: center.x + 3000, y: center.y + 600 },
				},
			];
			const groups = kinds([4, 5, 1, 6, 4]);
			const r = budget(20, paths, roads) + 200;
			const web = layoutPortalWeb(20, paths, center, roads, r, SIZES, groups);
			expect(web.groupGaps.length).toBeGreaterThan(0);
			expect(web.arches).toHaveLength(20);
			for (const a of web.arches) expect(a.radius).toBeLessThanOrEqual(r);
			expect(closest(web, roads)).toBeGreaterThanOrEqual(
				REQUIRED_CLEARANCE - SAMPLING,
			);
			expect(closest(web, pathRoads(paths))).toBeGreaterThanOrEqual(
				REQUIRED_CLEARANCE * CHORD,
			);
			expect(minGap(web)).toBeGreaterThanOrEqual(SIZES.archSlotPx * CHORD);
			expect(
				layoutPortalWeb(20, paths, center, roads, r, SIZES, groups),
			).toEqual(web);
		});

		it("keeps a packed web's rings and spacing, and signs only the gaps that open", () => {
			const paths = [deg(90)];
			const r = budget(40, paths, []);
			const plain = layoutPortalWeb(40, paths, center, [], r, SIZES);
			const tight = plain.ringAngles.map((_, k) =>
				Math.min(...steps(plain, k)),
			);
			// Precondition: the budget packs at least one ring a slot apart.
			expect(Math.min(...tight)).toBeLessThan(SIZES.archSlotPx * 1.05);
			const grouped = layoutPortalWeb(
				40,
				paths,
				center,
				[],
				r,
				SIZES,
				kinds([20, 20]),
			);
			expect(grouped.ringRadii).toEqual(plain.ringRadii);
			expect(grouped.arches.map((a) => a.radius)).toEqual(
				plain.arches.map((a) => a.radius),
			);
			expect(minGap(grouped)).toBeGreaterThanOrEqual(SIZES.archSlotPx * CHORD);
			for (const gap of grouped.groupGaps)
				expect(gap.widthPx).toBeGreaterThanOrEqual(
					SIZES.archSlotPx * GROUP_SIGN_MIN_SLOTS,
				);
		});

		it("is today's layout for one kind, or no kinds given", () => {
			const paths = [deg(30), deg(150)];
			const r = budget(14, paths, []) + 100;
			const plain = layoutPortalWeb(14, paths, center, [], r, SIZES);
			expect(plain.groupGaps).toEqual([]);
			expect(
				layoutPortalWeb(14, paths, center, [], r, SIZES, kinds([14])),
			).toEqual(plain);
		});
	});

	it("keeps a hero root's inner rings off the hero arch", () => {
		const hero = { ...SIZES, minRadiusPx: 384 };
		const r = clusterBudgetRadius(40, [0, 2, 4], center, [], hero);
		const web = layoutPortalWeb(40, [0, 2, 4], center, [], r, hero);
		for (const radius of web.ringRadii)
			expect(radius).toBeGreaterThanOrEqual(384);
	});
});

describe("budget parity with the converter", () => {
	// The converter spaces clearings by these; the engine lays arches out in
	// them. They are duplicated on purpose (the converter does not depend on
	// the engine), so they must agree exactly.
	it("portalRingBudgetRadius and webRingRadii match for every count, gate count and minimum", () => {
		for (const minRadius of [180, 384])
			for (let n = 0; n <= 60; n++)
				for (let g = 0; g <= 12; g++) {
					const sizes = { ...SIZES, minRadiusPx: minRadius };
					const r = portalRingBudgetRadius(n, g, sizes);
					expect(r).toBe(converter.portalRingBudgetRadius(n, g, minRadius));
					expect(webRingRadii(r, sizes)).toEqual(
						converter.webRingRadii(r, minRadius),
					);
					expect(portalRingBaseRadius(n, g, sizes)).toBe(
						converter.portalRingBaseRadius(n, g, minRadius),
					);
				}
		expect(WEB_INNER_MIN_RADIUS_PX).toBe(converter.WEB_INNER_MIN_RADIUS_PX);
	});

	it("clusterBudgetRadius matches, bunched paths and passing roads included", () => {
		const roads = [
			{ from: { x: -900, y: 40 }, to: { x: 900, y: 120 } },
			{ from: { x: -200, y: -700 }, to: { x: 300, y: 800 } },
			{ from: { x: 400, y: 330 }, to: { x: 2000, y: 330 } },
		];
		const pathSets = [[], [0.3], [0.1, 0.2, 0.35, 3], [1, 2, 3, 4, 5, 6]];
		for (const minRadius of [180, 384])
			for (const paths of pathSets)
				for (let n = 0; n <= 40; n += 3)
					for (const passing of [[], roads])
						expect(
							clusterBudgetRadius(n, paths, { x: 0, y: 0 }, passing, {
								...SIZES,
								minRadiusPx: minRadius,
							}),
						).toBe(
							converter.clusterBudgetRadius(
								n,
								paths,
								{ x: 0, y: 0 },
								passing,
								minRadius,
							),
						);
	});
});
