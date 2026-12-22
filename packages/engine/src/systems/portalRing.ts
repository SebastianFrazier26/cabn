const TAU = Math.PI * 2;

export interface PortalRingSizes {
	/** Arc length one arch claims on the ring (its display width plus air). */
	archSlotPx: number;
	/** Extra arc length reserved around every path leaving the hub, so a path ribbon runs between two arches instead of under one. */
	pathGatePx: number;
	minRadiusPx: number;
}

export interface PortalRing {
	radius: number;
	/** One angle per portal, in portal order: clockwise from the top. */
	angles: number[];
}

const MAX_GROW_STEPS = 80;
const GROW_FACTOR = 1.06;

function normalize(angle: number): number {
	return ((angle % TAU) + TAU) % TAU;
}

/**
 * The ring radius a cluster with `portalCount` arches and `pathCount` paths
 * needs when those paths are spread evenly around it: every path takes a
 * gate, and the arches between two paths share that arc. Mirrored
 * (deliberately duplicated) in packages/converter/src/layout.ts, which sizes
 * whole clearings with it before any path angle exists.
 */
export function portalRingBaseRadius(
	portalCount: number,
	pathCount: number,
	sizes: PortalRingSizes,
): number {
	if (portalCount <= 0) return sizes.minRadiusPx;
	const circumference =
		pathCount <= 0
			? portalCount * sizes.archSlotPx
			: pathCount *
				(Math.ceil(portalCount / pathCount) * sizes.archSlotPx +
					sizes.pathGatePx);
	return Math.max(sizes.minRadiusPx, circumference / TAU);
}

function clockwiseFromTop(angles: number[]): number[] {
	return angles
		.map(normalize)
		.sort((a, b) => normalize(a + Math.PI / 2) - normalize(b + Math.PI / 2));
}

/** Evenly spaced arches rotated into the middle of the widest gap the paths leave (all paths folded into one arch period); null if that still lands an arch inside a path's gate. */
function evenRing(
	count: number,
	paths: number[],
	radius: number,
	sizes: PortalRingSizes,
): number[] | null {
	const period = TAU / count;
	if (period * radius < sizes.archSlotPx) return null;
	const folded = paths.map((a) => a % period).sort((a, b) => a - b);
	let bestStart = 0;
	let bestGap = -1;
	for (let i = 0; i < folded.length; i++) {
		const start = folded[i] ?? 0;
		const next =
			i + 1 < folded.length ? (folded[i + 1] ?? 0) : (folded[0] ?? 0) + period;
		if (next - start > bestGap) {
			bestGap = next - start;
			bestStart = start;
		}
	}
	const clearance = (bestGap / 2) * radius;
	if (clearance < (sizes.archSlotPx + sizes.pathGatePx) / 2) return null;
	const offset = bestStart + bestGap / 2;
	return Array.from({ length: count }, (_, i) => offset + i * period);
}

/** Arches shared out between the arcs the paths cut the ring into (largest remainder, by usable arc length), evenly spaced within each arc; null if the arcs can't hold them all at this radius. */
function gatedRing(
	count: number,
	paths: number[],
	radius: number,
	sizes: PortalRingSizes,
): number[] | null {
	const gate = sizes.pathGatePx / radius;
	const arcs = paths.map((start, i) => {
		const end =
			i + 1 < paths.length ? (paths[i + 1] ?? 0) : (paths[0] ?? 0) + TAU;
		const usablePx = Math.max(0, (end - start) * radius - sizes.pathGatePx);
		return {
			start: start + gate / 2,
			span: Math.max(0, end - start - gate),
			usablePx,
			capacity: Math.floor(usablePx / sizes.archSlotPx),
			assigned: 0,
		};
	});
	const capacity = arcs.reduce((sum, a) => sum + a.capacity, 0);
	if (capacity < count) return null;

	const totalUsable = arcs.reduce((sum, a) => sum + a.usablePx, 0);
	const ideal = arcs.map((a) => (count * a.usablePx) / totalUsable);
	arcs.forEach((a, i) => {
		a.assigned = Math.min(a.capacity, Math.floor(ideal[i] ?? 0));
	});
	let left = count - arcs.reduce((sum, a) => sum + a.assigned, 0);
	while (left > 0) {
		let pick = -1;
		let bestRemainder = Number.NEGATIVE_INFINITY;
		arcs.forEach((a, i) => {
			if (a.assigned >= a.capacity) return;
			const remainder = (ideal[i] ?? 0) - a.assigned;
			if (remainder > bestRemainder) {
				bestRemainder = remainder;
				pick = i;
			}
		});
		const arc = arcs[pick];
		if (!arc) return null;
		arc.assigned++;
		left--;
	}
	return arcs.flatMap((a) =>
		Array.from(
			{ length: a.assigned },
			(_, j) => a.start + (a.span * (j + 0.5)) / a.assigned,
		),
	);
}

/**
 * Where a cluster's portal arches go on the ring around its hub. With no
 * paths this is the old layout — evenly spaced, clockwise from the top. With
 * paths, no arch may sit on a path ribbon (2026-09-28 playtest round 2: a
 * one-file cluster's lone arch always sat at the top, so a path arriving from
 * above ended at the arch and read as "linked to just a portal"; the root's
 * arches sat across its outgoing paths). The ring stays evenly spaced when a
 * rotation of it clears every path's gate, otherwise the arches split
 * between the arcs between paths — and if the arcs are too short to hold
 * them all (paths bunched up on one side), the radius grows until they fit.
 * Pure and deterministic: same inputs, same ring.
 */
export function layoutPortalRing(
	portalCount: number,
	pathAnglesRad: readonly number[],
	sizes: PortalRingSizes,
): PortalRing {
	const paths = [...new Set(pathAnglesRad.map(normalize))].sort(
		(a, b) => a - b,
	);
	let radius = portalRingBaseRadius(portalCount, paths.length, sizes);
	if (portalCount <= 0) return { radius, angles: [] };
	if (paths.length === 0) {
		return {
			radius,
			angles: Array.from(
				{ length: portalCount },
				(_, i) => (TAU * i) / portalCount - Math.PI / 2,
			),
		};
	}
	for (let step = 0; step < MAX_GROW_STEPS; step++) {
		const angles =
			evenRing(portalCount, paths, radius, sizes) ??
			gatedRing(portalCount, paths, radius, sizes);
		if (angles) return { radius, angles: clockwiseFromTop(angles) };
		radius *= GROW_FACTOR;
	}
	// Unreachable for any real cluster (80 steps is ~100x the base radius);
	// falls back to the path-blind ring rather than looping forever.
	return {
		radius,
		angles: Array.from(
			{ length: portalCount },
			(_, i) => (TAU * i) / portalCount - Math.PI / 2,
		),
	};
}

export interface RingPoint {
	x: number;
	y: number;
}

/** A straight road that passes a hub without ending there. */
export interface ThroughRoad {
	from: RingPoint;
	to: RingPoint;
}

// Ring sampling step (px of arc) when finding where a passing road blocks it.
const ROAD_SAMPLE_PX = 8;

function distanceToSegment(p: RingPoint, road: ThroughRoad): number {
	const dx = road.to.x - road.from.x;
	const dy = road.to.y - road.from.y;
	const lengthSq = dx * dx + dy * dy;
	const t =
		lengthSq > 0
			? Math.max(
					0,
					Math.min(
						1,
						((p.x - road.from.x) * dx + (p.y - road.from.y) * dy) / lengthSq,
					),
				)
			: 0;
	return Math.hypot(p.x - (road.from.x + t * dx), p.y - (road.from.y + t * dy));
}

/**
 * Gate angles for roads that cross (or skim) a ring without ending at its
 * hub. An arch may not stand closer to a road than it may to one of the
 * hub's own paths (half a slot plus half a gate), and a gate keeps arches
 * that far along the ring from its angle. A road crossing square-on needs
 * one gate; a slanting or skimming one blocks a longer stretch of the ring
 * and gets a gate every two clearances along it, so the stretch is covered
 * end to end and no further.
 */
export function throughRoadGateAngles(
	center: RingPoint,
	radius: number,
	roads: readonly ThroughRoad[],
	sizes: PortalRingSizes,
): number[] {
	const clearance = (sizes.archSlotPx + sizes.pathGatePx) / 2;
	const near = roads.filter(
		(road) => distanceToSegment(center, road) < radius + clearance,
	);
	if (near.length === 0 || radius <= 0) return [];
	const samples = Math.max(16, Math.ceil((TAU * radius) / ROAD_SAMPLE_PX));
	const step = TAU / samples;
	const blocked = Array.from({ length: samples }, (_, i) => {
		const p = {
			x: center.x + Math.cos(i * step) * radius,
			y: center.y + Math.sin(i * step) * radius,
		};
		return near.some((road) => distanceToSegment(p, road) < clearance);
	});
	if (blocked.every(Boolean)) {
		const count = Math.max(1, Math.ceil((TAU * radius) / (2 * clearance)));
		return Array.from({ length: count }, (_, i) => (TAU * i) / count);
	}
	const first = blocked.indexOf(false);
	const gates: number[] = [];
	let runStart = -1;
	for (let k = 1; k <= samples; k++) {
		const i = (first + k) % samples;
		if (blocked[i] && runStart < 0) runStart = first + k;
		if (!blocked[i] && runStart >= 0) {
			const startPx = runStart * step * radius;
			const endPx = (first + k - 1) * step * radius;
			const length = endPx - startPx;
			if (length <= 2 * clearance) {
				gates.push(normalize((startPx + endPx) / 2 / radius));
			} else {
				const count = Math.ceil(length / (2 * clearance)) + 1;
				for (let g = 0; g < count; g++) {
					const at =
						startPx + clearance + ((length - 2 * clearance) * g) / (count - 1);
					gates.push(normalize(at / radius));
				}
			}
			runStart = -1;
		}
	}
	return gates;
}

/**
 * layoutPortalRing plus gates where other clusters' roads pass through the
 * ring (2026-12-21 owner ruling c2-roads: roads ran under arches). Where a
 * road crosses depends on the radius and a gate can widen the ring, so the
 * radius only ever grows: gates are found at a radius, the ring is laid out
 * no smaller than it, and that repeats until the ring keeps the radius its
 * gates were found at.
 */
export function layoutPortalRingWithRoads(
	portalCount: number,
	pathAnglesRad: readonly number[],
	center: RingPoint,
	throughRoads: readonly ThroughRoad[],
	sizes: PortalRingSizes,
): PortalRing {
	let ring = layoutPortalRing(portalCount, pathAnglesRad, sizes);
	if (portalCount <= 0 || throughRoads.length === 0) return ring;
	for (let pass = 0; pass < ROAD_GATE_PASSES; pass++) {
		const radius = ring.radius;
		const gates = throughRoadGateAngles(center, radius, throughRoads, sizes);
		if (gates.length === 0) return ring;
		ring = layoutPortalRing(portalCount, [...pathAnglesRad, ...gates], {
			...sizes,
			minRadiusPx: Math.max(sizes.minRadiusPx, radius),
		});
		if (ring.radius - radius < 0.5) return ring;
	}
	return ring;
}

const ROAD_GATE_PASSES = 40;
