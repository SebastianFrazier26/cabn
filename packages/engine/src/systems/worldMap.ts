import type { Position, WorldManifest } from "@cabn/world-schema";
import { type LayerIds, worldPathId } from "./worldLayer.js";

export interface MapMarker {
	id: string;
	label: string;
	pos: Position;
	/** Added by the active world layer (drawn in its colour). */
	layer?: true;
	/** A clearing's ground radius in world px; the map draws it to scale. */
	radius?: number;
}

/** Scene-owned coordinates, copied once: React never reads Phaser objects. */
export interface WorldMapSummary {
	name: string;
	clusters: MapMarker[];
	paths: { from: Position; to: Position; kind: string; layer?: true }[];
	portals: MapMarker[];
	monsters: MapMarker[];
}

const withRadius = (radius: number | undefined) =>
	radius !== undefined ? { radius } : {};

export function summarizeWorldMap(
	manifest: WorldManifest,
	portalPositions: ReadonlyMap<string, Position>,
	layer: LayerIds | null = null,
	clusterRadii: ReadonlyMap<string, number> = new Map(),
): WorldMapSummary {
	const clusters = new Map(manifest.clusters.map((c) => [c.id, c.pos]));
	const mark = (isLayer: boolean | undefined) =>
		isLayer ? { layer: true as const } : {};
	return {
		name: manifest.meta.name,
		clusters: manifest.clusters.map((c) => ({
			id: c.id,
			label: c.label,
			pos: { ...c.pos },
			...mark(layer?.clusterIds.has(c.id)),
			...withRadius(clusterRadii.get(c.id)),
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
							...mark(layer?.monsterIds.has(m.id)),
						},
					]
				: [];
		}),
	};
}

/** Map px per world px for mapProjection with the same arguments. */
export function mapScale(
	map: WorldMapSummary,
	width: number,
	height: number,
): number {
	return mapFrame(map, width, height).scale;
}

function mapFrame(map: WorldMapSummary, width: number, height: number) {
	const markers = [...map.clusters, ...map.portals, ...map.monsters];
	const reach = (m: MapMarker) => m.radius ?? 0;
	const minX = Math.min(0, ...markers.map((m) => m.pos.x - reach(m))) - 100;
	const minY = Math.min(0, ...markers.map((m) => m.pos.y - reach(m))) - 100;
	const maxX = Math.max(0, ...markers.map((m) => m.pos.x + reach(m))) + 100;
	const maxY = Math.max(0, ...markers.map((m) => m.pos.y + reach(m))) + 100;
	const scale = Math.min(
		(width - 32) / (maxX - minX),
		(height - 32) / (maxY - minY),
	);
	return { minX, minY, maxX, maxY, scale };
}

/** Fixed world bounds avoid map jitter as the player moves; preserve aspect ratio. */
export function mapProjection(
	map: WorldMapSummary,
	width: number,
	height: number,
) {
	const { minX, minY, maxX, maxY, scale } = mapFrame(map, width, height);
	const offsetX = (width - (maxX - minX) * scale) / 2;
	const offsetY = (height - (maxY - minY) * scale) / 2;
	return (pos: Position): Position => ({
		// Traversable scenery extends past markers; keep the player visible at the map edge.
		x: Math.max(8, Math.min(width - 8, offsetX + (pos.x - minX) * scale)),
		y: Math.max(8, Math.min(height - 8, offsetY + (pos.y - minY) * scale)),
	});
}

export interface MapLabel {
	id: string;
	x: number;
	y: number;
}

// The map font is 12px; its glyphs run about 7px wide.
const LABEL_CHAR_PX = 7;
const LABEL_HEIGHT_PX = 14;

/**
 * Which clearing labels the large map draws, and where (map px, baseline
 * centre). A label sits just above its clearing and is dropped if it would
 * overlap one already placed; bigger clearings and the root are placed
 * first, so on a crowded map the names that go are the small leaves', which
 * the file list and each clearing's tooltip still give.
 */
export function placeMapLabels(
	clusters: readonly {
		id: string;
		label: string;
		center: Position;
		r: number;
	}[],
): MapLabel[] {
	const ranked = [...clusters].sort(
		(a, b) =>
			Number(b.id === "root") - Number(a.id === "root") ||
			b.r - a.r ||
			(a.id < b.id ? -1 : 1),
	);
	const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
	const out: MapLabel[] = [];
	for (const c of ranked) {
		const half = (c.label.length * LABEL_CHAR_PX) / 2;
		const y = c.center.y - c.r - 4;
		const box = {
			x0: c.center.x - half,
			x1: c.center.x + half,
			y0: y - LABEL_HEIGHT_PX + 3,
			y1: y + 3,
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
