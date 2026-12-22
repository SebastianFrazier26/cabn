import type { Position, WorldManifest } from "@cabn/world-schema";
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

/** Scene-owned coordinates, copied once: React never reads Phaser objects. */
export interface WorldMapSummary {
	name: string;
	clusters: MapMarker[];
	paths: { from: Position; to: Position; kind: string; layer?: true }[];
	portals: MapMarker[];
	monsters: MapMarker[];
}

export function summarizeWorldMap(
	manifest: WorldManifest,
	portalPositions: ReadonlyMap<string, Position>,
	layer: LayerIds | null = null,
): WorldMapSummary {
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
		clusters: manifest.clusters.map((c) => ({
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
	const points = [...map.clusters, ...map.portals, ...map.monsters].map(
		(m) => m.pos,
	);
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
