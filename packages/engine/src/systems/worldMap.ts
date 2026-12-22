import type { Position, WorldManifest } from "@cabn/world-schema";
import { isSpaceNode } from "./towerSpaces.js";
import { type LayerIds, worldPathId } from "./worldLayer.js";

export interface MapMarker {
	id: string;
	label: string;
	pos: Position;
	/** Added by the active world layer (drawn in its colour). */
	layer?: true;
	/** The clearing a portal stands in, or a portal monster's portal stands in. */
	clusterId?: string;
}

/** A tower standing on this page of the world, with what's inside it. */
export interface MapTowerInput {
	/** The tower's id, which is also its plot's cluster id. */
	id: string;
	label: string;
	pos: Position;
	fileCount: number;
	/** Every portal and monster inside it, nested towers included. */
	portalIds: readonly string[];
	monsterIds: readonly string[];
}

/** Scene-owned coordinates, copied once: React never reads Phaser objects. */
export interface WorldMapSummary {
	name: string;
	clusters: MapMarker[];
	/** Towers standing on this page (absent for a world without towers). */
	towers?: MapTowerInput[];
	/** A tower page's stairwell when it isn't a clearing of its own. */
	landing?: Position;
	paths: { from: Position; to: Position; kind: string; layer?: true }[];
	portals: MapMarker[];
	monsters: MapMarker[];
}

export function summarizeWorldMap(
	manifest: WorldManifest,
	portalPositions: ReadonlyMap<string, Position>,
	layer: LayerIds | null = null,
	towers: readonly MapTowerInput[] = [],
): WorldMapSummary {
	const landing = manifest.clusters.find(
		(c) => isSpaceNode(c) && !towers.some((t) => t.id === c.id),
	);
	const clusters = new Map(manifest.clusters.map((c) => [c.id, c.pos]));
	const portalCluster = new Map(
		manifest.portals.map((p) => [p.id, p.clusterId]),
	);
	const inCluster = (id: string | undefined) =>
		id !== undefined ? { clusterId: id } : {};
	const mark = (isLayer: boolean | undefined) =>
		isLayer ? { layer: true as const } : {};
	return {
		name: manifest.meta.name,
		...(towers.length > 0
			? { towers: towers.map((t) => ({ ...t, pos: { ...t.pos } })) }
			: {}),
		...(landing ? { landing: { ...landing.pos } } : {}),
		// Plots and the landing are drawn as towers and stairs, not clearings.
		clusters: manifest.clusters
			.filter((c) => !isSpaceNode(c))
			.map((c) => ({
				id: c.id,
				label: c.label,
				pos: { ...c.pos },
				...mark(layer?.clusterIds.has(c.id)),
			})),
		paths: manifest.paths.flatMap((p) => {
			const from = clusters.get(p.from);
			const to = clusters.get(p.to);
			return from && to
				? [
						{
							from: { ...from },
							to: { ...to },
							kind: p.kind,
							...mark(layer?.pathIds.has(worldPathId(p))),
						},
					]
				: [];
		}),
		portals: manifest.portals.flatMap((p) => {
			const pos = portalPositions.get(p.id);
			return pos
				? [
						{
							id: p.id,
							label: p.file.path,
							pos: { ...pos },
							...inCluster(p.clusterId),
							...mark(layer?.portalIds.has(p.id)),
						},
					]
				: [];
		}),
		monsters: manifest.monsters.flatMap((m) => {
			let pos = m.portalId ? portalPositions.get(m.portalId) : undefined;
			if (!pos && m.pathId) {
				const [fromId, toId] = m.pathId.split("::");
				const from = clusters.get(fromId ?? "");
				const to = clusters.get(toId ?? "");
				if (from && to)
					pos = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
			}
			return pos
				? [
						{
							id: m.id,
							label: `${m.species}: ${m.error.message}`,
							pos: { ...pos },
							...inCluster(
								m.portalId ? portalCluster.get(m.portalId) : undefined,
							),
							...mark(layer?.monsterIds.has(m.id)),
						},
					]
				: [];
		}),
	};
}

/** Fixed world bounds avoid map jitter as the player moves; preserve aspect ratio. */
export function mapProjection(
	map: WorldMapSummary,
	width: number,
	height: number,
) {
	const points = [
		...map.clusters,
		...(map.towers ?? []),
		...map.portals,
		...map.monsters,
	].map((m) => m.pos);
	const minX = Math.min(0, ...points.map((p) => p.x)) - 100;
	const minY = Math.min(0, ...points.map((p) => p.y)) - 100;
	const maxX = Math.max(0, ...points.map((p) => p.x)) + 100;
	const maxY = Math.max(0, ...points.map((p) => p.y)) + 100;
	const scale = Math.min(
		(width - 32) / (maxX - minX),
		(height - 32) / (maxY - minY),
	);
	const offsetX = (width - (maxX - minX) * scale) / 2;
	const offsetY = (height - (maxY - minY) * scale) / 2;
	return (pos: Position): Position => ({
		// Traversable scenery extends past markers; keep the player visible at the map edge.
		x: Math.max(8, Math.min(width - 8, offsetX + (pos.x - minX) * scale)),
		y: Math.max(8, Math.min(height - 8, offsetY + (pos.y - minY) * scale)),
	});
}

/** One map marker per clearing (2026-12-21 owner ruling: a dot per file made the map blotchy). */
export interface MapClearing {
	id: string;
	label: string;
	pos: Position;
	layer?: true;
	portalCount: number;
	/** Where clicking the clearing walks to; null for a clearing with no files. */
	firstPortalId: string | null;
	/** Undefeated monsters on this clearing's arches. */
	monsters: number;
	/** Portals the selected commit changed. */
	changed: string[];
}

export function mapClearings(
	map: WorldMapSummary,
	defeated: readonly string[] = [],
	changed: ReadonlySet<string> = new Set(),
): MapClearing[] {
	const byId = new Map<string, MapClearing>(
		map.clusters.map((c) => [
			c.id,
			{
				id: c.id,
				label: c.label,
				pos: c.pos,
				...(c.layer ? { layer: true as const } : {}),
				portalCount: 0,
				firstPortalId: null,
				monsters: 0,
				changed: [],
			},
		]),
	);
	for (const p of map.portals) {
		const c = p.clusterId !== undefined ? byId.get(p.clusterId) : undefined;
		if (!c) continue;
		c.portalCount++;
		c.firstPortalId ??= p.id;
		if (changed.has(p.id)) c.changed.push(p.id);
	}
	const gone = new Set(defeated);
	for (const m of map.monsters) {
		if (gone.has(m.id)) continue;
		const c = m.clusterId !== undefined ? byId.get(m.clusterId) : undefined;
		if (c) c.monsters++;
	}
	return [...byId.values()];
}

export interface MapTower {
	id: string;
	label: string;
	pos: Position;
	fileCount: number;
	/** Undefeated monsters anywhere inside. */
	monsters: number;
	/** Portals inside the selected commit changed. */
	changed: string[];
}

/** Tower markers: never merged with clearings (a tower is a door, not a pile of files), and counted over everything inside. */
export function mapTowers(
	map: WorldMapSummary,
	defeated: readonly string[] = [],
	changed: ReadonlySet<string> = new Set(),
): MapTower[] {
	const gone = new Set(defeated);
	return (map.towers ?? []).map((t) => ({
		id: t.id,
		label: t.label,
		pos: t.pos,
		fileCount: t.fileCount,
		monsters: t.monsterIds.filter((id) => !gone.has(id)).length,
		changed: t.portalIds.filter((id) => changed.has(id)),
	}));
}

/** Monsters on roads, which belong to no clearing and keep their own marker. */
export function roadMonsters(
	map: WorldMapSummary,
	defeated: readonly string[] = [],
): MapMarker[] {
	const gone = new Set(defeated);
	return map.monsters.filter(
		(m) => m.clusterId === undefined && !gone.has(m.id),
	);
}

export interface MapLabel {
	id: string;
	x: number;
	y: number;
}

// The map's pixel font at 11px runs about 7px a glyph.
const LABEL_CHAR_PX = 7;
const LABEL_HEIGHT_PX = 13;

/**
 * Which clearing names the large map draws, and where (map px, baseline
 * centre): just above the clearing, dropped if it would overlap a name or a
 * clearing already placed. The root and the fuller clearings go first, so on
 * a crowded map the names that go are small leaves', which the tooltip and
 * the file list still give.
 */
export function placeMapLabels(
	clearings: readonly {
		id: string;
		label: string;
		center: Position;
		r: number;
		weight: number;
	}[],
): MapLabel[] {
	const ranked = [...clearings].sort(
		(a, b) =>
			Number(b.id === "root") - Number(a.id === "root") ||
			b.weight - a.weight ||
			(a.id < b.id ? -1 : 1),
	);
	const boxes = clearings.map((c) => ({
		x0: c.center.x - c.r,
		x1: c.center.x + c.r,
		y0: c.center.y - c.r,
		y1: c.center.y + c.r,
	}));
	const out: MapLabel[] = [];
	for (const c of ranked) {
		const half = (c.label.length * LABEL_CHAR_PX) / 2;
		const y = c.center.y - c.r - 3;
		const box = {
			x0: c.center.x - half,
			x1: c.center.x + half,
			y0: y - LABEL_HEIGHT_PX + 3,
			y1: y + 2,
		};
		if (
			boxes.some(
				(b) => b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1,
			)
		)
			continue;
		boxes.push(box);
		out.push({ id: c.id, x: c.center.x, y });
	}
	return out;
}

/**
 * An SVG polygon outline for a disc drawn in square `px`-sized pixels, the
 * way a sprite would draw it, so the map reads as the game's pixel art rather
 * than as vector circles.
 */
export function pixelDiscPoints(
	cx: number,
	cy: number,
	r: number,
	px = 2,
): string {
	const x0 = Math.round(cx / px) * px;
	const y0 = Math.round(cy / px) * px;
	const rows = Math.max(1, Math.round(r / px));
	const right: string[] = [];
	const left: string[] = [];
	for (let i = -rows; i < rows; i++) {
		const mid = (i + 0.5) / rows;
		const half = Math.max(1, Math.round(Math.sqrt(1 - mid * mid) * rows)) * px;
		const top = y0 + i * px;
		right.push(`${x0 + half},${top}`, `${x0 + half},${top + px}`);
		left.unshift(`${x0 - half},${top + px}`, `${x0 - half},${top}`);
	}
	return [...right, ...left].join(" ");
}

/** A map marker standing for one clearing, or for several whose discs overlapped at this zoom. */
export interface MergedClearing extends MapClearing {
	/** Every clearing it stands for, the representative first. */
	clusterIds: string[];
	labels: string[];
	center: Position;
	r: number;
	/** Visited only when every clearing in it is. */
	visited: boolean;
}

/**
 * Merges clearing markers whose discs would overlap on the drawn map
 * (2026-12-22 owner ruling: on the zoomed-out map, overlapping markers become
 * one with the combined count). Repeatedly joins the most-overlapping pair,
 * then re-checks, since a merged disc is larger and sits between its parts.
 * The representative (whose id, label and walk target the marker keeps) is
 * the root, else the clearing with the most files. A merged disc stands at
 * its clearings' file-weighted centre with the radius `radiusFor` gives the
 * combined count. Pure and deterministic for one projection.
 */
export function mergeOverlappingClearings(
	clearings: readonly (MapClearing & { center: Position })[],
	radiusFor: (portalCount: number) => number,
	visited: ReadonlySet<string> = new Set(),
	minGapPx = 1,
): MergedClearing[] {
	type Group = {
		members: (MapClearing & { center: Position })[];
		center: Position;
		r: number;
	};
	const rank = (c: MapClearing) => [Number(c.id === "root"), c.portalCount];
	const better = (a: MapClearing, b: MapClearing) => {
		const [ra, ca] = rank(a);
		const [rb, cb] = rank(b);
		return (
			(ra ?? 0) - (rb ?? 0) || (ca ?? 0) - (cb ?? 0) || (a.id < b.id ? 1 : -1)
		);
	};
	const groups: Group[] = clearings.map((c) => ({
		members: [c],
		center: c.center,
		r: radiusFor(c.portalCount),
	}));
	for (;;) {
		let pick: [number, number] | null = null;
		let most = 0;
		for (let i = 0; i < groups.length; i++)
			for (let j = i + 1; j < groups.length; j++) {
				const a = groups[i];
				const b = groups[j];
				if (!a || !b) continue;
				const overlap =
					a.r +
					b.r +
					minGapPx -
					Math.hypot(a.center.x - b.center.x, a.center.y - b.center.y);
				if (overlap > most) {
					most = overlap;
					pick = [i, j];
				}
			}
		if (!pick) break;
		const [i, j] = pick;
		const members = [
			...(groups[i]?.members ?? []),
			...(groups[j]?.members ?? []),
		];
		const weight = (c: MapClearing) => Math.max(1, c.portalCount);
		const total = members.reduce((sum, c) => sum + weight(c), 0);
		groups[i] = {
			members,
			center: {
				x: members.reduce((sum, c) => sum + c.center.x * weight(c), 0) / total,
				y: members.reduce((sum, c) => sum + c.center.y * weight(c), 0) / total,
			},
			r: radiusFor(members.reduce((sum, c) => sum + c.portalCount, 0)),
		};
		groups.splice(j, 1);
	}
	return groups.map(({ members, center, r }) => {
		const sorted = [...members].sort((a, b) => better(b, a));
		const head = sorted[0] as MapClearing & { center: Position };
		return {
			id: head.id,
			label: head.label,
			pos: head.pos,
			...(sorted.some((c) => c.layer) ? { layer: true as const } : {}),
			portalCount: sorted.reduce((sum, c) => sum + c.portalCount, 0),
			firstPortalId:
				head.firstPortalId ??
				sorted.find((c) => c.firstPortalId !== null)?.firstPortalId ??
				null,
			monsters: sorted.reduce((sum, c) => sum + c.monsters, 0),
			changed: sorted.flatMap((c) => c.changed),
			clusterIds: sorted.map((c) => c.id),
			labels: sorted.map((c) => c.label),
			center,
			r,
			visited: sorted.every((c) => visited.has(c.id)),
		};
	});
}
