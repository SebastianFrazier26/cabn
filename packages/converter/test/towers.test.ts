import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	CABN_CONFIG_VERSION,
	parseTowers,
	ROOT_SPACE_ID,
	TOWERS_FILENAME,
	type TowersFile,
	type WorldManifest,
} from "@cabn/world-schema";
import { describe, expect, test, vi } from "vitest";
import { CabnConfigError } from "../src/cabnConfig.js";
import { buildClusters } from "../src/cluster.js";
import { type ConvertOptions, convert } from "../src/convert.js";
import type { FileSource } from "../src/sources/types.js";
import {
	buildTowers,
	layoutSpaces,
	planTowers,
	spaceLayouts,
	type TowerPlanOptions,
} from "../src/towers.js";
import { buildClusterTree, buildDirTree } from "../src/tree.js";
import type { WalkedFile } from "../src/walk.js";

// File lists of the published cabn and safeascent worlds (2026-12-21 build,
// sebastianfrazier.com), paths only.
function fixturePaths(name: string): string[] {
	return JSON.parse(
		readFileSync(
			join(import.meta.dirname, "fixtures", "towers", `${name}.paths.json`),
			"utf8",
		),
	) as string[];
}

function walked(paths: readonly string[]): WalkedFile[] {
	return [...paths].sort().map((path) => ({ path, bytes: 10 }));
}

function world(paths: readonly string[], opts: TowerPlanOptions = {}) {
	const dir = buildDirTree(walked(paths));
	const built = buildClusters(buildClusterTree(dir));
	const towers = planTowers(dir, opts);
	return { dir, built, towers, file: layoutSpaces(towers, built.groups) };
}

function many(folder: string, n: number): string[] {
	return Array.from({ length: n }, (_, i) => `${folder}/f${i}.ts`);
}

describe("planTowers on the published worlds", () => {
	test("cabn: 18 towers, nested 4 deep", () => {
		const { towers } = world(fixturePaths("cabn"));
		expect(towers.map((t) => [t.path, t.label, t.host])).toEqual([
			["apps", "apps", "@root"],
			["apps/demo", "demo", "@tower/apps"],
			["apps/demo/sample-project", "sample-project", "@tower/apps/demo"],
			["packages", "packages", "@root"],
			["packages/cli", "cli", "@tower/packages"],
			["packages/cli/tests", "tests", "@tower/packages/cli"],
			["packages/converter", "converter", "@tower/packages"],
			["packages/converter/src", "src", "@tower/packages/converter"],
			["packages/converter/test", "test", "@tower/packages/converter"],
			[
				"packages/converter/test/fixtures",
				"fixtures",
				"@tower/packages/converter/test",
			],
			["packages/engine", "engine", "@tower/packages"],
			["packages/engine/src", "src", "@tower/packages/engine"],
			["packages/engine/src/react", "react", "@tower/packages/engine/src"],
			["packages/engine/src/systems", "systems", "@tower/packages/engine/src"],
			["packages/engine/tests", "tests", "@tower/packages/engine"],
			["packages/world-schema", "world-schema", "@tower/packages"],
			["tools", "tools / asset-pipeline", "@root"],
			["tools/asset-pipeline/src", "src", "@tower/tools"],
		]);
	});

	test("safeascent: 6 towers", () => {
		const { towers } = world(fixturePaths("safeascent"));
		expect(towers.map((t) => [t.path, t.host])).toEqual([
			["backend", "@root"],
			["backend/app", "@tower/backend"],
			["backend/app/ml", "@tower/backend/app"],
			["backend/tests", "@tower/backend"],
			["frontend", "@root"],
			["frontend/src", "@tower/frontend"],
		]);
	});

	test.each(["cabn", "safeascent"])(
		"%s: every cluster in exactly one space, ids unchanged",
		(name) => {
			const { built, file } = world(fixturePaths(name));
			expect(file).not.toBeNull();
			const placed = (file as TowersFile).spaces.flatMap((s) =>
				s.clusters.map((c) => c.id),
			);
			expect([...placed].sort()).toEqual(
				built.clusters.map((c) => c.id).sort(),
			);
			expect(parseTowers(file, built)).not.toBeNull();
		},
	);

	test("deterministic", () => {
		const paths = fixturePaths("cabn");
		expect(JSON.stringify(world(paths).file)).toBe(
			JSON.stringify(world([...paths].reverse()).file),
		);
	});
});

describe("the tower rule", () => {
	test("a folder needs a subfolder and 30 files in its subtree", () => {
		const { towers } = world([
			"README.md",
			...many("flat", 50), // no subfolder
			...many("small", 20),
			...many("small/sub", 9), // 29 files
			...many("big", 20),
			...many("big/sub", 10), // 30 files
		]);
		expect(towers.map((t) => t.path)).toEqual(["big"]);
		expect(towers[0]?.fileCount).toBe(30);
	});

	test("the root is never a tower, nor a chain hanging off it", () => {
		const { towers } = world([
			...many("project/src", 40),
			...many("project/src/lib", 40),
		]);
		// project → project/src is the root's chain; only lib's parent could qualify, and lib has no subfolder.
		expect(towers).toEqual([]);
		const { towers: inner } = world([
			...many("project/a", 20),
			...many("project/a/x", 20),
			...many("project/b", 1),
		]);
		expect(inner.map((t) => t.path)).toEqual(["project/a"]);
	});

	test("single-child chains merge, and the rule asks the chain's tail", () => {
		const { towers, file } = world([
			"README.md",
			...many("tools/pipeline", 10),
			...many("tools/pipeline/src", 30),
			...many("docs/specs", 60), // docs → docs/specs: tail has no subfolder
		]);
		expect(towers.map((t) => [t.id, t.path, t.contentPath, t.label])).toEqual([
			["@tower/tools", "tools", "tools/pipeline", "tools / pipeline"],
		]);
		const space = file?.spaces.find((s) => s.id === "@tower/tools");
		expect(space?.path).toBe("tools/pipeline");
		expect(space?.hub).toBe("tools--pipeline");
	});

	test("towers nest; a file-less tower gets a landing at its centre", () => {
		const { towers, file } = world([
			"README.md",
			...many("packages/a", 10),
			...many("packages/a/src", 30),
			...many("packages/b", 5),
		]);
		expect(towers.map((t) => [t.path, t.host])).toEqual([
			["packages", ROOT_SPACE_ID],
			["packages/a", "@tower/packages"],
		]);
		const packages = file?.spaces.find((s) => s.id === "@tower/packages");
		expect(packages?.hub).toBeNull();
		expect(packages?.nodes).toEqual([
			{ id: "@landing/@tower/packages", kind: "landing", pos: { x: 0, y: 0 } },
			expect.objectContaining({ id: "@tower/packages/a", kind: "tower" }),
		]);
		expect(packages?.clusters.map((c) => c.id)).toEqual(["packages--b"]);
		expect(packages?.paths).toEqual([
			{
				from: "@landing/@tower/packages",
				to: "@tower/packages/a",
				kind: "vine",
			},
			{ from: "@landing/@tower/packages", to: "packages--b", kind: "vine" },
		]);
		const root = file?.spaces[0];
		expect(root?.paths).toEqual([
			{ from: "root", to: "@tower/packages", kind: "vine" },
		]);
	});

	test("annexes stay with their main clearing inside a tower", () => {
		const { file } = world(["x.md", ...many("big", 90), ...many("big/sub", 2)]);
		const big = file?.spaces.find((s) => s.id === "@tower/big");
		expect(big?.clusters.map((c) => c.id)).toEqual([
			"big",
			"big__2",
			"big__3",
			"big--sub",
		]);
		expect(big?.paths).toContainEqual({
			from: "big",
			to: "big__2",
			kind: "trail",
		});
	});

	test("cabn.json always / never / auto / minFiles", () => {
		const paths = [
			"README.md",
			...many("a", 20),
			...many("a/x", 20),
			...many("b", 5),
			...many("b/y", 5),
			...many("c/only", 3), // c → c/only chain
		];
		const planned = (opts: TowerPlanOptions) =>
			planTowers(buildDirTree(walked(paths)), opts).map((t) => t.path);
		expect(planned({})).toEqual(["a"]);
		expect(planned({ never: ["a"] })).toEqual([]);
		expect(planned({ always: ["b"] })).toEqual(["a", "b"]);
		expect(planned({ auto: false, always: ["b"] })).toEqual(["b"]);
		expect(planned({ minFiles: 10 })).toEqual(["a", "b"]);
		// A path anywhere along a merged chain names the node.
		expect(planned({ always: ["c/only"] })).toEqual(["a", "c"]);
		// always and never naming one merged chain by different paths.
		expect(() => planned({ always: ["c"], never: ["c/only"] })).toThrow(
			CabnConfigError,
		);
		const warnings: string[] = [];
		planned({ always: ["nope"], onWarning: (m) => warnings.push(m) });
		expect(warnings).toEqual([
			'cabn.json towers: "nope" is not a folder in this source',
		]);
	});
});

describe("space layouts", () => {
	test("with no towers the root space is world.json's layout", () => {
		for (const name of ["cabn", "safeascent"]) {
			const dir = buildDirTree(walked(fixturePaths(name)));
			const built = buildClusters(buildClusterTree(dir), {
				extraRootPortals: 2,
			});
			const [root] = spaceLayouts([], built.groups, { extraRootPortals: 2 });
			expect(root?.paths).toEqual(built.paths);
			expect(root?.clusters).toEqual(
				built.clusters.map((c) => ({ id: c.id, pos: c.pos })),
			);
		}
	});

	test("a node the layout never placed is an error, not the origin", async () => {
		const { built, towers } = world([
			"a.md",
			...many("lib", 20),
			...many("lib/x", 20),
		]);
		vi.resetModules();
		vi.doMock("../src/layout.js", async (original) => ({
			...(await original<typeof import("../src/layout.js")>()),
			computeLayout: () => new Map(),
		}));
		try {
			const fresh = await import("../src/towers.js");
			expect(() => fresh.spaceLayouts(towers, built.groups)).toThrow(
				/was not laid out/,
			);
		} finally {
			vi.doUnmock("../src/layout.js");
			vi.resetModules();
		}
	});

	test("no towers, no towers.json", () => {
		const { file } = world(["a.md", ...many("src", 40)]);
		expect(file).toBeNull();
	});

	test("buildTowers is planTowers then layoutSpaces", () => {
		const paths = fixturePaths("safeascent");
		const dir = buildDirTree(walked(paths));
		const built = buildClusters(buildClusterTree(dir));
		expect(buildTowers(dir, built.groups)).toEqual(world(paths).file);
	});
});

function memorySource(files: Record<string, string>): FileSource {
	return {
		async *entries() {
			for (const [path, text] of Object.entries(files)) {
				const bytes = new TextEncoder().encode(text);
				yield { path, bytes: bytes.length, read: async () => bytes };
			}
		},
	};
}

describe("convert writes towers.json", () => {
	const files: Record<string, string> = { "README.md": "# hi\n" };
	for (const p of [...many("lib", 20), ...many("lib/core", 15)])
		files[p] = `export const x = "${p}";\n`;
	const base: ConvertOptions = {
		name: "t",
		source: "t",
		now: () => new Date("2026-12-22T00:00:00Z"),
	};

	test("world.json is byte-identical with towers on and off", async () => {
		const on = await convert(memorySource(files), base);
		const off = await convert(memorySource(files), { ...base, towers: "off" });
		expect(on.get("world.json")).toBe(off.get("world.json"));
		expect(off.has(TOWERS_FILENAME)).toBe(false);
		const manifest = JSON.parse(String(on.get("world.json"))) as WorldManifest;
		const towers = parseTowers(
			JSON.parse(String(on.get(TOWERS_FILENAME))),
			manifest,
		);
		expect(towers?.towers.map((t) => t.path)).toEqual(["lib"]);
		expect(towers?.spaces[0]?.label).toBe("t");
	});

	test("cabn.json towers block applies", async () => {
		const withConfig = {
			...files,
			"cabn.json": JSON.stringify({
				cabnConfigVersion: CABN_CONFIG_VERSION,
				towers: { never: ["lib"] },
			}),
		};
		const bundle = await convert(memorySource(withConfig), base);
		expect(bundle.has(TOWERS_FILENAME)).toBe(false);
	});
});
