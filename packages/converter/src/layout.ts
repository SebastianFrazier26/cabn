import { fnv1a } from "./hash.js";

export interface LayoutTreeNode {
	id: string;
	/** This node's own weight (typically file count), excluding descendants. */
	weight: number;
	children: LayoutTreeNode[];
	/** A floor on this node's arch-ring radius (the root's, when a hero site stands inside it). */
	minRingRadius?: number;
}

export interface LayoutPosition {
	x: number;
	y: number;
}

// Halved from 900/120 (2026-09-21 world-hierarchy redesign): walking a
// multi-depth world to reach an inner cluster took too long at the original
// scale. Jitter is halved in lockstep with the ring radius so it stays the
// same fraction of ring spacing instead of overlapping neighboring rings.
// 2026-09-28: back up to 600 with the 2x world portal arches — a weight-1
// clearing's estimatedClearingRadius() is now 270px, so a parent/child pair
// needs 600px (2x270 + CLEARING_GAP_PX) and a 450px ring had separateClusters()
// shoving every depth-1 cluster off its ring. Walks are ~33% longer in px,
// but everything along them is drawn 2x larger, so they read about the same.
// 2026-11-17: there are no fixed rings any more, so this is only the floor
// for solveRadii()'s search steps; real distances come from the clearings.
const RING_RADIUS_PER_DEPTH = 600;
const JITTER_RANGE = 60;
const OPEN_STEP_PX = 100;
const OPEN_STEP_BUDGET = 400;
// A clearing keeps this much beyond its radius inside its wedge: jitter moves
// a node up to ~85px, and the wedge is what keeps neighbors off each other.
// Paths are tested against a slightly smaller margin so a clear radius
// always exists.
const WEDGE_MARGIN_PX = 90;
const PATH_MARGIN_PX = 80;
// A child far to the side of a parent that is itself far out can have no clear
// radius at all; past this multiple of its own radius it stays put instead of
// flying off, and the separation guard takes over.
const MAX_PATH_PUSH = 4;

// mulberry32 — small seeded PRNG. Determinism (same tree -> same layout every
// run) requires seeding from the cluster path, never from Date.now() or
// insertion order.
function mulberry32(seed: number): () => number {
	let a = seed;
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function jitter(id: string): LayoutPosition {
	const rand = mulberry32(fnv1a(id));
	return {
		x: (rand() * 2 - 1) * JITTER_RANGE,
		y: (rand() * 2 - 1) * JITTER_RANGE,
	};
}

function ringMinRadius(node: LayoutTreeNode): number {
	return Math.max(PORTAL_RING_MIN_RADIUS_PX, node.minRingRadius ?? 0);
}

interface NodeInfo {
	node: LayoutTreeNode;
	depth: number;
	parent: NodeInfo | undefined;
	children: NodeInfo[];
	clearingRadius: number;
	/** Angular slice of the full circle this node's subtree owns. */
	sectorStart: number;
	sectorEnd: number;
}

function collectInfo(
	node: LayoutTreeNode,
	depth: number,
	parent: NodeInfo | undefined,
	out: NodeInfo[],
	degree: ReadonlyMap<string, number> | undefined,
): NodeInfo {
	const clearingRadius = estimatedClearingRadius(
		Math.max(node.weight, 0),
		degree?.get(node.id) ?? node.children.length + (parent ? 1 : 0),
		ringMinRadius(node),
	);
	const info: NodeInfo = {
		node,
		depth,
		parent,
		children: [],
		clearingRadius,
		sectorStart: 0,
		sectorEnd: 0,
	};
	out.push(info);
	info.children = node.children.map((child) =>
		collectInfo(child, depth + 1, info, out, degree),
	);
	return info;
}

/**
 * Distance from the origin for every node: the parent's distance plus
 * parent radius + own radius + the gap + `extra`, so each parent/child pair
 * sits the same edge-to-edge distance apart whatever its siblings or cousins
 * look like. A big cluster on one branch no longer pushes unrelated branches
 * outward the way a shared ring radius did.
 */
function nodeRadii(
	rootInfo: NodeInfo,
	extra: readonly number[],
): Map<NodeInfo, number> {
	const radiusOf = new Map<NodeInfo, number>([[rootInfo, 0]]);
	const walk = (info: NodeInfo): void => {
		const radius = radiusOf.get(info) ?? 0;
		for (const child of info.children) {
			radiusOf.set(
				child,
				radius +
					info.clearingRadius +
					child.clearingRadius +
					CLEARING_GAP_PX +
					(extra[child.depth] ?? 0),
			);
			walk(child);
		}
	};
	walk(rootInfo);
	return radiusOf;
}

/**
 * A node's own clearing, plus WEDGE_MARGIN_PX, must sit inside its angular
 * wedge. Two nodes in different wedges then never overlap and a path inside
 * one wedge never meets a clearing of another, wherever on the plane each
 * lies: that is what lets nodes sit at different distances from the origin
 * without a shared ring keeping them apart.
 */
function wedgeAngle(info: NodeInfo, radius: number): number {
	const half = info.clearingRadius + WEDGE_MARGIN_PX;
	return 2 * Math.asin(Math.min(1, half / Math.max(radius, half)));
}

function wedgeRadius(info: NodeInfo, angle: number): number {
	const half = info.clearingRadius + WEDGE_MARGIN_PX;
	return angle >= Math.PI ? 0 : half / Math.sin(angle / 2);
}

/**
 * Angle (radians) a subtree must own so its nodes fit side by side: the node
 * itself on its own radius, or all its children's subtrees together,
 * whichever is wider. The old model measured this as arc length, which
 * implicitly put every leaf descendant on one circle; in angle, a node
 * farther out needs less because the same arc spans fewer radians.
 */
function angleDemand(
	info: NodeInfo,
	radiusOf: Map<NodeInfo, number>,
	memo: Map<NodeInfo, number>,
): number {
	const own = wedgeAngle(info, radiusOf.get(info) ?? 1);
	let below = 0;
	for (const child of info.children)
		below += angleDemand(child, radiusOf, memo);
	const demand = Math.max(own, below);
	memo.set(info, demand);
	return demand;
}

/**
 * Whether the path from the parent to `child` stays clear of every sibling's
 * clearing, and `child`'s clearing stays clear of every sibling's path, when
 * `child` sits at `radius` and the siblings at their current radii. A child
 * far to the side of a parent that is close in radially is reached by a path
 * that runs along the arc and grazes the siblings between.
 */
function pathClearOfSiblings(
	parentX: number,
	parentY: number,
	child: NodeInfo,
	radius: number,
	siblings: readonly NodeInfo[],
	radiusOf: Map<NodeInfo, number>,
): boolean {
	const at = (info: NodeInfo, r: number) => {
		const angle = (info.sectorStart + info.sectorEnd) / 2;
		return { x: Math.cos(angle) * r, y: Math.sin(angle) * r };
	};
	const grazes = (
		end: { x: number; y: number },
		clearing: { x: number; y: number },
		reach: number,
	) => {
		const dx = end.x - parentX;
		const dy = end.y - parentY;
		const lengthSq = dx * dx + dy * dy;
		const t =
			lengthSq > 0
				? Math.max(
						0,
						Math.min(
							1,
							((clearing.x - parentX) * dx + (clearing.y - parentY) * dy) /
								lengthSq,
						),
					)
				: 0;
		return (
			Math.hypot(
				clearing.x - (parentX + t * dx),
				clearing.y - (parentY + t * dy),
			) < reach
		);
	};
	const own = at(child, radius);
	for (const sibling of siblings) {
		if (sibling === child) continue;
		const other = at(sibling, radiusOf.get(sibling) ?? 0);
		if (grazes(own, other, sibling.clearingRadius + PATH_MARGIN_PX))
			return false;
		if (grazes(other, own, child.clearingRadius + PATH_MARGIN_PX)) return false;
	}
	return true;
}

/**
 * solveRadii() lengthens whole depths until the angle fits, so nodes that sit
 * in roomy wedges are still farther out than they need to be. With the wedges
 * fixed, a node only has to be one step beyond its parent and far enough out
 * that its own wedge, and (one step further in) each descendant's wedge, hold
 * their clearings. The `solved` radius caps the floor: it is always enough, and
 * a larger radius only widens what a wedge can hold. Siblings share a parent,
 * so their radii are then pushed out one at a time until no path grazes a
 * sibling's clearing.
 */
function tighten(
	rootInfo: NodeInfo,
	solved: Map<NodeInfo, number>,
): Map<NodeInfo, number> {
	const step = (parent: NodeInfo, child: NodeInfo) =>
		parent.clearingRadius + child.clearingRadius + CLEARING_GAP_PX;
	const floor = new Map<NodeInfo, number>();
	const lift = (info: NodeInfo): number => {
		const arc = info.sectorEnd - info.sectorStart;
		let min = arc > 0 ? wedgeRadius(info, arc) : 0;
		for (const child of info.children)
			min = Math.max(min, lift(child) - step(info, child));
		floor.set(info, min);
		return min;
	};
	lift(rootInfo);
	const radiusOf = new Map<NodeInfo, number>([[rootInfo, 0]]);
	const angleOf = (info: NodeInfo) => (info.sectorStart + info.sectorEnd) / 2;
	const walk = (info: NodeInfo): void => {
		const radius = radiusOf.get(info) ?? 0;
		const from = angleOf(info);
		for (const child of info.children)
			radiusOf.set(
				child,
				Math.max(
					radius + step(info, child),
					Math.min(solved.get(child) ?? 0, floor.get(child) ?? 0),
				),
			);
		const px = Math.cos(from) * radius;
		const py = Math.sin(from) * radius;
		if (info.children.length > 1) {
			for (const child of info.children) {
				const clear = (r: number) =>
					pathClearOfSiblings(px, py, child, r, info.children, radiusOf);
				const start = radiusOf.get(child) ?? 0;
				if (clear(start)) continue;
				let lo = start;
				let hi = start * 2 + RING_RADIUS_PER_DEPTH;
				const limit = start * MAX_PATH_PUSH;
				while (!clear(hi) && hi < limit) {
					lo = hi;
					hi *= 2;
				}
				if (!clear(hi)) continue;
				for (let i = 0; i < 30; i++) {
					const mid = (lo + hi) / 2;
					if (clear(mid)) hi = mid;
					else lo = mid;
				}
				radiusOf.set(child, hi);
			}
		}
		for (const child of info.children) walk(child);
	};
	walk(rootInfo);
	return radiusOf;
}

/**
 * Opens the rings only where the tree is actually crowded. Start with every
 * edge at the bare minimum gap; while the angle demand overflows a full
 * circle, lengthen the edges into whichever depth buys the most relief per
 * edge lengthened (a ring that holds many nodes is worth opening, a ring of
 * three is not). Ties break toward the shallower depth, so the whole
 * procedure is deterministic. If the step budget runs out, a uniform
 * bisection finishes the job so the result always fits.
 */
function solveRadii(
	rootInfo: NodeInfo,
	infos: NodeInfo[],
): {
	radiusOf: Map<NodeInfo, number>;
	demand: Map<NodeInfo, number>;
} {
	const maxDepth = infos.reduce((m, i) => Math.max(m, i.depth), 0);
	const edgesAt = new Array<number>(maxDepth + 1).fill(0);
	for (const info of infos)
		edgesAt[info.depth] = (edgesAt[info.depth] ?? 0) + 1;
	const attempt = (extra: readonly number[]) => {
		const radiusOf = nodeRadii(rootInfo, extra);
		const demand = new Map<NodeInfo, number>();
		let total = 0;
		for (const child of rootInfo.children)
			total += angleDemand(child, radiusOf, demand);
		return { radiusOf, demand, total };
	};
	const extra = new Array<number>(maxDepth + 1).fill(0);
	let current = attempt(extra);
	for (let step = 0; step < OPEN_STEP_BUDGET; step++) {
		if (current.total <= Math.PI * 2) return current;
		let bestDepth = -1;
		let bestValue = 0;
		let best = current;
		for (let depth = 1; depth <= maxDepth; depth++) {
			extra[depth] = (extra[depth] ?? 0) + OPEN_STEP_PX;
			const trial = attempt(extra);
			extra[depth] = (extra[depth] ?? 0) - OPEN_STEP_PX;
			const value =
				(current.total - trial.total) /
				((edgesAt[depth] ?? 1) * (2 * (extra[depth] ?? 0) + OPEN_STEP_PX));
			if (value > bestValue) {
				bestValue = value;
				bestDepth = depth;
				best = trial;
			}
		}
		if (bestDepth < 0) break;
		extra[bestDepth] = (extra[bestDepth] ?? 0) + OPEN_STEP_PX;
		current = best;
	}
	const base = extra.slice();
	const uniform = (more: number) =>
		attempt(base.map((e, depth) => (depth === 0 ? 0 : e + more)));
	let lo = 0;
	let hi = RING_RADIUS_PER_DEPTH;
	while (uniform(hi).total > Math.PI * 2) {
		lo = hi;
		hi *= 2;
	}
	for (let i = 0; i < 40; i++) {
		const mid = (lo + hi) / 2;
		if (uniform(mid).total > Math.PI * 2) lo = mid;
		else hi = mid;
	}
	return uniform(hi);
}

// 2026-09-28 playtest round 2 ("portals are still spaced kind of weirdly"):
// slices used to be proportional to raw file count, so a one-file directory
// got a sliver next to a busy sibling and enforceMinimumSeparation() then
// shoved the crowded ones outward along arbitrary axes. Slicing by the angle
// each subtree demands gives equal-footprint siblings equal angles; spare
// angle is shared out in the same proportion.
function assignSectors(info: NodeInfo, demand: Map<NodeInfo, number>): void {
	const total = info.children.reduce((sum, c) => sum + (demand.get(c) ?? 0), 0);
	const span = info.sectorEnd - info.sectorStart;
	let cursor = info.sectorStart;
	for (const child of info.children) {
		const slice = total > 0 ? ((demand.get(child) ?? 0) / total) * span : 0;
		child.sectorStart = cursor;
		child.sectorEnd = cursor + slice;
		cursor += slice;
		assignSectors(child, demand);
	}
}

// The required gap between two clusters isn't one flat number — a cluster
// with 40 files needs a much bigger clearing (to fit that many portal arches
// without them overlapping) than one with 2. This mirrors the engine's
// clearing size (weight here is file count, what WorldScene calls
// cluster.portalIds.length) — deliberately duplicated rather than imported:
// converter has no other reason to depend on the engine package.
//
// 2026-09-28 (round 2): a clearing also has to leave a gap in its arch ring
// for every path that leaves it (the engine's systems/portalRing.ts keeps
// arches off path ribbons), so its ring radius depends on the cluster's path
// count ("degree": its children plus the path in from its parent) as well as
// its file count. This is portalRing.ts's portalRingBaseRadius(), duplicated
// for the reason above.
//
// 2026-12-21 (owner ruling on PR #58, "a and b"): the engine no longer grows
// a ring past this budget; arches that don't fit the outer ring go on inner
// rings, a spider web (portalRingBudgetRadius estimates it). The budget
// itself (clusterBudgetRadius) is worked out from the laid-out positions in
// computeLayout(): the real angles of a hub's paths, and gates where other
// clusters' roads pass through the clearing. Each function below mirrors
// the engine's systems/portalRing.ts one of the same name;
// engine/tests/portalRing.test.ts checks they agree.
const ARCH_SLOT_PX = 192; // PORTAL_ARCH_FRAME_SIZE (256) * WORLD_PORTAL_SCALE (0.75), render/scale.ts
const PATH_GATE_PX = 96;
const PORTAL_RING_MIN_RADIUS_PX = 180;
export const WEB_INNER_MIN_RADIUS_PX = 360;
const CLEARING_OUTER_MARGIN_PX = 90;
export const CLEARING_GAP_PX = 60; // visible gap between two clearings' *edges*, not just their centers
// The engine's systems/heroPortal.ts HERO_ROOT_MIN_RING_RADIUS_PX: a hero
// site arch stands 192px from the bonfire, so the root's ring keeps one arch
// slot (192px) beyond it.
export const HERO_ROOT_MIN_RING_RADIUS_PX = 384;

export function portalRingBaseRadius(
	portalCount: number,
	pathCount: number,
	minRadius: number = PORTAL_RING_MIN_RADIUS_PX,
): number {
	if (portalCount <= 0) return minRadius;
	const circumference =
		pathCount <= 0
			? portalCount * ARCH_SLOT_PX
			: pathCount *
				(Math.ceil(portalCount / pathCount) * ARCH_SLOT_PX + PATH_GATE_PX);
	return Math.max(minRadius, circumference / (Math.PI * 2));
}

export function webRingRadii(
	outer: number,
	minRadius: number = PORTAL_RING_MIN_RADIUS_PX,
): number[] {
	const gap = ARCH_SLOT_PX + PATH_GATE_PX;
	const inner = Math.max(WEB_INNER_MIN_RADIUS_PX, minRadius);
	const radii = [outer];
	for (let r = outer - gap; r >= inner; r -= gap) radii.push(r);
	return radii;
}

function estimatedRingCapacity(radius: number, gateCount: number): number {
	const circumference = Math.PI * 2 * radius;
	if (gateCount <= 0) return Math.floor(circumference / ARCH_SLOT_PX);
	return (
		gateCount *
		Math.max(
			0,
			Math.floor((circumference / gateCount - PATH_GATE_PX) / ARCH_SLOT_PX),
		)
	);
}

const BUDGET_SEARCH_STEPS = 50;

export function portalRingBudgetRadius(
	portalCount: number,
	gateCount: number,
	minRadius: number = PORTAL_RING_MIN_RADIUS_PX,
): number {
	if (portalCount <= 0) return minRadius;
	const fits = (outer: number) =>
		webRingRadii(outer, minRadius).reduce(
			(sum, r) => sum + estimatedRingCapacity(r, gateCount),
			0,
		) >= portalCount;
	if (fits(minRadius)) return minRadius;
	let lo = minRadius;
	let hi = portalRingBaseRadius(portalCount, gateCount, minRadius) + 1;
	for (let i = 0; i < BUDGET_SEARCH_STEPS; i++) {
		const mid = (lo + hi) / 2;
		if (fits(mid)) hi = mid;
		else lo = mid;
	}
	return hi;
}

export interface LayoutRoad {
	from: LayoutPosition;
	to: LayoutPosition;
}

function distanceToSegment(p: LayoutPosition, road: LayoutRoad): number {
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

// Ring sampling step (px of arc) when finding where a passing road blocks it.
const ROAD_SAMPLE_PX = 8;

function throughRoadGateAngles(
	center: LayoutPosition,
	radius: number,
	roads: readonly LayoutRoad[],
): number[] {
	const TAU = Math.PI * 2;
	const normalize = normalizeAngle;
	const clearance = (ARCH_SLOT_PX + PATH_GATE_PX) / 2;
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

function gatedCapacity(gates: readonly number[], radius: number): number {
	if (gates.length === 0)
		return Math.floor((Math.PI * 2 * radius) / ARCH_SLOT_PX);
	let capacity = 0;
	gates.forEach((start, i) => {
		const end =
			i + 1 < gates.length
				? (gates[i + 1] ?? 0)
				: (gates[0] ?? 0) + Math.PI * 2;
		capacity += Math.floor(
			Math.max(0, (end - start) * radius - PATH_GATE_PX) / ARCH_SLOT_PX,
		);
	});
	return capacity;
}

function normalizeAngle(angle: number): number {
	const TAU = Math.PI * 2;
	return ((angle % TAU) + TAU) % TAU;
}

function webGates(
	pathAnglesRad: readonly number[],
	center: LayoutPosition,
	radius: number,
	throughRoads: readonly LayoutRoad[],
): number[] {
	return [
		...new Set([
			...pathAnglesRad.map(normalizeAngle),
			...throughRoadGateAngles(center, radius, throughRoads),
		]),
	].sort((a, b) => a - b);
}

const BUDGET_STEP_PX = 4;
const BUDGET_MAX_STEPS = 2000;

export function clusterBudgetRadius(
	portalCount: number,
	pathAnglesRad: readonly number[],
	center: LayoutPosition,
	throughRoads: readonly LayoutRoad[],
	minRadius: number = PORTAL_RING_MIN_RADIUS_PX,
): number {
	let radius = portalRingBudgetRadius(
		portalCount,
		new Set(pathAnglesRad.map(normalizeAngle)).size,
		minRadius,
	);
	if (portalCount <= 0) return radius;
	for (let step = 0; step < BUDGET_MAX_STEPS; step++) {
		let held = 0;
		for (const r of webRingRadii(radius, minRadius))
			held += gatedCapacity(
				webGates(pathAnglesRad, center, r, throughRoads),
				r,
			);
		if (held >= portalCount) return radius;
		radius += BUDGET_STEP_PX;
	}
	return radius;
}

// This is the clearing ellipse's half-WIDTH. Since 2026-09-29 the engine
// grows the half-height past it until the arches fit (clearingFit.ts), by at
// most CLEARING_HEIGHT_OVERSHOOT_PX. Positions stay spaced by the width
// alone, here and in shadowLayout.ts, so no cluster moved; two overshoots
// still fit inside CLEARING_GAP_PX (clearingFit.test.ts checks both).
export const CLEARING_HEIGHT_OVERSHOOT_PX = 18;

export function estimatedClearingRadius(
	portalCount: number,
	pathCount: number,
	minRadius: number = PORTAL_RING_MIN_RADIUS_PX,
): number {
	return (
		portalRingBudgetRadius(portalCount, pathCount, minRadius) +
		CLEARING_OUTER_MARGIN_PX
	);
}

// A single pass only closes half the deficit between any one pair, and
// resolving one pair can nudge others back under the minimum — dense inputs
// (e.g. 20+ siblings sharing one ring) need more than a couple of passes to
// actually converge. 60 passes is still trivial work (O(n^2) per pass, and n
// is a cluster count — tens, not thousands) and empirically converges for
// every case this algorithm is actually exercised against (see layout.test.ts's
// many-siblings test).
const SEPARATION_PASSES = 60;

/**
 * Post-placement relaxation: a few fixed passes pushing any two cluster
 * centers closer than their combined clearing radii (+ a fixed gap) apart
 * directly away from each other, split evenly between them. A fixed pass
 * count (not "until stable") keeps this a bounded, deterministic amount of
 * work regardless of how a pathological input might oscillate. `rootId` is
 * never moved — every path/portal position in the engine is ultimately
 * relative to the root sitting at the origin.
 */
function enforceMinimumSeparation(
	out: Map<string, LayoutPosition>,
	requiredGap: Map<string, number>,
	rootId: string,
): void {
	const ids = [...out.keys()].sort();

	for (let pass = 0; pass < SEPARATION_PASSES; pass++) {
		for (let i = 0; i < ids.length; i++) {
			for (let j = i + 1; j < ids.length; j++) {
				const idA = ids[i];
				const idB = ids[j];
				if (idA === undefined || idB === undefined) continue;
				const a = out.get(idA);
				const b = out.get(idB);
				if (!a || !b) continue;

				const minSeparation =
					(requiredGap.get(idA) ?? PORTAL_RING_MIN_RADIUS_PX) +
					(requiredGap.get(idB) ?? PORTAL_RING_MIN_RADIUS_PX) +
					CLEARING_GAP_PX;

				const dx = b.x - a.x;
				const dy = b.y - a.y;
				const dist = Math.hypot(dx, dy);
				if (dist >= minSeparation) continue;

				// Exact-coincidence fallback (astronomically unlikely given each id
				// gets its own jitter, but 0/0 would otherwise produce NaN
				// positions): push along the x-axis, direction picked from id
				// order so it's still deterministic rather than arbitrary.
				const push = (minSeparation - dist) / 2;
				const ux = dist > 0 ? dx / dist : idA < idB ? -1 : 1;
				const uy = dist > 0 ? dy / dist : 0;
				if (idA !== rootId)
					out.set(idA, { x: a.x - ux * push, y: a.y - uy * push });
				if (idB !== rootId)
					out.set(idB, { x: b.x + ux * push, y: b.y + uy * push });
			}
		}
	}
}

export interface LayoutEdge {
	from: string;
	to: string;
}

// Each pass can only grow a clearing; the published worlds settle within
// four (measured 2026-12-21). The cap only bounds a pathological input.
const ROAD_BUDGET_PASSES = 12;

/**
 * Grows each clearing to its engine budget at the current positions (its
 * paths' real angles, and the roads passing through it without ending
 * there) and re-spaces until no clearing grows: the engine then works out
 * the same budgets from the same positions.
 */
function budgetClearings(
	out: Map<string, LayoutPosition>,
	requiredGap: Map<string, number>,
	infos: readonly NodeInfo[],
	edges: readonly LayoutEdge[],
	rootId: string,
): void {
	for (let pass = 0; pass < ROAD_BUDGET_PASSES; pass++) {
		let grew = false;
		for (const info of infos) {
			const id = info.node.id;
			const center = out.get(id);
			if (!center) continue;
			const roads: LayoutRoad[] = [];
			const pathAngles: number[] = [];
			for (const e of edges) {
				const from = out.get(e.from);
				const to = out.get(e.to);
				if (!from || !to) continue;
				if (e.from === id || e.to === id) {
					const other = e.from === id ? to : from;
					pathAngles.push(Math.atan2(other.y - center.y, other.x - center.x));
				} else roads.push({ from, to });
			}
			const needed =
				clusterBudgetRadius(
					Math.max(info.node.weight, 0),
					pathAngles,
					center,
					roads,
					ringMinRadius(info.node),
				) + CLEARING_OUTER_MARGIN_PX;
			if (needed > (requiredGap.get(id) ?? 0)) {
				requiredGap.set(id, needed);
				grew = true;
			}
		}
		if (!grew) return;
		enforceMinimumSeparation(out, requiredGap, rootId);
	}
}

/**
 * Pure: identical tree in -> identical positions out, every time. `edges`
 * are the world's actual paths (annex trails included), when the caller has
 * them: clearings are then sized for their real path count and for the
 * roads that pass through them.
 */
export function computeLayout(
	root: LayoutTreeNode,
	edges?: readonly LayoutEdge[],
): Map<string, LayoutPosition> {
	let degree: Map<string, number> | undefined;
	if (edges) {
		degree = new Map();
		for (const e of edges) {
			degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
			degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
		}
	}
	const infos: NodeInfo[] = [];
	const rootInfo = collectInfo(root, 0, undefined, infos, degree);
	const infoOf = new Map(infos.map((i) => [i.node, i]));
	const { radiusOf: solved, demand } = solveRadii(rootInfo, infos);
	rootInfo.sectorStart = 0;
	rootInfo.sectorEnd = Math.PI * 2;
	assignSectors(rootInfo, demand);
	const radiusOf = tighten(rootInfo, solved);

	const out = new Map<string, LayoutPosition>();
	const requiredGap = new Map<string, number>();
	// Preorder (root first, children in input order) so Map iteration order
	// matches the old recursive placement — the snapshot records it.
	const visit = (node: LayoutTreeNode): void => {
		const info = infoOf.get(node);
		if (!info) return;
		requiredGap.set(node.id, info.clearingRadius);
		if (info.depth === 0) {
			out.set(node.id, { x: 0, y: 0 });
		} else {
			const radius = radiusOf.get(info) ?? info.depth * RING_RADIUS_PER_DEPTH;
			// Math.cos/Math.sin determinism is scoped to a single JS engine: V8
			// gives byte-identical output run to run (what our snapshot/byte-
			// stability tests rely on), but a different engine's last-ulp trig
			// rounding could disagree. Not a concern until worlds are compared
			// or hashed across engines.
			const j = jitter(node.id);
			const angle = (info.sectorStart + info.sectorEnd) / 2;
			out.set(node.id, {
				x: Math.cos(angle) * radius + j.x,
				y: Math.sin(angle) * radius + j.y,
			});
		}
		for (const child of node.children) visit(child);
	};
	visit(root);
	enforceMinimumSeparation(out, requiredGap, root.id);
	if (edges) budgetClearings(out, requiredGap, infos, edges, root.id);
	return out;
}
