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
 * gate, and the arches between two paths share that arc. The one-ring
 * bound portalRingBudgetRadius searches below; mirrored in
 * packages/converter/src/layout.ts.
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

/** No inner ring of a web stands nearer the bonfire than this (twice a small clearing's whole ring), so the plaza round it keeps room for the guide, the rift and signs. */
export const WEB_INNER_MIN_RADIUS_PX = 360;

function ringGapPx(sizes: PortalRingSizes): number {
	return sizes.archSlotPx + sizes.pathGatePx;
}

/**
 * The radii of a web whose outer ring is `outer`, outermost first: one arch
 * height plus a path's width of walkway between rings, none nearer the hub
 * than WEB_INNER_MIN_RADIUS_PX (or the cluster's own minimum, a hero root's).
 * Mirrored in packages/converter/src/layout.ts.
 */
export function webRingRadii(outer: number, sizes: PortalRingSizes): number[] {
	const gap = ringGapPx(sizes);
	const inner = Math.max(WEB_INNER_MIN_RADIUS_PX, sizes.minRadiusPx);
	const radii = [outer];
	for (let r = outer - gap; r >= inner; r -= gap) radii.push(r);
	return radii;
}

function estimatedRingCapacity(
	radius: number,
	gateCount: number,
	sizes: PortalRingSizes,
): number {
	const circumference = TAU * radius;
	if (gateCount <= 0) return Math.floor(circumference / sizes.archSlotPx);
	return (
		gateCount *
		Math.max(
			0,
			Math.floor(
				(circumference / gateCount - sizes.pathGatePx) / sizes.archSlotPx,
			),
		)
	);
}

const BUDGET_SEARCH_STEPS = 50;

/**
 * A clearing's outer radius estimated before any path angle is known
 * (2026-12-21 owner ruling, "a and b"): the smallest web that holds
 * `portalCount` arches with `gateCount` gates spread evenly round every
 * ring. One ring when that is all it takes, otherwise the overflow sits on
 * inner rings like a spider web, so a busy clearing no longer balloons into
 * one huge ring around an empty plaza. clusterBudgetRadius starts from it.
 * Mirrored (deliberately duplicated) in packages/converter/src/layout.ts;
 * engine/tests/portalRing.test.ts checks the two agree.
 */
export function portalRingBudgetRadius(
	portalCount: number,
	gateCount: number,
	sizes: PortalRingSizes,
): number {
	if (portalCount <= 0) return sizes.minRadiusPx;
	const fits = (outer: number) =>
		webRingRadii(outer, sizes).reduce(
			(sum, r) => sum + estimatedRingCapacity(r, gateCount, sizes),
			0,
		) >= portalCount;
	if (fits(sizes.minRadiusPx)) return sizes.minRadiusPx;
	let lo = sizes.minRadiusPx;
	let hi = portalRingBaseRadius(portalCount, gateCount, sizes) + 1;
	for (let i = 0; i < BUDGET_SEARCH_STEPS; i++) {
		const mid = (lo + hi) / 2;
		if (fits(mid)) hi = mid;
		else lo = mid;
	}
	return hi;
}

function webGates(
	pathAnglesRad: readonly number[],
	center: RingPoint,
	radius: number,
	throughRoads: readonly ThroughRoad[],
	sizes: PortalRingSizes,
): number[] {
	return [
		...new Set([
			...pathAnglesRad.map(normalize),
			...throughRoadGateAngles(center, radius, throughRoads, sizes),
		]),
	].sort((a, b) => a - b);
}

// Budget search step (px of radius) above portalRingBudgetRadius's estimate,
// and how far it may climb before giving up (never, for a real cluster).
const BUDGET_STEP_PX = 4;
const BUDGET_MAX_STEPS = 2000;

/**
 * A cluster's budget from its real gates: the smallest outer radius, from
 * portalRingBudgetRadius's even-spread estimate up, whose web — every ring
 * cut where the hub's own paths and the roads passing it really cross —
 * holds every arch with full gates. The estimate alone falls short when
 * paths bunch up. Mirrored in the converter, which spaces clearings by it
 * from the same positions; the engine lays the web out at it, so the web
 * never needs to grow.
 */
export function clusterBudgetRadius(
	portalCount: number,
	pathAnglesRad: readonly number[],
	center: RingPoint,
	throughRoads: readonly ThroughRoad[],
	sizes: PortalRingSizes,
): number {
	let radius = portalRingBudgetRadius(
		portalCount,
		new Set(pathAnglesRad.map(normalize)).size,
		sizes,
	);
	if (portalCount <= 0) return radius;
	for (let step = 0; step < BUDGET_MAX_STEPS; step++) {
		let held = 0;
		for (const r of webRingRadii(radius, sizes))
			held += gatedCapacity(
				webGates(pathAnglesRad, center, r, throughRoads, sizes),
				r,
				sizes,
			);
		if (held >= portalCount) return radius;
		radius += BUDGET_STEP_PX;
	}
	return radius;
}

export interface WebArch {
	radius: number;
	angle: number;
}

export interface PortalWeb {
	/** The outer ring's radius: the clearing is sized from it. Never more than the budget. */
	radius: number;
	/** Radii of the rings that hold arches, outermost first. */
	ringRadii: number[];
	/** Arch angles per ring in ringRadii, clockwise from the top. */
	ringAngles: number[][];
	/** One per portal, in portal order: the outer ring clockwise from the top, then each inner ring the same way. */
	arches: WebArch[];
	/** Where a ring's arches change group with room between them for a signpost; empty without groups. */
	groupGaps: GroupGap[];
}

export interface GroupGap {
	radius: number;
	/** The middle of the gap. */
	angle: number;
	/** Index (portal order) of the first arch after the gap, clockwise: the group the gap opens. */
	next: number;
	/** Arc length the gap adds to the ring's spacing within a group, px. */
	widthPx: number;
}

function gatedCapacity(
	gates: readonly number[],
	radius: number,
	sizes: PortalRingSizes,
): number {
	if (gates.length === 0) return Math.floor((TAU * radius) / sizes.archSlotPx);
	let capacity = 0;
	gates.forEach((start, i) => {
		const end =
			i + 1 < gates.length ? (gates[i + 1] ?? 0) : (gates[0] ?? 0) + TAU;
		capacity += Math.floor(
			Math.max(0, (end - start) * radius - sizes.pathGatePx) / sizes.archSlotPx,
		);
	});
	return capacity;
}

/** `count` shared between rings in proportion to what each holds (largest remainder), so every ring of the web is spaced about alike. */
function shareByCapacity(
	count: number,
	capacities: readonly number[],
): number[] {
	const total = capacities.reduce((sum, c) => sum + c, 0);
	const ideal = capacities.map((c) => (count * c) / total);
	const shares = ideal.map((v, i) =>
		Math.min(capacities[i] ?? 0, Math.floor(v)),
	);
	let left = count - shares.reduce((sum, v) => sum + v, 0);
	while (left > 0) {
		let pick = -1;
		let best = Number.NEGATIVE_INFINITY;
		shares.forEach((v, i) => {
			if (v >= (capacities[i] ?? 0)) return;
			const remainder = (ideal[i] ?? 0) - v;
			if (remainder > best) {
				best = remainder;
				pick = i;
			}
		});
		if (pick < 0) break;
		shares[pick] = (shares[pick] ?? 0) + 1;
		left--;
	}
	return shares;
}

function ringAnglesFor(
	count: number,
	gates: readonly number[],
	radius: number,
	sizes: PortalRingSizes,
): number[] | null {
	if (count <= 0) return [];
	if (gates.length === 0)
		return Array.from(
			{ length: count },
			(_, i) => (TAU * i) / count - Math.PI / 2,
		);
	const angles =
		evenRing(count, [...gates], radius, sizes) ??
		gatedRing(count, [...gates], radius, sizes);
	return angles ? clockwiseFromTop(angles) : null;
}

// Gate widths tried in turn when the whole web can't hold every arch with
// full gates. clusterBudgetRadius makes that unreachable for a world laid out
// by this converter; an older bundle, spaced for the old one-ring estimate,
// can still get here: an arch partly over a road is a lesser fault than a
// ring pushed into the next clearing.
const GATE_FALLBACK_SCALES = [1, 0.5, 0];

/**
 * Where a cluster's arches go (2026-12-21 owner ruling on PR #58's review:
 * rings ran past the clearing the converter spaced, and roads passing
 * through left gaps that grew them further). The outer ring stands at the
 * budget and never grows. Every ring keeps a gate wherever one of the hub's
 * paths or another cluster's road crosses it. Arches fill as few rings as
 * hold them, from the outside in, shared between those rings by capacity;
 * each ring is laid out like layoutPortalRing's (evenly if a rotation clears
 * every gate, else split between the arcs). Pure and deterministic.
 */
export function layoutPortalWeb(
	portalCount: number,
	pathAnglesRad: readonly number[],
	center: RingPoint,
	throughRoads: readonly ThroughRoad[],
	budgetRadius: number,
	sizes: PortalRingSizes,
	groups: readonly string[] = [],
): PortalWeb {
	const radii = webRingRadii(budgetRadius, sizes);
	if (portalCount <= 0)
		return {
			radius: budgetRadius,
			ringRadii: [],
			ringAngles: [],
			arches: [],
			groupGaps: [],
		};
	const gatesPerRing = radii.map((r) =>
		webGates(pathAnglesRad, center, r, throughRoads, sizes),
	);
	for (const scale of GATE_FALLBACK_SCALES) {
		const ringSizes = { ...sizes, pathGatePx: sizes.pathGatePx * scale };
		const capacities = radii.map((r, k) =>
			gatedCapacity(gatesPerRing[k] ?? [], r, ringSizes),
		);
		let used = 0;
		let held = 0;
		while (used < radii.length && held < portalCount) {
			held += capacities[used] ?? 0;
			used++;
		}
		if (held < portalCount) continue;
		const shares = shareByCapacity(portalCount, capacities.slice(0, used));
		const ringAngles: number[][] = [];
		const groupGaps: GroupGap[] = [];
		let first = 0;
		for (let k = 0; k < used; k++) {
			const count = shares[k] ?? 0;
			const radius = radii[k] ?? budgetRadius;
			const angles = ringAnglesFor(
				count,
				gatesPerRing[k] ?? [],
				radius,
				ringSizes,
			);
			if (!angles) break;
			const spread = spreadGroups(
				angles,
				groups.slice(first, first + count),
				gatesPerRing[k] ?? [],
				radius,
				sizes,
			);
			ringAngles.push(spread.angles);
			for (const gap of spread.gaps)
				groupGaps.push({ ...gap, radius, next: first + gap.next });
			first += count;
		}
		if (ringAngles.length === used) return webOf(radii, ringAngles, groupGaps);
	}
	// Every gate width failed: so many roads cut the web that even arcs with
	// zero-width gates can't hold the arches. Path-blind rings, never wider
	// than the budget.
	const blind = shareByCapacity(
		portalCount,
		radii.map((r) => Math.max(1, Math.floor((TAU * r) / sizes.archSlotPx))),
	);
	return webOf(
		radii,
		blind.map((n) =>
			Array.from({ length: n }, (_, i) => (TAU * i) / n - Math.PI / 2),
		),
	);
}

function webOf(
	radii: readonly number[],
	ringAngles: number[][],
	groupGaps: GroupGap[] = [],
): PortalWeb {
	const kept = ringAngles
		.map((angles, k) => ({ radius: radii[k] ?? 0, angles }))
		.filter((ring) => ring.angles.length > 0);
	return {
		radius: radii[0] ?? 0,
		ringRadii: kept.map((ring) => ring.radius),
		ringAngles: kept.map((ring) => ring.angles),
		arches: kept.flatMap((ring) =>
			ring.angles.map((angle) => ({ radius: ring.radius, angle })),
		),
		groupGaps,
	};
}

/** The widest gap spreadGroups opens between two groups, as a share of an arch slot: room for a signpost without loosening the ring into a scatter. */
export const GROUP_GAP_SLOTS = 1 / 3;
/** A gap narrower than this (share of a slot) gets no signpost: it would stand against the arches. */
export const GROUP_SIGN_MIN_SLOTS = 0.2;

/**
 * Opens a gap between arch groups on one ring (2026-12-22 owner ruling: a
 * small gap and a signpost where a clearing's arches change type). Only the
 * slack a ring already has is redistributed: each run of arches between two
 * gates keeps its two end arches where they were (so every gate keeps its
 * clearance) and its arches stay a slot apart, so the web, its budget and
 * the converter's mirror are untouched. A ring with no gates is one run round
 * the whole circle, its first arch still at the top. A tight ring opens
 * narrower gaps or none; reserving room in the budget instead would have
 * grown clearings and the converter with them.
 */
function spreadGroups(
	angles: readonly number[],
	groups: readonly string[],
	gates: readonly number[],
	radius: number,
	sizes: PortalRingSizes,
): { angles: number[]; gaps: Omit<GroupGap, "radius">[] } {
	const n = angles.length;
	if (n < 2 || groups.length !== n || new Set(groups).size < 2)
		return { angles: [...angles], gaps: [] };
	// Clockwise from the top, the order the arches (and groups) come in.
	const fromTop = (a: number) => normalize(a + Math.PI / 2);
	const at = angles.map(fromTop);
	const gateAt = gates.map(fromTop);
	const slot = sizes.archSlotPx / radius;
	const maxGap = (sizes.archSlotPx * GROUP_GAP_SLOTS) / radius;
	const clearance = (sizes.archSlotPx + sizes.pathGatePx) / 2 / radius;
	const out = [...at];
	const gaps: Omit<GroupGap, "radius">[] = [];
	const differs = (i: number) => groups[i] !== groups[(i + 1) % n];
	const gateBetween = (i: number) => {
		const a = at[i] ?? 0;
		const span = normalize((at[(i + 1) % n] ?? 0) - a);
		return gateAt.some((g) => {
			const d = normalize(g - a);
			return d > 0 && d < span;
		});
	};
	const runs: number[][] = [];
	if (gateAt.length === 0) {
		runs.push(Array.from({ length: n }, (_, i) => i));
	} else {
		const breaks = Array.from({ length: n }, (_, i) => gateBetween(i));
		const start = breaks.indexOf(true);
		if (start < 0) return { angles: [...angles], gaps: [] };
		let run: number[] = [];
		for (let k = 1; k <= n; k++) {
			const i = (start + k) % n;
			run.push(i);
			if (breaks[i]) {
				runs.push(run);
				run = [];
			}
		}
	}
	const closed = gateAt.length === 0;
	for (const run of runs) {
		const m = run.length;
		const steps = closed ? m : m - 1;
		if (steps < 1) continue;
		const boundary = run.map((i, k) => (k < steps ? differs(i) : false));
		const b = boundary.filter(Boolean).length;
		if (b === 0) continue;
		const first = run[0] ?? 0;
		const last = run[m - 1] ?? 0;
		let start = at[first] ?? 0;
		let extent = closed ? TAU : normalize((at[last] ?? 0) - start);
		const short = steps * slot + b * maxGap - extent;
		if (!closed && short > 0) {
			// Widen into whatever the run's own gates leave beyond their
			// clearance, so an evenly spaced ring's spare grass is used too.
			const end = at[last] ?? 0;
			const back = Math.max(
				0,
				Math.min(...gateAt.map((g) => normalize(start - g))) - clearance,
			);
			const ahead = Math.max(
				0,
				Math.min(...gateAt.map((g) => normalize(g - end))) - clearance,
			);
			const takeBack = Math.min(back, Math.max(short / 2, short - ahead));
			const takeAhead = Math.min(ahead, short - takeBack);
			start -= takeBack;
			extent += takeBack + takeAhead;
		}
		const gap = Math.max(0, Math.min(maxGap, (extent - steps * slot) / b));
		const step = (extent - b * gap) / steps;
		let a = start;
		run.forEach((i, k) => {
			out[i] = a;
			if (k >= steps) return;
			if (
				boundary[k] &&
				gap * radius >= sizes.archSlotPx * GROUP_SIGN_MIN_SLOTS
			)
				gaps.push({
					angle: normalize(a + (step + gap) / 2 - Math.PI / 2),
					next: (i + 1) % n,
					widthPx: gap * radius,
				});
			a += step + (boundary[k] ? gap : 0);
		});
	}
	return { angles: out.map((a) => normalize(a - Math.PI / 2)), gaps };
}
