import { readFileSync } from "node:fs";
import {
	buildClusters,
	buildClusterTree,
	buildDirTree,
	buildTowers,
	HERO_ROOT_MIN_RING_RADIUS_PX,
} from "@cabn/converter/browser";
import { parseTowers, ROOT_SPACE_ID } from "@cabn/world-schema";
import { describe, expect, it } from "vitest";
import type { ThroughRoad } from "../src/systems/portalRing.js";
import {
	breadcrumb,
	doorTo,
	indexTowerSpaces,
	insideTotals,
	placeRoad,
	route,
	spaceOfCluster,
	spaceView,
	towerStoreysFor,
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
