import { describe, expect, it } from "vitest";
import {
	layoutPortalRing,
	layoutPortalRingWithRoads,
	type PortalRing,
	portalRingBaseRadius,
	type ThroughRoad,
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
// (3) trail across tests (2), and the same in SafeAscent's backend tests).
describe("layoutPortalRingWithRoads", () => {
	const center = { x: 1000, y: -500 };
	const at = (ring: PortalRing, i: number) => ({
		x: center.x + Math.cos(ring.angles[i] ?? 0) * ring.radius,
		y: center.y + Math.sin(ring.angles[i] ?? 0) * ring.radius,
	});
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
	const closest = (ring: PortalRing, roads: ThroughRoad[]) => {
		let min = Number.POSITIVE_INFINITY;
		for (let i = 0; i < ring.angles.length; i++)
			for (const road of roads) min = Math.min(min, toRoad(road, at(ring, i)));
		return min;
	};
	// Ring sampling is 8px of arc, so a gate can land up to that far off.
	const SAMPLING = 8;

	it("leaves the ring alone when no road comes near it", () => {
		const roads = [{ from: { x: 5000, y: 5000 }, to: { x: 9000, y: 5000 } }];
		expect(
			layoutPortalRingWithRoads(12, [deg(180)], center, roads, SIZES),
		).toEqual(layoutPortalRing(12, [deg(180)], SIZES));
	});

	it("opens a gap where a road crosses the ring square-on", () => {
		const base = layoutPortalRing(24, [deg(180)], SIZES);
		const roads = [
			{
				from: { x: center.x - 3000, y: center.y + base.radius * 0.6 },
				to: { x: center.x + 3000, y: center.y + base.radius * 0.6 },
			},
		];
		expect(closest(base, roads)).toBeLessThan(REQUIRED_CLEARANCE);
		const ring = layoutPortalRingWithRoads(
			24,
			[deg(180)],
			center,
			roads,
			SIZES,
		);
		expect(ring.angles).toHaveLength(24);
		expect(closest(ring, roads)).toBeGreaterThanOrEqual(
			REQUIRED_CLEARANCE - SAMPLING,
		);
		expect(pathClearance(ring, [deg(180)])).toBeGreaterThanOrEqual(
			REQUIRED_CLEARANCE - 1e-6,
		);
	});

	it("keeps arches off a road that skims past just outside the ring", () => {
		const base = layoutPortalRing(16, [], SIZES);
		const roads = [
			{
				from: { x: center.x - 2000, y: center.y - base.radius - 40 },
				to: { x: center.x + 2000, y: center.y - base.radius - 40 },
			},
		];
		const ring = layoutPortalRingWithRoads(16, [], center, roads, SIZES);
		expect(closest(ring, roads)).toBeGreaterThanOrEqual(
			REQUIRED_CLEARANCE - SAMPLING,
		);
	});

	it("covers a slanting crossing end to end, and a road straight through the hub", () => {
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
		const ring = layoutPortalRingWithRoads(40, [deg(0)], center, roads, SIZES);
		expect(ring.angles).toHaveLength(40);
		expect(closest(ring, roads)).toBeGreaterThanOrEqual(
			REQUIRED_CLEARANCE - SAMPLING,
		);
		expect(
			layoutPortalRingWithRoads(40, [deg(0)], center, roads, SIZES),
		).toEqual(ring);
	});
});
