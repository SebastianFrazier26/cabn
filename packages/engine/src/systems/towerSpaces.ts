import {
	type Cluster,
	type Monster,
	ROOT_SPACE_ID,
	type Space,
	type SpaceNode,
	type Tower,
	type TowersFile,
	type WorldLayerManifest,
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

export interface TowerTreeClearing {
	id: string;
	label: string;
	fileCount: number;
	/** Where choosing it walks to; null for a clearing with no files of its own. */
	firstPortalId: string | null;
}

export interface TowerTreeSpace {
	id: string;
	label: string;
	parent: string | null;
	depth: number;
	/** Files anywhere inside, nested towers included (the whole world for the root). */
	fileCount: number;
	clearings: TowerTreeClearing[];
}

/** Every space with its clearings, for the map's folder list, the spyglass at a door and the orb's "in" badge. */
export interface TowerTree {
	/** Root first, then every tower in pre-order (towers.json order). */
	spaces: TowerTreeSpace[];
	/** Portal id -> the space its file is in. */
	portalSpace: ReadonlyMap<string, string>;
}

export function towerTree(
	index: TowerSpaces,
	world: Pick<WorldManifest, "clusters" | "portals">,
): TowerTree {
	const portalSpace = new Map<string, string>();
	const totals = insideTotals(index, world.portals, []);
	const clusterById = new Map(world.clusters.map((c) => [c.id, c]));
	const spaces: TowerTreeSpace[] = [];
	for (const space of index.spaces.values()) {
		const clearings: TowerTreeClearing[] = [];
		for (const { id } of space.clusters) {
			const cluster = clusterById.get(id);
			if (!cluster) continue;
			clearings.push({
				id,
				label: clearingLabel(cluster, space.path),
				fileCount: cluster.portalIds.length,
				firstPortalId: cluster.portalIds[0] ?? null,
			});
		}
		spaces.push({
			id: space.id,
			label: space.label,
			parent: space.parent,
			depth: spaceChain(index, space.id).length - 1,
			fileCount:
				space.id === ROOT_SPACE_ID
					? world.portals.length
					: (totals.get(space.id)?.files ?? 0),
			clearings,
		});
	}
	for (const portal of world.portals)
		portalSpace.set(portal.id, spaceOfCluster(index, portal.clusterId));
	return { spaces, portalSpace };
}

/** "packages ▸ engine": the towers a space is in, root left out; "" for the root. */
export function spacePathLabel(
	tree: Pick<TowerTree, "spaces">,
	spaceId: string,
): string {
	const byId = new Map(tree.spaces.map((s) => [s.id, s]));
	const labels: string[] = [];
	let id: string | null = spaceId;
	const seen = new Set<string>();
	while (id !== null && id !== ROOT_SPACE_ID && !seen.has(id)) {
		seen.add(id);
		const space = byId.get(id);
		if (!space) break;
		labels.unshift(space.label);
		id = space.parent;
	}
	return labels.join(" ▸ ");
}

export interface TowerContents {
	/** Every portal inside, nested towers included. */
	portalIds: string[];
	/** Every monster inside: on an arch inside, or on a road that shows inside. */
	monsterIds: string[];
}

/** Per tower, what its map marker counts: the portals for the timeline ring, the monsters for the pip. */
export function towerContents(
	index: TowerSpaces,
	world: Pick<WorldManifest, "portals" | "monsters">,
): Map<string, TowerContents> {
	const out = new Map<string, TowerContents>();
	for (const id of index.towers.keys())
		out.set(id, { portalIds: [], monsterIds: [] });
	const holding = (spaceId: string) =>
		spaceChain(index, spaceId).filter((id) => id !== ROOT_SPACE_ID);
	const clusterOfPortal = new Map<string, string>();
	for (const portal of world.portals) {
		clusterOfPortal.set(portal.id, portal.clusterId);
		for (const t of holding(spaceOfCluster(index, portal.clusterId)))
			out.get(t)?.portalIds.push(portal.id);
	}
	for (const m of world.monsters) {
		let space: string | null = null;
		if (m.portalId !== undefined) {
			const cluster = clusterOfPortal.get(m.portalId);
			space = cluster !== undefined ? spaceOfCluster(index, cluster) : null;
		} else {
			const [from, to] = m.pathId?.split("::") ?? [];
			if (from !== undefined && to !== undefined)
				space = placeRoad(index, from, to)?.space ?? null;
		}
		if (space === null) continue;
		for (const t of holding(space)) out.get(t)?.monsterIds.push(m.id);
	}
	return out;
}

/**
 * A clearing as the folder list names it: its folder relative to the
 * space's, so two "scripts" in one tower read apart; "./" for the space's own
 * folder. Annexes keep their "(2)".
 */
function clearingLabel(
	cluster: Pick<Cluster, "path" | "label" | "annexOf">,
	spacePath: string,
): string {
	const base = spacePath === "." ? "" : `${spacePath}/`;
	const rel =
		cluster.path === spacePath
			? "./"
			: cluster.path.startsWith(base)
				? `${cluster.path.slice(base.length)}/`
				: `${cluster.path}/`;
	const annex = cluster.annexOf
		? / \(\d+\)$/.exec(cluster.label)?.[0]
		: undefined;
	return annex ? `${rel}${annex}` : rel;
}

/**
 * The part of a world layer one space shows: the layer clusters whose
 * nearest visible ancestor is in it, at their positions in this space's
 * layout (the layer's `spaces`), and everything of the layer hanging off
 * them. Null for a layer computed without spaces: it fits only the flat
 * world.json layout.
 */
export function layerForSpace(
	layer: WorldLayerManifest,
	view: Pick<WorldManifest, "clusters" | "portals">,
	spaceId: string,
): WorldLayerManifest | null {
	if (!layer.spaces) return null;
	const pos = new Map<string, { x: number; y: number }>();
	for (const s of layer.spaces) if (s.space === spaceId) pos.set(s.id, s.pos);
	const clusters = layer.clusters.flatMap((c) => {
		const at = pos.get(c.id);
		return at ? [{ ...c, pos: at }] : [];
	});
	const kept = new Set(clusters.map((c) => c.id));
	const known = new Set([...view.clusters.map((c) => c.id), ...kept]);
	// A hidden folder under a tower with no files of its own hangs off the
	// tower's centre here, not its flat-world parent outside the tower.
	const reparent = new Map<string, string>();
	for (const s of layer.spaces)
		if (s.space === spaceId && s.parent !== undefined)
			reparent.set(s.id, s.parent);
	const renamed = new Map<string, string>();
	const paths = layer.paths
		.map((p) => {
			const parent = reparent.get(p.to);
			if (parent === undefined || kept.has(p.from)) return p;
			renamed.set(`${p.from}::${p.to}`, `${parent}::${p.to}`);
			return { ...p, from: parent };
		})
		.filter(
			(p) =>
				known.has(p.from) &&
				known.has(p.to) &&
				(kept.has(p.from) || kept.has(p.to)),
		);
	const pathIds = new Set(paths.map((p) => `${p.from}::${p.to}`));
	const portals = layer.portals.filter((p) => kept.has(p.clusterId));
	const portalIds = new Set(portals.map((p) => p.id));
	const allPortals = new Set([...view.portals.map((p) => p.id), ...portalIds]);
	const moved = <M extends { pathId?: string }>(m: M): M => {
		const to = m.pathId !== undefined ? renamed.get(m.pathId) : undefined;
		return to !== undefined ? { ...m, pathId: to } : m;
	};
	const onLayer = (m: { portalId?: string; pathId?: string }) =>
		(m.portalId !== undefined && portalIds.has(m.portalId)) ||
		(m.pathId !== undefined && pathIds.has(m.pathId));
	return {
		...layer,
		clusters,
		paths,
		portals,
		monsters: layer.monsters.map(moved).filter(onLayer),
		extendedMonsters: layer.extendedMonsters.map(moved).filter(onLayer),
		signs: layer.signs.filter((s) =>
			s.anchor.kind === "portal"
				? allPortals.has(s.anchor.id)
				: known.has(s.anchor.id),
		),
		textSha256: Object.fromEntries(
			Object.entries(layer.textSha256).filter(([path]) => portalIds.has(path)),
		),
		spaces: layer.spaces.filter((s) => kept.has(s.id)),
	};
}
