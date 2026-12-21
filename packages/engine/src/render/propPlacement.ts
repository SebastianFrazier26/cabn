import type Phaser from "phaser";
import { PROP_NAMES, type PropName, propKey } from "../assetPaths.js";
import { placeScatter, type ScatterExclusion } from "../systems/scatter.js";

/** Every prop kind's real texture size, read off the loaded textures — same technique as sceneryFootprints (render/sceneryBaker.ts) — so keepout math sized from PlannedProp data (no sprite yet) uses the same boxes a materialized prop actually draws. */
export function propFootprints(
	scene: Phaser.Scene,
	names: readonly PropName[] = PROP_NAMES,
): Record<PropName, { w: number; h: number }> {
	const out = {} as Record<PropName, { w: number; h: number }>;
	for (const name of names) {
		const source = scene.textures.get(propKey(name)).getSourceImage() as {
			width: number;
			height: number;
		};
		out[name] = { w: source.width, h: source.height };
	}
	return out;
}

export interface PlacePropsParams {
	scene: Phaser.Scene;
	clusterId: string;
	centerX: number;
	centerY: number;
	radiusX: number;
	radiusY: number;
	exclusions: readonly ScatterExclusion[];
	count: number;
	minSpacing?: number;
	depth: number;
	/** Restricts the random pick to a subset of PROP_NAMES — e.g. the shelf only ever wants a couple of cottagecore accents near the tower, not the full pool including things sized for a cluster clearing. */
	allowedNames?: readonly PropName[];
	/** Forwarded to placeScatter — confines props to the outer annulus of the clearing so they frame its edge instead of scattering anywhere non-excluded. */
	minRadiusFrac?: number;
}

export interface PlacedProp {
	sprite: Phaser.GameObjects.Image;
	name: PropName;
	x: number;
	y: number;
}

/** Chimney position as a fraction of the sprite's own displayWidth/Height from its center — hand-measured against cottage()'s grid layout in tools/asset-pipeline/src/world-art/props.ts (fillRect(g, 14, 3, 3, 9, chimney) on a 20x24 grid). Only cottage has a chimney; render/effects.ts's smoke emitter is the one thing that reads this. */
const PROP_SMOKE_OFFSET: Partial<
	Record<PropName, { xFrac: number; yFrac: number }>
> = {
	cottage: { xFrac: 0.28, yFrac: -0.19 },
};

export function propSmokeWorldPos(
	prop: PlacedProp,
): { x: number; y: number } | null {
	const offset = PROP_SMOKE_OFFSET[prop.name];
	if (!offset) return null;
	return {
		x: prop.x + offset.xFrac * prop.sprite.displayWidth,
		y: prop.y + offset.yFrac * prop.sprite.displayHeight,
	};
}

/**
 * Same fractional-offset trick as PROP_SMOKE_OFFSET, for the bright glow spot
 * each lit prop's art already has (lampPost's glow slit, cottage's window —
 * see world-art/props.ts). M10b batch 3: night now draws a real additive
 * light pool at each of these (render/effects.ts#createLightPool) instead of
 * relying on the post-fx bloom alone to make them read as "lit".
 */
const PROP_LIGHT_OFFSET: Partial<
	Record<PropName, { xFrac: number; yFrac: number }>
> = {
	"lamp-post": { xFrac: 0, yFrac: -0.3 },
	cottage: { xFrac: -0.2, yFrac: 0.17 },
};

export function propLightWorldPos(
	prop: PlacedProp,
): { x: number; y: number } | null {
	const offset = PROP_LIGHT_OFFSET[prop.name];
	if (!offset) return null;
	return {
		x: prop.x + offset.xFrac * prop.sprite.displayWidth,
		y: prop.y + offset.yFrac * prop.sprite.displayHeight,
	};
}

/**
 * Landmark-ish props that read as repetitive when a clearing gets two —
 * the M10 playtest's "too many wells". Everything else in the pool is
 * small/generic enough (bushes, flower pots, fences) that repeats look
 * natural.
 */
export const PROP_MAX_PER_CLEARING: Partial<Record<PropName, number>> = {
	well: 1,
	bench: 1,
};

/**
 * Maps each scatter point's random variant to a prop name, re-picking any
 * pick that would exceed its per-clearing cap by stepping forward through
 * the pool to the next name still under its cap. Deterministic (same
 * variants in, same names out), so layouts stay stable between visits; only
 * capped picks move, so an uncapped clearing lays out exactly as before.
 */
export function assignCappedPropNames(
	variants: readonly number[],
	pool: readonly PropName[],
	caps: Partial<Record<PropName, number>> = PROP_MAX_PER_CLEARING,
): PropName[] {
	if (pool.length === 0) throw new Error("placeProps: prop pool is empty");
	const used = new Map<PropName, number>();
	const underCap = (name: PropName) =>
		(used.get(name) ?? 0) < (caps[name] ?? Number.POSITIVE_INFINITY);
	return variants.map((variant) => {
		const start = ((variant % pool.length) + pool.length) % pool.length;
		let pick = pool[start] as PropName;
		for (let step = 0; step < pool.length; step++) {
			const candidate = pool[(start + step) % pool.length] as PropName;
			if (underCap(candidate)) {
				pick = candidate;
				break;
			}
		}
		used.set(pick, (used.get(pick) ?? 0) + 1);
		return pick;
	});
}

export interface PlannedProp {
	name: PropName;
	x: number;
	y: number;
}

/** An axis-aligned box centred on (x, y) — a sprite's drawn area, since props and arches both use the default centre origin. */
export interface CenteredBox {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** Beyond this share of the smaller box, two drawn sprites read as one stacked on the other (2026-12-21: two cottages 88px apart drew as a two-storey house). */
export const PROP_MAX_OVERLAP_FRAC = 0.1;

function overlapArea(a: CenteredBox, b: CenteredBox): number {
	const w =
		Math.min(a.x + a.w / 2, b.x + b.w / 2) -
		Math.max(a.x - a.w / 2, b.x - b.w / 2);
	const h =
		Math.min(a.y + a.h / 2, b.y + b.h / 2) -
		Math.max(a.y - a.h / 2, b.y - b.h / 2);
	return w > 0 && h > 0 ? w * h : 0;
}

export function boxesOverlap(
	a: CenteredBox,
	b: CenteredBox,
	maxFrac = PROP_MAX_OVERLAP_FRAC,
): boolean {
	return overlapArea(a, b) > maxFrac * Math.min(a.w * a.h, b.w * b.h);
}

/**
 * Drops, in plan order, every prop whose drawn box overlaps a blocker (an
 * arch, another clearing's prop) or a prop already kept. placeScatter's
 * keepouts test centres against one radius for every prop, which let tall
 * props (cottage, large tree) stack or sit across an arch. Dropping rather
 * than re-sampling keeps every other prop of every world exactly where it was.
 */
export function dropOverlappingProps(
	planned: readonly PlannedProp[],
	footprints: Readonly<Record<PropName, { w: number; h: number }>>,
	blockers: readonly CenteredBox[] = [],
): PlannedProp[] {
	const kept: PlannedProp[] = [];
	const keptBoxes: CenteredBox[] = [];
	for (const prop of planned) {
		const fp = footprints[prop.name];
		const box = { x: prop.x, y: prop.y, w: fp.w, h: fp.h };
		if (blockers.some((b) => boxesOverlap(box, b))) continue;
		if (keptBoxes.some((b) => boxesOverlap(box, b))) continue;
		kept.push(prop);
		keptBoxes.push(box);
	}
	return kept;
}

/**
 * Where a cluster's props go — pure position/name data, no sprites, split
 * out of placeProps (M10 stream-bake round 3) so WorldScene can plan every
 * cluster's props up front (cheap: placeScatter is a scatter algorithm over
 * a handful of points, not a per-cluster grid) while only *materializing*
 * (creating the actual sprites) for clusters that have streamed in — anyone
 * needing prop positions before a cluster is loaded (sign/spawn/click-walk
 * keepouts, the layer seam's riser collection) reads this instead of
 * `PlacedProp.sprite`.
 */
export function planProps(
	params: Omit<PlacePropsParams, "scene" | "depth">,
): PlannedProp[] {
	const pool = params.allowedNames?.length ? params.allowedNames : PROP_NAMES;
	const points = placeScatter({
		clusterId: `${params.clusterId}:props`,
		centerX: params.centerX,
		centerY: params.centerY,
		radiusX: params.radiusX,
		radiusY: params.radiusY,
		count: params.count,
		minSpacing: params.minSpacing ?? 60,
		variantCount: pool.length,
		exclusions: params.exclusions,
		minRadiusFrac: params.minRadiusFrac,
	});
	const names = assignCappedPropNames(
		points.map((point) => point.variant),
		pool,
	);
	return points.map((point, i) => ({
		name: names[i] as PropName,
		x: point.x,
		y: point.y,
	}));
}

/**
 * Props are real sprites, not baked into the ground `RenderTexture` the way
 * decals are (see groundBaker.ts's doc comment) — a handful per cluster is
 * nowhere near "thousands," and unlike a flat decal, a prop wants a fixed
 * depth of its own to sit above the tiled ground but (like every other
 * cluster-level GameObject in this codebase — cabinets, portals, the
 * bonfire) below the always-on-top player; there's no y-sort anywhere else
 * in WorldScene/ShelfScene either, so introducing one just for props would
 * be an inconsistent one-off, not a real fix.
 */
export function materializeProp(
	scene: Phaser.Scene,
	planned: PlannedProp,
	depth: number,
): PlacedProp {
	const sprite = scene.add.image(planned.x, planned.y, propKey(planned.name));
	sprite.setDepth(depth);
	return { sprite, name: planned.name, x: planned.x, y: planned.y };
}

export function placeProps(params: PlacePropsParams): PlacedProp[] {
	return planProps(params).map((planned) =>
		materializeProp(params.scene, planned, params.depth),
	);
}
