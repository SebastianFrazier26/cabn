import { fnv1a } from "./hash.js";

export interface LayoutTreeNode {
	id: string;
	/** This node's own weight (typically file count), excluding descendants. */
	weight: number;
	children: LayoutTreeNode[];
	/** A floor on this node's arch-ring radius (the root's, when a hero site stands inside it). */
	minRingRadius?: number;
	/** On an overflow shard: the sibling (or, for the root's own shards, the parent) it splits from, joined to it by a trail. */
	annexOf?: string;
}

export interface LayoutPosition {
	x: number;
	y: number;
}

// Jitter keeps a row of clearings from reading as a ruled grid. Every
// spacing below reserves it on both sides, and the clearance checks run on
// the jittered positions themselves.
const JITTER_RANGE = 60;
// A path keeps this far off every clearing it does not join: the clearing
// radius already includes the 90px outer margin, and an arch at the ring
// pokes ~6px past it, so 80 leaves a road ribbon's half-width and some grass.
const PATH_MARGIN_PX = 80;
const ROW_STEP_PX = 20;
// estimatedClearingRadius() assumes a clearing's paths leave it evenly
// spread. In rows they leave up, down and sideways, and the engine's
// portalRing.ts grows a ring 6% at a time until its arches fit between them
// (cabn's own src/systems grew 1,299 -> 1,377px), so rows space clearings
// for two such steps.
const RING_GROWTH_ALLOWANCE = 0.12;
// Rows never sit closer than this even where nothing in them shares width
// with the row before, so a row still reads as a row.
const MIN_ROW_STEP_PX = 600;
const ROW_DOUBLINGS = 24;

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

interface PlacedNode {
	id: string;
	radius: number;
	/** Half the width a node reserves in its row: its clearing, half the gap, and the jitter either way. */
	half: number;
	jitter: LayoutPosition;
	/** Signed row: 0 is the root's, positive below it, negative above. */
	row: number;
	x: number;
	y: number;
}

/**
 * A directory's clearing plus its overflow shards: the annexes stand right
 * beside it in its row (the first to the right, the second to the left), so
 * the trail to each one crosses no other clearing. Any further annexes
 * become its first children, one row on.
 */
interface Unit {
	main: PlacedNode;
	right: PlacedNode | undefined;
	left: PlacedNode | undefined;
	children: Unit[];
	/** The main clearing's x relative to its parent unit's main, then absolute once placed. */
	x: number;
}

/** Per relative row, the leftmost and rightmost reserved extent, relative to the subtree's main clearing. */
interface Contour {
	left: number[];
	right: number[];
}

function clearingRadiusOf(node: LayoutTreeNode, hasParent: boolean): number {
	return Math.max(
		estimatedClearingRadius(
			Math.max(node.weight, 0),
			node.children.length + (hasParent ? 1 : 0),
		),
		(node.minRingRadius ?? 0) + CLEARING_OUTER_MARGIN_PX,
	);
}

function buildUnits(
	node: LayoutTreeNode,
	annexes: LayoutTreeNode[],
	hasParent: boolean,
	all: PlacedNode[],
): Unit {
	const placed = (n: LayoutTreeNode, parented: boolean): PlacedNode => {
		const radius =
			clearingRadiusOf(n, parented) * (1 + RING_GROWTH_ALLOWANCE) -
			CLEARING_OUTER_MARGIN_PX * RING_GROWTH_ALLOWANCE;
		const p: PlacedNode = {
			id: n.id,
			radius,
			half: radius + CLEARING_GAP_PX / 2 + JITTER_RANGE,
			jitter: jitter(n.id),
			row: 0,
			x: 0,
			y: 0,
		};
		all.push(p);
		return p;
	};
	const main = placed(node, hasParent);
	const [first, second, ...rest] = annexes;
	const right = first ? placed(first, true) : undefined;
	const left = second ? placed(second, true) : undefined;
	const annexesOf = new Map<string, LayoutTreeNode[]>();
	for (const child of node.children) {
		if (child.annexOf === undefined || child.annexOf === node.id) continue;
		if (!node.children.some((c) => c.id === child.annexOf)) continue;
		const list = annexesOf.get(child.annexOf) ?? [];
		list.push(child);
		annexesOf.set(child.annexOf, list);
	}
	const siblingIds = new Set(node.children.map((c) => c.id));
	const children: Unit[] = rest
		.map((extra) => buildUnits(extra, [], true, all))
		.concat(
			node.children
				.filter(
					(c) =>
						c.annexOf === undefined ||
						(c.annexOf !== node.id && !siblingIds.has(c.annexOf)),
				)
				.map((c) => buildUnits(c, annexesOf.get(c.id) ?? [], true, all)),
		);
	return { main, right, left, children: outermostLargest(children), x: 0 };
}

/**
 * A road to a far child crosses the row above every sibling that stands
 * between it and the parent, and the bigger those siblings are the steeper
 * it has to drop to clear them, which pushes the whole row down. So the
 * widest blocks go to the two ends of the row and the small ones in the
 * middle, under the parent. Ties keep input order, so it stays deterministic.
 */
function outermostLargest(units: Unit[]): Unit[] {
	const width = (u: Unit) => {
		const e = unitExtent(u);
		return e.right - e.left;
	};
	const ranked = units
		.map((unit, index) => ({ unit, index, width: width(unit) }))
		.sort((a, b) => b.width - a.width || a.index - b.index);
	const left: Unit[] = [];
	const right: Unit[] = [];
	ranked.forEach(({ unit }, i) => {
		if (i % 2 === 0) left.push(unit);
		else right.unshift(unit);
	});
	return [...left, ...right];
}

function unitExtent(unit: Unit): { left: number; right: number } {
	const h = unit.main.half;
	return {
		left: -h - 2 * (unit.left?.half ?? 0),
		right: h + 2 * (unit.right?.half ?? 0),
	};
}

/**
 * Packs subtrees left to right, each pushed just far enough that in every
 * row they share it clears everything packed before it. This is what lets
 * neighbouring folders share rows: a short subtree tucks in under a wide
 * neighbour's shallow rows instead of claiming a column of its own all the
 * way down. Returns each subtree's offset and the forest's contour.
 */
function packForest(units: readonly Unit[]): {
	offsets: number[];
	contour: Contour;
} {
	const contour: Contour = { left: [], right: [] };
	const offsets: number[] = [];
	for (const unit of units) {
		const own = layoutSubtree(unit);
		let shift = 0;
		if (offsets.length > 0) {
			shift = Number.NEGATIVE_INFINITY;
			const shared = Math.min(own.left.length, contour.right.length);
			for (let k = 0; k < shared; k++)
				shift = Math.max(shift, (contour.right[k] ?? 0) - (own.left[k] ?? 0));
			if (shared === 0) shift = contour.right[0] ?? 0;
		}
		offsets.push(shift);
		for (let k = 0; k < own.left.length; k++) {
			const l = (own.left[k] ?? 0) + shift;
			const r = (own.right[k] ?? 0) + shift;
			contour.left[k] = Math.min(contour.left[k] ?? l, l);
			contour.right[k] = Math.max(contour.right[k] ?? r, r);
		}
	}
	return { offsets, contour };
}

/** Lays a subtree out below its main clearing (sets each child unit's relative x) and returns its contour. */
function layoutSubtree(unit: Unit): Contour {
	const own = unitExtent(unit);
	if (unit.children.length === 0)
		return { left: [own.left], right: [own.right] };
	const { offsets, contour } = packForest(unit.children);
	const center = ((offsets[0] ?? 0) + (offsets[offsets.length - 1] ?? 0)) / 2;
	unit.children.forEach((child, i) => {
		child.x = (offsets[i] ?? 0) - center;
	});
	return {
		left: [own.left, ...contour.left.map((v) => v - center)],
		right: [own.right, ...contour.right.map((v) => v - center)],
	};
}

function forestWidth(units: readonly Unit[]): number {
	if (units.length === 0) return 0;
	const { contour } = packForest(units);
	let width = 0;
	for (let k = 0; k < contour.left.length; k++)
		width = Math.max(width, (contour.right[k] ?? 0) - (contour.left[k] ?? 0));
	return width;
}

function placeUnit(
	unit: Unit,
	x: number,
	row: number,
	direction: number,
): void {
	unit.x = x;
	unit.main.x = x;
	unit.main.row = row;
	if (unit.right) {
		unit.right.x = x + unit.main.half + unit.right.half;
		unit.right.row = row;
	}
	if (unit.left) {
		unit.left.x = x - unit.main.half - unit.left.half;
		unit.left.row = row;
	}
	for (const child of unit.children)
		placeUnit(child, x + child.x, row + direction, direction);
}

interface Edge {
	a: PlacedNode;
	b: PlacedNode;
}

function edgesOf(unit: Unit, out: Edge[]): Edge[] {
	if (unit.right) out.push({ a: unit.main, b: unit.right });
	if (unit.left) out.push({ a: unit.main, b: unit.left });
	for (const child of unit.children) {
		out.push({ a: unit.main, b: child.main });
		edgesOf(child, out);
	}
	return out;
}

const px = (n: PlacedNode) => n.x + n.jitter.x;
const py = (n: PlacedNode) => n.y + n.jitter.y;

function segmentDistance(w: PlacedNode, e: Edge): number {
	const at = (n: PlacedNode) => ({ x: px(n), y: py(n) });
	const a = at(e.a);
	const b = at(e.b);
	const p = at(w);
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const lengthSq = dx * dx + dy * dy;
	const t =
		lengthSq > 0
			? Math.max(
					0,
					Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq),
				)
			: 0;
	return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Sets each row's height, nearest the root first, one half at a time. A row
 * goes no closer than keeps every clearing in it clear of every clearing
 * already placed (only clearings that share some width need the vertical
 * room), then steps outward until no road into it, or along it, passes
 * within PATH_MARGIN_PX of a clearing it does not join, and no road already
 * placed passes that close to one of its clearings.
 */
function placeRows(
	rows: PlacedNode[][],
	direction: number,
	placed: PlacedNode[],
	edges: Edge[],
): void {
	const placedEdges = edges.filter(
		(e) => placed.includes(e.a) && placed.includes(e.b),
	);
	let previous = 0;
	for (const row of rows) {
		let start = previous + MIN_ROW_STEP_PX;
		for (const b of row) {
			for (const a of placed) {
				const need = a.radius + b.radius + CLEARING_GAP_PX + 2 * JITTER_RANGE;
				const dx = Math.abs(a.x - b.x);
				if (dx >= need) continue;
				start = Math.max(
					start,
					direction * a.y + Math.sqrt(need * need - dx * dx),
				);
			}
		}
		const inRow = new Set(row);
		const incoming = edges.filter(
			(e) =>
				(inRow.has(e.a) || inRow.has(e.b)) &&
				(inRow.has(e.a) || placed.includes(e.a)) &&
				(inRow.has(e.b) || placed.includes(e.b)),
		);
		const candidates = [...placed, ...row];
		const clear = () =>
			incoming.every((e) =>
				candidates.every(
					(w) =>
						w === e.a ||
						w === e.b ||
						segmentDistance(w, e) >= w.radius + PATH_MARGIN_PX,
				),
			) &&
			placedEdges.every((e) =>
				row.every((w) => segmentDistance(w, e) >= w.radius + PATH_MARGIN_PX),
			);
		const clearAt = (value: number) => {
			for (const n of row) n.y = direction * value;
			return clear();
		};
		let y = start;
		if (!clearAt(y)) {
			// Moving a row outward only takes its clearings further from roads
			// already laid and makes the roads into it steeper, so the clear
			// heights form one run: double out to a clear one, then bisect.
			let lo = y;
			let hi = y + ROW_STEP_PX;
			for (let i = 0; i < ROW_DOUBLINGS && !clearAt(hi); i++) {
				lo = hi;
				hi = y + (hi - y) * 2;
			}
			while (hi - lo > ROW_STEP_PX) {
				const mid = (lo + hi) / 2;
				if (clearAt(mid)) hi = mid;
				else lo = mid;
			}
			y = hi;
			clearAt(y);
		}
		previous = y;
		placed.push(...row);
		placedEdges.push(...incoming);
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
// for the reason above; the engine may still grow a ring past it when a
// cluster's actual paths bunch up on one side.
const ARCH_SLOT_PX = 192; // PORTAL_ARCH_FRAME_SIZE (256) * WORLD_PORTAL_SCALE (0.75), render/scale.ts
const PATH_GATE_PX = 96;
const PORTAL_RING_MIN_RADIUS_PX = 180;
const CLEARING_OUTER_MARGIN_PX = 90;
export const CLEARING_GAP_PX = 60; // visible gap between two clearings' *edges*, not just their centers
// The engine's systems/heroPortal.ts HERO_ROOT_MIN_RING_RADIUS_PX: a hero
// site arch stands 192px from the bonfire, so the root's ring keeps one arch
// slot (192px) beyond it.
export const HERO_ROOT_MIN_RING_RADIUS_PX = 384;

export function portalRingBaseRadius(
	portalCount: number,
	pathCount: number,
): number {
	if (portalCount <= 0) return PORTAL_RING_MIN_RADIUS_PX;
	const circumference =
		pathCount <= 0
			? portalCount * ARCH_SLOT_PX
			: pathCount *
				(Math.ceil(portalCount / pathCount) * ARCH_SLOT_PX + PATH_GATE_PX);
	return Math.max(PORTAL_RING_MIN_RADIUS_PX, circumference / (Math.PI * 2));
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
): number {
	return (
		portalRingBaseRadius(portalCount, pathCount) + CLEARING_OUTER_MARGIN_PX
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

/**
 * Folders at the same depth line up in shared rows (owner ruling 2026-12-21,
 * replacing the 2026-11-17 wedge layout). The root's subtrees are split into
 * two halves, one growing down from the root and one up, so the world stays
 * roughly as wide as it is tall; inside a half, each row is packed left to
 * right and every parent sits centred over its children.
 *
 * Pure: identical tree in -> identical positions out, every time.
 */
export function computeLayout(
	root: LayoutTreeNode,
): Map<string, LayoutPosition> {
	const all: PlacedNode[] = [];
	const rootAnnexes = root.children.filter((c) => c.annexOf === root.id);
	const rootUnit = buildUnits(root, rootAnnexes, false, all);
	rootUnit.main.jitter = { x: 0, y: 0 };
	const units = rootUnit.children;

	let split = 0;
	let best = Number.POSITIVE_INFINITY;
	if (units.length > 1) {
		for (let k = 0; k <= units.length; k++) {
			const width = Math.max(
				forestWidth(units.slice(0, k)),
				forestWidth(units.slice(k)),
			);
			if (width < best - 1e-6) {
				best = width;
				split = k;
			}
		}
	}
	const halves: [Unit[], number][] = [
		[units.slice(split), 1],
		[units.slice(0, split), -1],
	];

	placeUnit({ ...rootUnit, children: [] }, 0, 0, 1);
	const edges = edgesOf(rootUnit, []);
	const placed = [rootUnit.main, rootUnit.right, rootUnit.left].filter(
		(n): n is PlacedNode => n !== undefined,
	);
	for (const [half, direction] of halves) {
		if (half.length === 0) continue;
		const { offsets } = packForest(half);
		const center = ((offsets[0] ?? 0) + (offsets[offsets.length - 1] ?? 0)) / 2;
		half.forEach((unit, i) => {
			placeUnit(unit, (offsets[i] ?? 0) - center, direction, direction);
		});
		const byRow = new Map<number, PlacedNode[]>();
		const collect = (unit: Unit) => {
			for (const n of [unit.main, unit.left, unit.right]) {
				if (!n) continue;
				const list = byRow.get(n.row) ?? [];
				list.push(n);
				byRow.set(n.row, list);
			}
			for (const child of unit.children) collect(child);
		};
		for (const unit of half) collect(unit);
		const rows = [...byRow.entries()]
			.sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]))
			.map(([, list]) => list);
		placeRows(rows, direction, placed, edges);
	}

	const byId = new Map(all.map((n) => [n.id, n]));
	const out = new Map<string, LayoutPosition>();
	const requiredGap = new Map<string, number>();
	// Preorder (root first, children in input order), so Map iteration order
	// follows the tree whatever the rows look like.
	const visit = (node: LayoutTreeNode): void => {
		const n = byId.get(node.id);
		if (n) {
			requiredGap.set(node.id, n.radius);
			out.set(node.id, { x: px(n), y: py(n) });
		}
		for (const child of node.children) visit(child);
	};
	visit(root);
	enforceMinimumSeparation(out, requiredGap, root.id);
	return out;
}
