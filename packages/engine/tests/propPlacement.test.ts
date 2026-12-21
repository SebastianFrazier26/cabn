import { describe, expect, test } from "vitest";
import type { PropName } from "../src/assetPaths.js";
import {
	assignCappedPropNames,
	boxesOverlap,
	dropOverlappingProps,
	PROP_MAX_PER_CLEARING,
} from "../src/render/propPlacement.js";

const POOL: PropName[] = ["well", "bench", "bush", "fence"];

describe("assignCappedPropNames", () => {
	test("keeps uncapped picks exactly as the scatter variant chose them", () => {
		expect(assignCappedPropNames([2, 3, 2, 3], POOL)).toEqual([
			"bush",
			"fence",
			"bush",
			"fence",
		]);
	});

	test("never places more than one well or bench in a clearing", () => {
		const names = assignCappedPropNames([0, 0, 0, 1, 1, 0], POOL);
		expect(names.filter((n) => n === "well")).toHaveLength(1);
		expect(names.filter((n) => n === "bench")).toHaveLength(1);
		expect(names).toHaveLength(6);
	});

	test("a capped pick moves to the next name in the pool under its cap", () => {
		expect(assignCappedPropNames([0, 0], POOL)).toEqual(["well", "bench"]);
		expect(assignCappedPropNames([0, 0, 1], POOL)).toEqual([
			"well",
			"bench",
			"bush",
		]);
	});

	test("is deterministic", () => {
		const variants = [0, 1, 0, 1, 2, 0, 3];
		expect(assignCappedPropNames(variants, POOL)).toEqual(
			assignCappedPropNames(variants, POOL),
		);
	});

	test("falls back to the original pick when every name in the pool is capped out", () => {
		expect(assignCappedPropNames([0, 0], ["well"])).toEqual(["well", "well"]);
	});

	test("caps wells and benches by default", () => {
		expect(PROP_MAX_PER_CLEARING.well).toBe(1);
		expect(PROP_MAX_PER_CLEARING.bench).toBe(1);
	});
});

describe("dropOverlappingProps", () => {
	const footprints = {
		cottage: { w: 124, h: 148 },
		bush: { w: 40, h: 30 },
	} as unknown as Record<PropName, { w: number; h: number }>;

	test("drops a prop that would stack on one already kept", () => {
		const kept = dropOverlappingProps(
			[
				{ name: "cottage", x: -522, y: -1318 },
				{ name: "cottage", x: -516, y: -1406 },
				{ name: "bush", x: 200, y: 0 },
			],
			footprints,
		);
		expect(kept.map((p) => [p.x, p.y])).toEqual([
			[-522, -1318],
			[200, 0],
		]);
	});

	test("drops a prop drawn across an arch, even another clearing's", () => {
		const arch = { x: 192, y: 1055, w: 150, h: 192 };
		const kept = dropOverlappingProps(
			[{ name: "cottage", x: 85, y: 1160 }],
			footprints,
			[arch],
		);
		expect(kept).toEqual([]);
	});

	test("a slight touch is allowed and order decides who stays", () => {
		const a = { x: 0, y: 0, w: 100, h: 100 };
		expect(boxesOverlap(a, { x: 95, y: 0, w: 100, h: 100 })).toBe(false);
		expect(boxesOverlap(a, { x: 80, y: 0, w: 100, h: 100 })).toBe(true);
	});

	test("keeps everything when nothing overlaps", () => {
		const planned = [
			{ name: "bush" as PropName, x: 0, y: 0 },
			{ name: "bush" as PropName, x: 100, y: 0 },
		];
		expect(dropOverlappingProps(planned, footprints)).toEqual(planned);
	});
});
