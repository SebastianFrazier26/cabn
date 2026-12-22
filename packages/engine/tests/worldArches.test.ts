import { readFileSync } from "node:fs";
import {
	buildClusters,
	buildClusterTree,
	buildDirTree,
	HERO_ROOT_MIN_RING_RADIUS_PX,
} from "@cabn/converter/browser";
import { describe, expect, it } from "vitest";
import { archVariantFor } from "../src/systems/archVariant.js";
import {
	type ThroughRoad,
	WEB_INNER_MIN_RADIUS_PX,
} from "../src/systems/portalRing.js";
import { layoutWorldArches } from "../src/systems/worldArches.js";

const SIZES = { archSlotPx: 192, pathGatePx: 96, minRadiusPx: 180 };
const CLEARANCE = (SIZES.archSlotPx + SIZES.pathGatePx) / 2;
// throughRoadGateAngles samples the ring every 8px of arc.
const SAMPLING = 8;
// Spacing is measured along the ring; on the smallest (180px) ring the
// straight line between two neighbours, or out to a radial path, is up to
// ~10% shorter than that arc.
const CHORD = 0.9;

interface WorldFiles {
	sites: { id: string; hero: boolean }[];
	files: string[];
}

/** The converter's real pipeline over a published world's file list, then the engine's arches, as WorldScene runs it. */
function world(name: string) {
	const fixture = JSON.parse(
		readFileSync(
			new URL(`./fixtures/${name}-world-files.json`, import.meta.url),
			"utf8",
		),
	) as WorldFiles;
	const hero = fixture.sites.find((s) => s.hero)?.id ?? null;
	const { clusters, paths } = buildClusters(
		buildClusterTree(
			buildDirTree(fixture.files.map((path) => ({ path, bytes: 0 }))),
		),
		{
			extraRootPortals: fixture.sites.length,
			...(hero ? { rootMinRingRadius: HERO_ROOT_MIN_RING_RADIUS_PX } : {}),
		},
	);
	const root = clusters[0];
	if (root)
		root.portalIds = [...fixture.sites.map((s) => s.id), ...root.portalIds];
	const byId = new Map(clusters.map((c) => [c.id, c]));
	const road = (p: { from: string; to: string }): ThroughRoad | null => {
		const from = byId.get(p.from);
		const to = byId.get(p.to);
		return from && to ? { from: from.pos, to: to.pos } : null;
	};
	const arches = layoutWorldArches({
		clusters,
		ringPaths: (id) => paths.filter((p) => p.from === id || p.to === id),
		throughRoads: (id) =>
			paths
				.filter((p) => p.from !== id && p.to !== id)
				.map(road)
				.filter((r): r is ThroughRoad => r !== null),
		heroPortalId: hero,
		// The file's own type, as WorldScene reads it, so the group gaps open.
		variantOf: (id) =>
			archVariantFor({
				name: id.slice(id.lastIndexOf("/") + 1),
				kind: "code",
				binary: false,
			}),
		sizes: SIZES,
	});
	return { clusters, paths, arches, road };
}

function toSegment(p: { x: number; y: number }, road: ThroughRoad): number {
	const dx = road.to.x - road.from.x;
	const dy = road.to.y - road.from.y;
	const lengthSq = dx * dx + dy * dy;
	const t =
		lengthSq > 0
			? Math.max(
					0,
					Math.min(
						1,
						((p.x - road.from.x) * dx + (p.y - road.from.y) * dy) / lengthSq,
					),
				)
			: 0;
	return Math.hypot(p.x - (road.from.x + t * dx), p.y - (road.from.y + t * dy));
}

// PR #58 review (2026-12-21): on cabn's own world the engine tests annex's
// ring grew past its budget and its arches came within 59px of the main
// tests clearing's.
describe.each(["cabn", "safeascent"])("the %s world's arches", (name) => {
	const { clusters, paths, arches, road } = world(name);

	it("place every ring portal, and no ring passes its budget or comes nearer the bonfire than a web may", () => {
		for (const c of clusters) {
			const laid = arches.get(c.id);
			expect(laid).toBeDefined();
			if (!laid) continue;
			expect(laid.positions.size).toBe(laid.portalIds.length);
			expect(laid.web.radius).toBeLessThanOrEqual(laid.budget);
			for (const a of laid.web.arches) {
				expect(a.radius).toBeLessThanOrEqual(laid.budget);
				if (a.radius < laid.web.radius)
					expect(a.radius).toBeGreaterThanOrEqual(WEB_INNER_MIN_RADIUS_PX);
			}
		}
	});

	it("keep arches of different clearings at least an arch apart", () => {
		const points = clusters.flatMap((c) =>
			[...(arches.get(c.id)?.positions.values() ?? [])].map((p) => ({
				...p,
				cluster: c.id,
			})),
		);
		points.sort((a, b) => a.x - b.x);
		let min = Number.POSITIVE_INFINITY;
		for (let i = 0; i < points.length; i++) {
			const p = points[i];
			if (!p) continue;
			for (let j = i + 1; j < points.length; j++) {
				const q = points[j];
				if (!q || q.x - p.x >= SIZES.archSlotPx * 2) break;
				if (q.cluster !== p.cluster)
					min = Math.min(min, Math.hypot(p.x - q.x, p.y - q.y));
			}
		}
		expect(min).toBeGreaterThanOrEqual(SIZES.archSlotPx);
	});

	it("stand a group signpost only in a real gap: inside the budget, clear of every arch", () => {
		let signs = 0;
		for (const c of clusters) {
			const laid = arches.get(c.id);
			if (!laid) continue;
			for (const sign of laid.groupSigns) {
				signs++;
				expect(
					Math.hypot(sign.pos.x - c.pos.x, sign.pos.y - c.pos.y),
				).toBeLessThanOrEqual(laid.budget + 1e-6);
				for (const p of laid.positions.values())
					expect(
						Math.hypot(p.x - sign.pos.x, p.y - sign.pos.y),
					).toBeGreaterThanOrEqual(
						((SIZES.archSlotPx + sign.widthPx) / 2) * CHORD,
					);
			}
		}
		// Both worlds have clearings roomy enough to open some gaps.
		expect(signs).toBeGreaterThan(5);
	});

	it("keep arches off every road and off each other", () => {
		for (const c of clusters) {
			const laid = arches.get(c.id);
			if (!laid) continue;
			const pts = [...laid.positions.values()];
			for (let i = 0; i < pts.length; i++)
				for (let j = i + 1; j < pts.length; j++) {
					const p = pts[i] ?? { x: 0, y: 0 };
					const q = pts[j] ?? { x: 0, y: 0 };
					expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(
						SIZES.archSlotPx * CHORD,
					);
				}
			for (const p of paths) {
				const r = road(p);
				if (!r) continue;
				for (const pt of pts)
					expect(toSegment(pt, r)).toBeGreaterThanOrEqual(
						CLEARANCE * CHORD - SAMPLING,
					);
			}
		}
	});
});
