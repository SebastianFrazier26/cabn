import {
	type Cluster,
	type Monster,
	ROOT_SPACE_ID,
	type Space,
	type SpaceNode,
	type Tower,
	type TowersFile,
	type WorldManifest,
} from "@cabn/world-schema";
import type { TowerStoreys } from "../assetPaths.js";

/**
 * Towers (docs/superpowers/specs/2026-12-22-cabn-towers.md): which space
 * each clearing is in, what one space looks like, and the doors between two
 * spaces. Pure; WorldScene, the map and search read towers.json through it.
 */
export interface TowerSpaces {
	readonly spaces: ReadonlyMap<string, Space>;
	readonly towers: ReadonlyMap<string, Tower>;
	readonly spaceOfCluster: ReadonlyMap<string, string>;
	/** Space id -> the tower spaces standing directly in it, in file order. */
	readonly childTowers: ReadonlyMap<string, readonly string[]>;
}

/** Takes a file parseTowers already accepted. */
export function indexTowerSpaces(file: TowersFile): TowerSpaces {
	const spaces = new Map(file.spaces.map((s) => [s.id, s]));
	const towers = new Map(file.towers.map((t) => [t.id, t]));
	const spaceOfCluster = new Map<string, string>();
	for (const space of file.spaces)
		for (const c of space.clusters) spaceOfCluster.set(c.id, space.id);
	const childTowers = new Map<string, string[]>();
	for (const tower of file.towers) {
		const list = childTowers.get(tower.host) ?? [];
		list.push(tower.id);
		childTowers.set(tower.host, list);
	}
	return { spaces, towers, spaceOfCluster, childTowers };
}

/** A flat world (no towers.json) is one root space holding everything. */
export function spaceOfCluster(
	index: TowerSpaces | null,
	clusterId: string,
): string {
	return index?.spaceOfCluster.get(clusterId) ?? ROOT_SPACE_ID;
}

export function spaceOfPortal(
	index: TowerSpaces | null,
	portal: { readonly clusterId: string },
): string {
	return spaceOfCluster(index, portal.clusterId);
}

/** Root first, ending at `spaceId`. */
export function spaceChain(index: TowerSpaces, spaceId: string): string[] {
	const chain: string[] = [];
	let id: string | null = spaceId;
	while (id !== null) {
		const space = index.spaces.get(id);
		if (!space || chain.includes(id)) break;
		chain.unshift(id);
		id = space.parent;
	}
	return chain;
}

export interface Crumb {
	id: string;
	label: string;
}

export function breadcrumb(index: TowerSpaces, spaceId: string): Crumb[] {
	return spaceChain(index, spaceId).map((id) => ({
		id,
		label: index.spaces.get(id)?.label ?? id,
	}));
}

/** One door through. `exit` leaves `from` for its parent, coming out at `door`; `enter` goes in through `door`. */
export type RouteStep =
	| { kind: "exit"; from: string; to: string; door: string }
	| { kind: "enter"; from: string; to: string; door: string };

/**
 * The doors between two spaces: up to their nearest common space, then
 * down. Empty when they are the same space; null when either is not a space
 * of this world, so a caller can't mistake "no such place" for "already
 * there".
 */
export function route(
	index: TowerSpaces,
	from: string,
	to: string,
): RouteStep[] | null {
	const up = spaceChain(index, from);
	const down = spaceChain(index, to);
	if (up[0] !== ROOT_SPACE_ID || down[0] !== ROOT_SPACE_ID) return null;
	let common = 0;
	while (
		common < up.length &&
		common < down.length &&
		up[common] === down[common]
	)
		common++;
	const steps: RouteStep[] = [];
	for (let i = up.length - 1; i >= common; i--) {
		const space = up[i];
		const parent = up[i - 1];
		if (space === undefined || parent === undefined) break;
		steps.push({ kind: "exit", from: space, to: parent, door: space });
	}
	for (let i = common; i < down.length; i++) {
		const space = down[i];
		const parent = down[i - 1];
		if (space === undefined || parent === undefined) continue;
		steps.push({ kind: "enter", from: parent, to: space, door: space });
	}
	return steps;
}

export interface SpaceView {
	space: Space;
	/** The clusters in this space at their positions here, the hub first (the root keeps world.json's first place). */
	clusters: Cluster[];
	nodes: readonly SpaceNode[];
	paths: Space["paths"];
	/** The centre's id: the hub cluster, or the landing node. */
	centreId: string;
}

/** What WorldScene draws for one space; null for a space the file doesn't have. */
export function spaceView(
	index: TowerSpaces,
	clusters: readonly Cluster[],
	spaceId: string,
): SpaceView | null {
	const space = index.spaces.get(spaceId);
	if (!space) return null;
	const pos = new Map(space.clusters.map((c) => [c.id, c.pos]));
	const placed: Cluster[] = [];
	for (const cluster of clusters) {
		const at = pos.get(cluster.id);
		if (at) placed.push({ ...cluster, pos: at });
	}
	const hub = space.hub;
	if (hub !== null) {
		// -1 (a hub missing from `clusters`) would splice off the last one.
		const i = placed.findIndex((c) => c.id === hub);
		if (i > 0) {
			const [hubCluster] = placed.splice(i, 1);
			if (hubCluster) placed.unshift(hubCluster);
		}
	}
	const landing = space.nodes.find((n) => n.kind === "landing");
	return {
		space,
		clusters: placed,
		nodes: space.nodes,
		paths: space.paths,
		centreId: hub ?? landing?.id ?? placed[0]?.id ?? space.id,
	};
}

/** The tower that `inner` sits in, as seen from `space` (an ancestor of it): its door there. Null when `inner` is not below `space`. */
export function doorTo(
	index: TowerSpaces,
	space: string,
	inner: string,
): string | null {
	const chain = spaceChain(index, inner);
	const at = chain.indexOf(space);
	return at >= 0 ? (chain[at + 1] ?? null) : null;
}

export interface PlacedRoad {
	space: string;
	from: string;
	to: string;
}

/**
 * Where a world.json road between two clusters shows. Within one space it is
 * itself; a road into a tower runs from its outer end to that tower's door
 * in the outer end's space (where a path monster on it stands). Null for a
 * road between two spaces neither of which holds the other (none in a
 * converter-built world).
 */
export function placeRoad(
	index: TowerSpaces | null,
	from: string,
	to: string,
): PlacedRoad | null {
	const a = spaceOfCluster(index, from);
	const b = spaceOfCluster(index, to);
	if (a === b || !index) return { space: a, from, to };
	const intoB = doorTo(index, a, b);
	if (intoB) return { space: a, from, to: intoB };
	const intoA = doorTo(index, b, a);
	if (intoA) return { space: b, from: intoA, to };
	return null;
}

export interface InsideTotals {
	files: number;
	clusters: number;
	monsters: number;
}

/** Per tower, what is inside it, nested towers included: the map's badge and monster pip. */
export function insideTotals(
	index: TowerSpaces,
	portals: readonly { readonly id: string; readonly clusterId: string }[],
	monsters: readonly Pick<Monster, "portalId" | "pathId">[],
): Map<string, InsideTotals> {
	const totals = new Map<string, InsideTotals>();
	for (const id of index.towers.keys())
		totals.set(id, { files: 0, clusters: 0, monsters: 0 });
	const towersHolding = (spaceId: string): string[] =>
		spaceChain(index, spaceId).filter((id) => id !== ROOT_SPACE_ID);
	const add = (spaceId: string, key: keyof InsideTotals) => {
		for (const tower of towersHolding(spaceId)) {
			const t = totals.get(tower);
			if (t) t[key]++;
		}
	};
	for (const space of index.spaceOfCluster.values()) add(space, "clusters");
	const clusterOfPortal = new Map<string, string>();
	for (const portal of portals) {
		clusterOfPortal.set(portal.id, portal.clusterId);
		add(spaceOfCluster(index, portal.clusterId), "files");
	}
	for (const monster of monsters) {
		if (monster.portalId !== undefined) {
			const cluster = clusterOfPortal.get(monster.portalId);
			if (cluster !== undefined)
				add(spaceOfCluster(index, cluster), "monsters");
		} else if (monster.pathId !== undefined) {
			const [from, to] = monster.pathId.split("::");
			if (from === undefined || to === undefined) continue;
			const road = placeRoad(index, from, to);
			if (road) add(road.space, "monsters");
		}
	}
	return totals;
}

/** Folder size -> storeys: the map badge gives the exact count, the silhouette only small, mid or big. */
export function towerStoreysFor(fileCount: number): TowerStoreys {
	if (fileCount < 100) return 2;
	if (fileCount < 300) return 3;
	return 4;
}

/**
 * A tower's plot and a space's landing join the space's clearings as
 * file-less clusters, so the scene's roads, clearings, arch budgets and map
 * take them like any other; this chunk value marks them (no file to fetch).
 */
export const SPACE_NODE_CHUNK = "";

export function isSpaceNode(cluster: Pick<Cluster, "chunk">): boolean {
	return cluster.chunk === SPACE_NODE_CHUNK;
}

export interface SpaceManifest {
	/** The world as one space shows it: its clusters at their positions here (centre first), plots and landing as file-less clusters, roads into towers ending at their doors. */
	manifest: WorldManifest;
	/** Plot cluster id -> its tower. */
	plots: ReadonlyMap<string, Tower>;
	/** The landing's cluster id in a tower space with no hub of its own; null otherwise. */
	landingId: string | null;
}

/** Null for a space the file doesn't have. */
export function spaceManifest(
	world: WorldManifest,
	index: TowerSpaces,
	spaceId: string,
): SpaceManifest | null {
	const view = spaceView(index, world.clusters, spaceId);
	if (!view) return null;
	const node = (n: SpaceNode): Cluster => {
		const tower = n.kind === "tower" ? index.towers.get(n.id) : undefined;
		return {
			id: n.id,
			path: tower?.path ?? view.space.path,
			label: tower?.label ?? "",
			pos: n.pos,
			biome: "meadow",
			portalIds: [],
			chunk: SPACE_NODE_CHUNK,
		};
	};
	const landing = view.nodes.find((n) => n.kind === "landing");
	const plots = new Map<string, Tower>();
	for (const n of view.nodes) {
		const tower = n.kind === "tower" ? index.towers.get(n.id) : undefined;
		if (tower) plots.set(n.id, tower);
	}
	const clusters = [
		...(landing ? [node(landing)] : []),
		...view.clusters,
		...view.nodes.filter((n) => n.kind === "tower").map(node),
	];
	const here = new Set(view.clusters.map((c) => c.id));
	const portals = world.portals.filter((p) => here.has(p.clusterId));
	const portalIds = new Set(portals.map((p) => p.id));
	const monsters: Monster[] = [];
	for (const m of world.monsters) {
		if (m.portalId !== undefined) {
			if (portalIds.has(m.portalId)) monsters.push(m);
			continue;
		}
		const [from, to] = m.pathId?.split("::") ?? [];
		if (from === undefined || to === undefined) continue;
		const road = placeRoad(index, from, to);
		if (road?.space === spaceId)
			monsters.push({ ...m, pathId: `${road.from}::${road.to}` });
	}
	return {
		manifest: {
			...world,
			clusters,
			paths: view.paths.map((p) => ({ from: p.from, to: p.to, kind: p.kind })),
			portals,
			monsters,
		},
		plots,
		landingId: landing?.id ?? null,
	};
}

/** The space a portal's file is in, from the whole world's manifest; null for a portal the world doesn't have. */
export function spaceOfPortalId(
	index: TowerSpaces,
	world: Pick<WorldManifest, "portals">,
	portalId: string,
): string | null {
	const portal = world.portals.find((p) => p.id === portalId);
	return portal ? spaceOfPortal(index, portal) : null;
}
