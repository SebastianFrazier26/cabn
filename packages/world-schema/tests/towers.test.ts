import { describe, expect, test } from "vitest";
import {
	CABN_CONFIG_VERSION,
	CabnConfigValidationError,
	parseTowers,
	TOWERS_VERSION,
	TowersFileSchema,
	validateCabnConfig,
} from "../src/index.js";

function sample() {
	return {
		towersVersion: TOWERS_VERSION,
		spaces: [
			{
				id: "@root",
				path: ".",
				label: "world",
				parent: null,
				hub: "root",
				clusters: [{ id: "root", pos: { x: 0, y: 0 } }],
				nodes: [{ id: "@tower/lib", kind: "tower", pos: { x: 500, y: 0 } }],
				paths: [{ from: "root", to: "@tower/lib", kind: "vine" }],
			},
			{
				id: "@tower/lib",
				path: "lib",
				label: "lib",
				parent: "@root",
				hub: null,
				clusters: [{ id: "lib--a", pos: { x: 600, y: 0 } }],
				nodes: [
					{ id: "@landing/@tower/lib", kind: "landing", pos: { x: 0, y: 0 } },
				],
				paths: [{ from: "@landing/@tower/lib", to: "lib--a", kind: "vine" }],
			},
		],
		towers: [
			{
				id: "@tower/lib",
				path: "lib",
				label: "lib",
				host: "@root",
				fileCount: 31,
			},
		],
	};
}

const manifest = { clusters: [{ id: "root" }, { id: "lib--a" }] };

describe("towers.json", () => {
	test("a well-formed file parses", () => {
		expect(TowersFileSchema.parse(sample())).toEqual(sample());
		expect(parseTowers(sample(), manifest)).toEqual(sample());
	});

	test("parseTowers falls back to the flat world on anything wrong", () => {
		expect(parseTowers(undefined, manifest)).toBeNull();
		expect(parseTowers("garbage", manifest)).toBeNull();
		expect(parseTowers({ ...sample(), towersVersion: 2 }, manifest)).toBeNull();
		expect(parseTowers({ ...sample(), extra: 1 }, manifest)).toBeNull();
		// A cluster in no space, or one the world doesn't have.
		expect(
			parseTowers(sample(), {
				clusters: [{ id: "root" }, { id: "lib--a" }, { id: "x" }],
			}),
		).toBeNull();
		expect(parseTowers(sample(), { clusters: [{ id: "root" }] })).toBeNull();
	});

	test.each([
		[
			"a cluster in two spaces",
			(f: ReturnType<typeof sample>) => {
				f.spaces[1]?.clusters.push({ id: "root", pos: { x: 0, y: 0 } });
			},
		],
		[
			"a path leaving its space",
			(f: ReturnType<typeof sample>) => {
				f.spaces[1]?.paths.push({ from: "lib--a", to: "root", kind: "vine" });
			},
		],
		[
			"a tower with no plot",
			(f: ReturnType<typeof sample>) => {
				if (f.spaces[0]) f.spaces[0].nodes = [];
			},
		],
		[
			"no hub and no landing",
			(f: ReturnType<typeof sample>) => {
				if (f.spaces[1]) f.spaces[1].nodes = [];
			},
		],
		[
			"root not first",
			(f: ReturnType<typeof sample>) => {
				f.spaces.reverse();
			},
		],
		[
			"a tower whose space has another parent",
			(f: ReturnType<typeof sample>) => {
				if (f.towers[0]) f.towers[0].host = "@tower/lib";
			},
		],
		[
			"a parent cycle cut off from the root",
			(f: ReturnType<typeof sample>) => {
				const lib = f.spaces[1];
				if (!lib) return;
				lib.parent = "@tower/b";
				lib.nodes.push({ id: "@tower/b", kind: "tower", pos: { x: 9, y: 9 } });
				f.spaces.push({
					...lib,
					id: "@tower/b",
					path: "b",
					label: "b",
					parent: "@tower/lib",
					hub: null,
					clusters: [],
					nodes: [
						{ id: "@landing/@tower/b", kind: "landing", pos: { x: 0, y: 0 } },
						{ id: "@tower/lib", kind: "tower", pos: { x: 9, y: 9 } },
					],
					paths: [],
				});
				if (f.spaces[0]) f.spaces[0].nodes = [];
				if (f.spaces[0]) f.spaces[0].paths = [];
				const t = f.towers[0];
				if (t) t.host = "@tower/b";
				f.towers.push({
					id: "@tower/b",
					path: "b",
					label: "b",
					host: "@tower/lib",
					fileCount: 1,
				});
			},
		],
		[
			"an orphan plot",
			(f: ReturnType<typeof sample>) => {
				f.spaces[0]?.nodes.push({
					id: "@tower/ghost",
					kind: "tower",
					pos: { x: 9, y: 9 },
				});
			},
		],
		[
			"a second plot outside the tower's host",
			(f: ReturnType<typeof sample>) => {
				f.spaces[1]?.nodes.push({
					id: "@tower/lib",
					kind: "tower",
					pos: { x: 9, y: 9 },
				});
			},
		],
	])("rejects %s", (_name, mutate) => {
		const f = sample();
		mutate(f);
		expect(TowersFileSchema.safeParse(f).success).toBe(false);
	});
});

describe("cabn.json towers", () => {
	test("accepts the block", () => {
		const config = validateCabnConfig({
			cabnConfigVersion: CABN_CONFIG_VERSION,
			towers: { auto: true, always: ["a"], never: ["b"], minFiles: 50 },
		});
		expect(config.towers?.minFiles).toBe(50);
	});

	test("rejects a folder in both lists, unsafe paths and unknown keys", () => {
		for (const towers of [
			{ always: ["a"], never: ["a"] },
			{ always: ["../a"] },
			{ budget: 10 },
			{ minFiles: 1 },
		]) {
			expect(() =>
				validateCabnConfig({ cabnConfigVersion: CABN_CONFIG_VERSION, towers }),
			).toThrow(CabnConfigValidationError);
		}
	});
});
