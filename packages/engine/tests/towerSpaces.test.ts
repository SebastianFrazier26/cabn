import { readFileSync } from "node:fs";
import {
	buildClusters,
	buildClusterTree,
	buildDirTree,
	buildTowers,
	HERO_ROOT_MIN_RING_RADIUS_PX,
} from "@cabn/converter/browser";
import {
	CABN_VERSION,
	parseTowers,
	ROOT_SPACE_ID,
	type WorldLayerManifest,
	type WorldManifest,
	worldLayerIssues,
} from "@cabn/world-schema";
import { describe, expect, it } from "vitest";
import type { ThroughRoad } from "../src/systems/portalRing.js";
import {
	breadcrumb,
	doorTo,
	indexTowerSpaces,
	insideTotals,
	isSpaceNode,
	layerForSpace,
	placeRoad,
	route,
	SPACE_NODE_CHUNK,
	spaceManifest,
	spaceOfCluster,
	spaceOfPortalId,
	spacePathLabel,
	spaceView,
	towerContents,
	towerStoreysFor,
	towerTree,
} from "../src/systems/towerSpaces.js";
import {
	type ArchCluster,
	layoutWorldArches,
} from "../src/systems/worldArches.js";

const SIZES = { archSlotPx: 192, pathGatePx: 96, minRadiusPx: 180 };

interface WorldFiles {
	sites: { id: string; hero: boolean }[];
	files: string[];
}

/** The converter's real pipeline over a published world's file list, towers included. */
function world(name: string) {
	const fixture = JSON.parse(
		readFileSync(
			new URL(`./fixtures/${name}-world-files.json`, import.meta.url),
			"utf8",
		),
	) as WorldFiles;
	const hero = fixture.sites.find((s) => s.hero)?.id ?? null;
	const sizing = {
		extraRootPortals: fixture.sites.length,
		...(hero ? { rootMinRingRadius: HERO_ROOT_MIN_RING_RADIUS_PX } : {}),
	};
	const dir = buildDirTree(fixture.files.map((path) => ({ path, bytes: 0 })));
	const { clusters, paths, groups } = buildClusters(
		buildClusterTree(dir),
		sizing,
	);
	const root = clusters[0];
	if (root)
		root.portalIds = [...fixture.sites.map((s) => s.id), ...root.portalIds];
	const portals = clusters.flatMap((c) =>
		c.portalIds.map((id) => ({ id, clusterId: c.id })),
	);
	const file = parseTowers(buildTowers(dir, groups, sizing), { clusters });
	if (!file) throw new Error(`${name}: towers.json did not parse`);
	return {
		clusters,
		paths,
		portals,
		hero,
		file,
		index: indexTowerSpaces(file),
	};
}

const cabn = world("cabn");

describe("cabn's spaces", () => {
	const { index, clusters } = cabn;

	it("puts every clearing in one space and draws each space hub first", () => {
		expect(index.spaceOfCluster.size).toBe(clusters.length);
		const root = spaceView(index, clusters, ROOT_SPACE_ID);
		expect(root?.clusters[0]?.id).toBe("root");
		expect(root?.centreId).toBe("root");
		const engineSrc = spaceView(index, clusters, "@tower/packages/engine/src");
		expect(engineSrc?.centreId).toBe("packages--engine--src");
		expect(engineSrc?.clusters[0]?.pos).toEqual({ x: 0, y: 0 });
		const packages = spaceView(index, clusters, "@tower/packages");
		expect(packages?.centreId).toBe("@landing/@tower/packages");
		expect(spaceView(index, clusters, "@tower/nope")).toBeNull();
	});

	it("names the way in", () => {
		expect(
			breadcrumb(index, "@tower/packages/engine/src/systems").map(
				(c) => c.label,
			),
		).toEqual(["root", "packages", "engine", "src", "systems"]);
		expect(spaceOfCluster(index, "packages--engine--src--systems")).toBe(
			"@tower/packages/engine/src/systems",
		);
		expect(spaceOfCluster(null, "anything")).toBe(ROOT_SPACE_ID);
	});

	it("routes up to the common space, then down", () => {
		expect(route(index, ROOT_SPACE_ID, ROOT_SPACE_ID)).toEqual([]);
		expect(
			route(index, ROOT_SPACE_ID, "@tower/packages/engine/src")?.map(
				(s) => `${s.kind} ${s.door}`,
			),
		).toEqual([
			"enter @tower/packages",
			"enter @tower/packages/engine",
			"enter @tower/packages/engine/src",
		]);
		expect(
			route(
				index,
				"@tower/packages/engine/src/systems",
				"@tower/packages/cli/tests",
			)?.map((s) => `${s.kind} ${s.from} -> ${s.to}`),
		).toEqual([
			"exit @tower/packages/engine/src/systems -> @tower/packages/engine/src",
			"exit @tower/packages/engine/src -> @tower/packages/engine",
			"exit @tower/packages/engine -> @tower/packages",
			"enter @tower/packages -> @tower/packages/cli",
			"enter @tower/packages/cli -> @tower/packages/cli/tests",
		]);
	});

	it("returns null for a route to or from a space the world doesn't have", () => {
		expect(route(index, ROOT_SPACE_ID, "@tower/nope")).toBeNull();
		expect(route(index, "@tower/nope", ROOT_SPACE_ID)).toBeNull();
		expect(route(index, "@tower/nope", "@tower/nope")).toBeNull();
	});

	it("finds the door into a space from any space above it", () => {
		expect(doorTo(index, ROOT_SPACE_ID, "@tower/packages/engine/src")).toBe(
			"@tower/packages",
		);
		expect(doorTo(index, "@tower/packages", "@tower/packages/engine/src")).toBe(
			"@tower/packages/engine",
		);
		expect(doorTo(index, "@tower/packages", "@tower/packages")).toBeNull();
		expect(doorTo(index, "@tower/apps", "@tower/packages/engine")).toBeNull();
		expect(doorTo(index, ROOT_SPACE_ID, "@tower/nope")).toBeNull();
	});

	it("keeps every cluster when the hub is not among those passed", () => {
		const view = spaceView(
			index,
			clusters.filter((c) => c.id !== "packages--engine--src"),
			"@tower/packages/engine/src",
		);
		const inSpace = index.spaces
			.get("@tower/packages/engine/src")
			?.clusters.filter((c) => c.id !== "packages--engine--src")
			.map((c) => c.id)
			.sort();
		expect(view?.clusters.map((c) => c.id).sort()).toEqual(inSpace);
		expect(view?.centreId).toBe("packages--engine--src");
	});

	it("moves a road into a tower to that tower's door", () => {
		expect(placeRoad(cabn.index, "root", "packages--engine")).toEqual({
			space: ROOT_SPACE_ID,
			from: "root",
			to: "@tower/packages",
		});
		expect(
			placeRoad(cabn.index, "packages--engine", "packages--engine--src"),
		).toEqual({
			space: "@tower/packages/engine",
			from: "packages--engine",
			to: "@tower/packages/engine/src",
		});
		expect(placeRoad(null, "a", "b")).toEqual({
			space: ROOT_SPACE_ID,
			from: "a",
			to: "b",
		});
		// Every world road lands somewhere.
		for (const p of cabn.paths)
			expect(placeRoad(cabn.index, p.from, p.to)).not.toBeNull();
	});

	it("totals what is inside each tower, nested towers included", () => {
		const totals = insideTotals(index, cabn.portals, [
			{ portalId: "packages/engine/src/systems/archVariant.ts" },
			{ portalId: "README.md" },
			{ pathId: "root::packages--engine" },
			{ pathId: "packages--engine::packages--engine--src" },
		]);
		for (const tower of cabn.file.towers)
			expect(totals.get(tower.id)?.files).toBe(tower.fileCount);
		// The arch's monster counts all the way in; the road into packages stands
		// in the root, at packages' door; the road into engine/src in engine.
		expect(totals.get("@tower/packages")?.monsters).toBe(2);
		expect(totals.get("@tower/packages/engine")?.monsters).toBe(2);
		expect(totals.get("@tower/packages/engine/src")?.monsters).toBe(1);
		expect(totals.get("@tower/packages/engine/src/systems")?.monsters).toBe(1);
		expect(totals.get("@tower/apps")?.monsters).toBe(0);
	});
});

describe.each(["cabn", "safeascent"])("the %s world's spaces", (name) => {
	const w = name === "cabn" ? cabn : world(name);

	it("lay every space's arches inside their budgets and clear of other clearings and doors", () => {
		for (const space of w.file.spaces) {
			const view = spaceView(w.index, w.clusters, space.id);
			if (!view) throw new Error(space.id);
			const nodes: ArchCluster[] = view.nodes.map((n) => ({
				id: n.id,
				pos: n.pos,
				portalIds: [],
			}));
			const archClusters: ArchCluster[] =
				view.space.hub === null
					? [...nodes, ...view.clusters]
					: [...view.clusters, ...nodes];
			const byId = new Map(archClusters.map((c) => [c.id, c.pos]));
			const road = (p: { from: string; to: string }): ThroughRoad | null => {
				const from = byId.get(p.from);
				const to = byId.get(p.to);
				return from && to ? { from, to } : null;
			};
			const arches = layoutWorldArches({
				clusters: archClusters,
				ringPaths: (id) =>
					view.paths.filter((p) => p.from === id || p.to === id),
				throughRoads: (id) =>
					view.paths
						.filter((p) => p.from !== id && p.to !== id)
						.map(road)
						.filter((r): r is ThroughRoad => r !== null),
				heroPortalId: space.id === ROOT_SPACE_ID ? w.hero : null,
				variantOf: () => "generic",
				sizes: SIZES,
			});
			const points: { x: number; y: number; owner: string }[] = [];
			for (const c of view.clusters) {
				const laid = arches.get(c.id);
				expect(laid, `${space.id} ${c.id}`).toBeDefined();
				if (!laid) continue;
				expect(laid.positions.size).toBe(laid.portalIds.length);
				expect(laid.web.radius).toBeLessThanOrEqual(laid.budget);
				for (const p of laid.positions.values())
					points.push({ x: p.x, y: p.y, owner: c.id });
			}
			for (let i = 0; i < points.length; i++)
				for (let j = i + 1; j < points.length; j++) {
					const p = points[i];
					const q = points[j];
					if (!p || !q || p.owner === q.owner) continue;
					expect(
						Math.hypot(p.x - q.x, p.y - q.y),
						`${space.id}: ${p.owner} / ${q.owner}`,
					).toBeGreaterThanOrEqual(SIZES.archSlotPx);
				}
			for (const n of view.nodes)
				for (const p of points)
					expect(
						Math.hypot(p.x - n.pos.x, p.y - n.pos.y),
						`${space.id}: ${p.owner} near ${n.id}`,
					).toBeGreaterThanOrEqual(SIZES.archSlotPx);
		}
	});
});

describe("towerStoreysFor", () => {
	it("draws small folders two storeys, mid three, big four", () => {
		expect([30, 99, 100, 299, 300, 640].map(towerStoreysFor)).toEqual([
			2, 2, 3, 3, 4, 4,
		]);
	});
});

/** cabn's world as a WorldManifest: every file a plain portal, one arch monster and two road monsters. */
function worldManifest(): WorldManifest {
	return {
		cabnVersion: CABN_VERSION,
		meta: {
			name: "cabn",
			source: "cabn",
			generatedAt: "2026-12-22T00:00:00.000Z",
			fileCount: cabn.portals.length,
			totalBytes: 0,
			truncated: false,
			skippedFiles: 0,
		},
		clusters: cabn.clusters,
		paths: cabn.paths,
		portals: cabn.portals.map((p) => ({
			id: p.id,
			clusterId: p.clusterId,
			file: {
				path: p.id,
				name: p.id,
				kind: "unknown",
				bytes: 0,
				binary: false,
			},
			preview: { lines: [], truncated: false },
			spawns: [],
		})),
		monsters: [
			{
				id: "m-arch",
				portalId: "packages/engine/src/systems/archVariant.ts",
				species: "ghost",
				error: { code: "LINT", rule: "r", message: "m" },
				tier: 0,
			},
			{
				id: "m-road-in",
				pathId: "root::packages--engine",
				species: "ouroboros",
				error: { code: "LINT", rule: "r", message: "m" },
				tier: 0,
			},
			{
				id: "m-road-deep",
				pathId: "packages--engine::packages--engine--src",
				species: "ouroboros",
				error: { code: "LINT", rule: "r", message: "m" },
				tier: 0,
			},
		],
		allowedEmbedOrigins: [],
	} as WorldManifest;
}

describe("spaceManifest", () => {
	const world = worldManifest();

	it("shows the root with its own clearings first and a plot per tower standing in it", () => {
		const root = spaceManifest(world, cabn.index, ROOT_SPACE_ID);
		expect(root?.manifest.clusters[0]?.id).toBe("root");
		expect([...(root?.plots.keys() ?? [])]).toEqual([
			"@tower/apps",
			"@tower/packages",
			"@tower/tools",
		]);
		const plot = root?.manifest.clusters.find(
			(c) => c.id === "@tower/packages",
		);
		expect(plot && isSpaceNode(plot)).toBe(true);
		expect(plot?.chunk).toBe(SPACE_NODE_CHUNK);
		expect(plot?.label).toBe("packages");
		expect(root?.landingId).toBeNull();
		// The road into packages ends at its door, and so does its monster.
		expect(root?.manifest.monsters.map((m) => [m.id, m.pathId])).toEqual([
			["m-road-in", "root::@tower/packages"],
		]);
	});

	it("puts a file-less tower's landing first and keeps every portal in exactly one space", () => {
		const packages = spaceManifest(world, cabn.index, "@tower/packages");
		expect(packages?.landingId).toBe("@landing/@tower/packages");
		expect(packages?.manifest.clusters[0]?.id).toBe("@landing/@tower/packages");
		const seen = new Map<string, string>();
		for (const space of cabn.file.spaces) {
			const view = spaceManifest(world, cabn.index, space.id);
			for (const p of view?.manifest.portals ?? []) {
				expect(seen.has(p.id)).toBe(false);
				seen.set(p.id, space.id);
				expect(view?.manifest.clusters.some((c) => c.id === p.clusterId)).toBe(
					true,
				);
			}
		}
		expect(seen.size).toBe(world.portals.length);
		expect(
			spaceOfPortalId(
				cabn.index,
				world,
				"packages/engine/src/systems/archVariant.ts",
			),
		).toBe("@tower/packages/engine/src/systems");
		expect(spaceOfPortalId(cabn.index, world, "nope")).toBeNull();
	});

	it("keeps each monster in the space its arch or road shows in", () => {
		const systems = spaceManifest(
			world,
			cabn.index,
			"@tower/packages/engine/src/systems",
		);
		expect(systems?.manifest.monsters.map((m) => m.id)).toEqual(["m-arch"]);
		const engine = spaceManifest(world, cabn.index, "@tower/packages/engine");
		expect(engine?.manifest.monsters.map((m) => m.pathId)).toEqual([
			"packages--engine::@tower/packages/engine/src",
		]);
		// The view's roads all join clusters the view has.
		const ids = new Set(engine?.manifest.clusters.map((c) => c.id));
		for (const p of engine?.manifest.paths ?? []) {
			expect(ids.has(p.from) && ids.has(p.to)).toBe(true);
		}
		expect(spaceManifest(world, cabn.index, "@tower/nope")).toBeNull();
	});
});

describe("towerTree and towerContents", () => {
	const world = worldManifest();

	it("lists every space root first with its clearings, and where each file is", () => {
		const tree = towerTree(cabn.index, world);
		expect(tree.spaces[0]?.id).toBe(ROOT_SPACE_ID);
		expect(tree.spaces[0]?.fileCount).toBe(world.portals.length);
		expect(tree.spaces.map((s) => s.id)).toEqual(
			cabn.file.spaces.map((s) => s.id),
		);
		const engine = tree.spaces.find((s) => s.id === "@tower/packages/engine");
		expect(engine?.depth).toBe(2);
		expect(engine?.parent).toBe("@tower/packages");
		expect(engine?.clearings[0]?.id).toBe("packages--engine");
		expect(engine?.clearings[0]?.firstPortalId).not.toBeNull();
		// Named by folder relative to the tower's own, so two "tests" read apart.
		expect(engine?.clearings[0]?.label).toBe("./");
		expect(engine?.clearings.map((c) => c.label)).toContain(
			"third-party-licenses/",
		);
		expect(
			tree.portalSpace.get("packages/engine/src/systems/archVariant.ts"),
		).toBe("@tower/packages/engine/src/systems");
		expect(spacePathLabel(tree, "@tower/packages/engine/src/systems")).toBe(
			"packages ▸ engine ▸ src ▸ systems",
		);
		expect(spacePathLabel(tree, ROOT_SPACE_ID)).toBe("");
	});

	it("counts portals and monsters into every tower they are inside", () => {
		const contents = towerContents(cabn.index, world);
		const packages = contents.get("@tower/packages");
		expect(packages?.portalIds.length).toBe(
			cabn.file.towers.find((t) => t.id === "@tower/packages")?.fileCount,
		);
		// The arch monster deep inside and the road monster into engine/src
		// (which shows inside engine) count for packages; the road into
		// packages stands outside it.
		expect(packages?.monsterIds.sort()).toEqual(["m-arch", "m-road-deep"]);
		expect(contents.get("@tower/packages/engine/src")?.monsterIds).toEqual([
			"m-arch",
		]);
		expect(contents.get("@tower/apps")?.monsterIds).toEqual([]);
	});
});

describe("layerForSpace", () => {
	const world = worldManifest();
	const portal = (id: string, clusterId: string) => ({
		id,
		clusterId,
		file: {
			path: id,
			name: id,
			kind: "unknown" as const,
			bytes: 0,
			binary: false,
		},
		preview: { lines: [], truncated: false },
		spawns: [],
	});
	const monster = (id: string, at: { portalId?: string; pathId?: string }) => ({
		id,
		...at,
		species: "ghost" as const,
		error: { code: "LINT" as const, rule: "r", message: "m" },
		tier: 0,
	});
	const cluster = (id: string, path: string) => ({
		id,
		path,
		label: id,
		pos: { x: 99999, y: 99999 },
		biome: "meadow" as const,
		portalIds: [`${path}/x.md`],
		chunk: `chunks/${id}.json`,
	});
	const layer = {
		layerVersion: 1,
		baseGeneratedAt: world.meta.generatedAt,
		generatedAt: world.meta.generatedAt,
		stats: { fileCount: 2, totalBytes: 0, truncated: false, skippedFiles: 0 },
		clusters: [
			cluster("hidden-engine", "packages/engine/.notes"),
			cluster("hidden-root", ".github"),
		],
		paths: [
			{ from: "packages--engine", to: "hidden-engine", kind: "vine" as const },
			{ from: "root", to: "hidden-root", kind: "vine" as const },
		],
		portals: [
			portal("packages/engine/.notes/x.md", "hidden-engine"),
			portal(".github/x.md", "hidden-root"),
		],
		monsters: [
			monster("on-engine-file", { portalId: "packages/engine/.notes/x.md" }),
			monster("on-root-road", { pathId: "root::hidden-root" }),
		],
		extendedMonsters: [],
		signs: [],
		textSha256: {
			"packages/engine/.notes/x.md": "0".repeat(64),
			".github/x.md": "1".repeat(64),
		},
		spaces: [
			{
				id: "hidden-engine",
				space: "@tower/packages/engine",
				pos: { x: 700, y: 0 },
			},
			{ id: "hidden-root", space: ROOT_SPACE_ID, pos: { x: -700, y: 0 } },
		],
	} as unknown as WorldLayerManifest;

	it("keeps only what hangs off the space, at its positions there, and still fits the space's view", () => {
		const view = spaceManifest(world, cabn.index, "@tower/packages/engine");
		if (!view) throw new Error("no view");
		const here = layerForSpace(layer, view.manifest, "@tower/packages/engine");
		expect(here?.clusters.map((c) => [c.id, c.pos])).toEqual([
			["hidden-engine", { x: 700, y: 0 }],
		]);
		expect(here?.paths.map((p) => p.to)).toEqual(["hidden-engine"]);
		expect(here?.monsters.map((m) => m.id)).toEqual(["on-engine-file"]);
		expect(Object.keys(here?.textSha256 ?? {})).toEqual([
			"packages/engine/.notes/x.md",
		]);
		expect(here && worldLayerIssues(view.manifest, here)).toEqual([]);
		// The full layer doesn't fit the space (its root road dangles there).
		expect(worldLayerIssues(view.manifest, layer).length).toBeGreaterThan(0);
	});

	it("hangs a hidden folder off a file-less tower's landing inside it, road and road monster included", () => {
		const view = spaceManifest(world, cabn.index, "@tower/packages");
		if (!view) throw new Error("no view");
		// packages has no files: in the flat world its hidden folder hangs off the root.
		const hidden = cluster("hidden-packages", "packages/.config");
		const withRoad = {
			...layer,
			clusters: [...layer.clusters, hidden],
			paths: [
				...layer.paths,
				{ from: "root", to: "hidden-packages", kind: "vine" as const },
			],
			portals: [
				...layer.portals,
				portal("packages/.config/x.md", "hidden-packages"),
			],
			monsters: [
				...layer.monsters,
				monster("on-packages-road", { pathId: "root::hidden-packages" }),
			],
			spaces: [
				...(layer.spaces ?? []),
				{
					id: "hidden-packages",
					space: "@tower/packages",
					pos: { x: 500, y: 500 },
					parent: "@landing/@tower/packages",
				},
			],
		} as WorldLayerManifest;
		const here = layerForSpace(withRoad, view.manifest, "@tower/packages");
		expect(here?.clusters.map((c) => c.id)).toEqual(["hidden-packages"]);
		expect(here?.paths).toEqual([
			{ from: "@landing/@tower/packages", to: "hidden-packages", kind: "vine" },
		]);
		expect(here?.monsters.map((m) => m.pathId)).toEqual([
			"@landing/@tower/packages::hidden-packages",
		]);
		expect(here && worldLayerIssues(view.manifest, here)).toEqual([]);
	});

	it("is null for a layer computed for the flat layout", () => {
		const view = spaceManifest(world, cabn.index, ROOT_SPACE_ID);
		if (!view) throw new Error("no view");
		const { spaces: _spaces, ...flat } = layer;
		expect(layerForSpace(flat, view.manifest, ROOT_SPACE_ID)).toBeNull();
	});
});
