import {
	createGrid,
	fillEllipse,
	fillRect,
	fillTriangle,
	type Grid,
	outlineGrid,
	setPixel,
} from "../pixel-shapes.js";
import { TILE_GRID, VARIANT_COUNT } from "./biome-tiles.js";

/**
 * Inside a tower (owner, 2026-12-22: "Indoor castle look/stone floors/etc.
 * windows with clouds/dragons in the background"). Floors use the biome
 * sheets' exact layout (VARIANT_COUNT base frames then the 16 edge masks,
 * 32px frames) so the engine's ground autotiler takes them unchanged. The
 * back wall is a horizontally tiling segment with an open arched window;
 * the sky, clouds and dragons are separate layers behind it so the scene
 * can scroll them at their own parallax speeds.
 */
export interface CastlePalette {
	ink: number;
	stoneLight: number;
	stone: number;
	stoneDark: number;
	stoneDeep: number;
	sand: number;
	sandLight: number;
	mossShadow: number;
	moss: number;
	woodDark: number;
	wood: number;
	brass: number;
	glow: number;
	glowWarm: number;
	flame: number;
	flameDeep: number;
	tintLight: number;
	tint: number;
	tintShadow: number;
	tintDeep: number;
	skyHigh: number;
	sky: number;
	skyLow: number;
	horizon: number;
	cloud: number;
	cloudShade: number;
}

function clearPixel(g: Grid, x: number, y: number): void {
	const row = g[y];
	if (row && x >= 0 && x < row.length) row[x] = null;
}

// --- floor ----------------------------------------------------------------

/**
 * One big flagstone per tile (32px on screen): bevelled light on the top and
 * left, dark on the bottom and right, a one-cell mortar seam along the bottom
 * and right so neighbouring tiles butt into a grid of slabs. Variants are a
 * plain slab, a cracked one, a mossy one and a warm sandstone one; the
 * autotiler's hashed variant pick scatters them.
 */
function buildFloorBase(p: CastlePalette, variant: number): Grid {
	const g = createGrid(TILE_GRID, TILE_GRID);
	const warm = variant === 3;
	const base = warm ? p.sand : p.stone;
	const light = warm ? p.sandLight : p.stoneLight;
	const dark = warm ? p.stoneDark : p.stoneDark;
	const last = TILE_GRID - 1;
	for (let y = 0; y < TILE_GRID; y++)
		for (let x = 0; x < TILE_GRID; x++) {
			let tone = base;
			if (x === last || y === last) tone = p.stoneDeep;
			else if (x === last - 1 || y === last - 1) tone = dark;
			else if (x === 0 || y === 0) tone = light;
			setPixel(g, x, y, tone);
		}
	// A few worn speckles so a slab isn't a flat square.
	for (const [x, y] of [
		[4, 5],
		[10, 9],
		[7, 12],
	] as const)
		setPixel(g, x, y, warm ? p.sandLight : p.stoneLight);
	if (variant === 1)
		for (const [x, y] of [
			[3, 3],
			[4, 4],
			[5, 4],
			[6, 5],
			[6, 6],
			[7, 7],
		] as const)
			setPixel(g, x, y, p.stoneDeep);
	if (variant === 2)
		for (const [x, y] of [
			[12, 12],
			[13, 12],
			[13, 11],
			[11, 13],
			[12, 13],
		] as const)
			setPixel(g, x, y, x + y > 24 ? p.mossShadow : p.moss);
	return g;
}

const KERB = 3;

/**
 * Edge frame for neighbour mask `mask` (N=1, E=2, S=4, W=8; groundTiles.ts):
 * the floor stops KERB cells short of any open side with a raised kerb (light
 * top, dark face), outside is transparent. Corners stay square: it is a
 * built floor, not a lawn.
 */
function buildFloorEdge(p: CastlePalette, mask: number): Grid {
	const g = buildFloorBase(p, 0);
	const open = {
		n: !(mask & 1),
		e: !(mask & 2),
		s: !(mask & 4),
		w: !(mask & 8),
	};
	for (let y = 0; y < TILE_GRID; y++)
		for (let x = 0; x < TILE_GRID; x++) {
			const dn = open.n ? y : Number.POSITIVE_INFINITY;
			const ds = open.s ? TILE_GRID - 1 - y : Number.POSITIVE_INFINITY;
			const dw = open.w ? x : Number.POSITIVE_INFINITY;
			const de = open.e ? TILE_GRID - 1 - x : Number.POSITIVE_INFINITY;
			const d = Math.min(dn, ds, dw, de);
			if (d < KERB - 2) {
				clearPixel(g, x, y);
				continue;
			}
			if (d === KERB - 2) setPixel(g, x, y, d === ds ? p.stoneDeep : p.ink);
			else if (d === KERB - 1)
				setPixel(g, x, y, d === ds ? p.stoneDark : p.stoneLight);
			else if (d === KERB)
				setPixel(g, x, y, d === dn || d === dw ? p.stone : p.stoneDark);
		}
	return g;
}

/** VARIANT_COUNT base frames, then the 16 edge masks: the biome sheets' layout. */
export function buildCastleFloorFrames(p: CastlePalette): Grid[] {
	const frames: Grid[] = [];
	for (let v = 0; v < VARIANT_COUNT; v++) frames.push(buildFloorBase(p, v));
	for (let mask = 0; mask < 16; mask++) frames.push(buildFloorEdge(p, mask));
	return frames;
}

// --- the back wall --------------------------------------------------------

export const WALL_WIDTH = 48;
export const WALL_HEIGHT = 72;
const WIN_CX = WALL_WIDTH / 2;
const WIN_W = 20;
const WIN_TOP = 10;
const WIN_H = 46;

/** True inside the window's open glass (arched top). */
export function inWindow(x: number, y: number): boolean {
	const r = WIN_W / 2;
	const dx = x + 0.5 - WIN_CX;
	if (Math.abs(dx) > r || y < WIN_TOP || y >= WIN_TOP + WIN_H) return false;
	const archY = WIN_TOP + r;
	return y >= archY || Math.hypot(dx, y + 0.5 - archY) <= r;
}

/**
 * One bay of the hall's back wall: ashlar blocks, a pilaster at each edge
 * (half on each side, so bays tile into whole pilasters), a deep-set arched
 * window with an iron cross-bar and a stone sill. The glass is transparent:
 * the sky layer shows through.
 */
export function buildWindowWall(p: CastlePalette): Grid {
	const g = createGrid(WALL_WIDTH, WALL_HEIGHT);
	for (let y = 0; y < WALL_HEIGHT; y++)
		for (let x = 0; x < WALL_WIDTH; x++) {
			const course = Math.floor(y / 6);
			const bed = y % 6 === 5;
			const joint = (x + (course % 2) * 6) % 12 === 11;
			setPixel(
				g,
				x,
				y,
				bed || joint ? p.stoneDark : y % 6 === 0 ? p.stoneLight : p.stone,
			);
		}
	// Pilasters: 4 cells either side of the seam, lit on their left face.
	for (let y = 0; y < WALL_HEIGHT; y++)
		for (const [x, tone] of [
			[0, p.stone],
			[1, p.stone],
			[2, p.stoneDark],
			[3, p.stoneDeep],
			[WALL_WIDTH - 4, p.stoneDeep],
			[WALL_WIDTH - 3, p.stoneLight],
			[WALL_WIDTH - 2, p.stoneLight],
			[WALL_WIDTH - 1, p.stone],
		] as const)
			setPixel(g, x, y, y % 12 === 11 ? p.stoneDark : tone);
	// Reveal: two rings of darker stone around the glass, deeper on the right.
	for (let y = WIN_TOP - 3; y < WIN_TOP + WIN_H + 1; y++)
		for (let x = WIN_CX - WIN_W / 2 - 3; x < WIN_CX + WIN_W / 2 + 3; x++) {
			if (inWindow(x, y)) continue;
			let near = false;
			let ring1 = false;
			for (let dy = -3; dy <= 3 && !near; dy++)
				for (let dx = -3; dx <= 3; dx++)
					if (inWindow(x + dx, y + dy)) {
						near = true;
						ring1 = Math.abs(dx) <= 1 && Math.abs(dy) <= 1;
						break;
					}
			if (!near) continue;
			// Voussoir joints on the arch, a lit inner edge on the left.
			const voussoir = y < WIN_TOP + WIN_W / 2 && (x + y) % 4 === 0;
			const tone = ring1
				? x < WIN_CX
					? p.stoneLight
					: p.stoneDeep
				: voussoir
					? p.stoneDark
					: p.sandLight;
			setPixel(g, x, y, tone);
		}
	for (let y = 0; y < WALL_HEIGHT; y++)
		for (let x = 0; x < WALL_WIDTH; x++)
			if (inWindow(x, y)) clearPixel(g, x, y);
	// Iron mullion and transom.
	for (let y = WIN_TOP; y < WIN_TOP + WIN_H; y++)
		if (inWindow(WIN_CX, y)) setPixel(g, WIN_CX, y, p.ink);
	for (let x = 0; x < WALL_WIDTH; x++)
		if (inWindow(x, WIN_TOP + 22)) setPixel(g, x, WIN_TOP + 22, p.ink);
	// Sill, then a dark skirting at the foot of the wall.
	fillRect(
		g,
		WIN_CX - WIN_W / 2 - 4,
		WIN_TOP + WIN_H,
		WIN_W + 8,
		2,
		p.stoneLight,
	);
	fillRect(
		g,
		WIN_CX - WIN_W / 2 - 4,
		WIN_TOP + WIN_H + 2,
		WIN_W + 8,
		1,
		p.stoneDeep,
	);
	fillRect(g, 0, WALL_HEIGHT - 4, WALL_WIDTH, 1, p.stoneLight);
	fillRect(g, 0, WALL_HEIGHT - 3, WALL_WIDTH, 3, p.stoneDeep);
	// Moss in the sill's corners.
	setPixel(g, WIN_CX - WIN_W / 2 - 4, WIN_TOP + WIN_H - 1, p.moss);
	setPixel(g, WIN_CX + WIN_W / 2 + 3, WIN_TOP + WIN_H - 1, p.mossShadow);
	return g;
}

// --- sky, clouds, dragons ---------------------------------------------------

export const SKY_WIDTH = 64;
export const SKY_HEIGHT = 72;

/**
 * Behind the windows: banded sky, high to horizon, with checker dither where
 * bands meet and a few flat distant cloud streaks. Periodic in x (every
 * pattern divides SKY_WIDTH) so it tiles under any number of bays.
 */
export function buildSky(p: CastlePalette): Grid {
	const g = createGrid(SKY_WIDTH, SKY_HEIGHT);
	const bands = [p.skyHigh, p.sky, p.skyLow, p.horizon];
	const bandH = SKY_HEIGHT / bands.length;
	for (let y = 0; y < SKY_HEIGHT; y++) {
		const b = Math.min(bands.length - 1, Math.floor(y / bandH));
		const inBand = y - b * bandH;
		const next = bands[b + 1];
		const dither = next !== undefined && inBand >= bandH - 3;
		for (let x = 0; x < SKY_WIDTH; x++) {
			const useNext =
				dither && (x + y) % 2 === 0 && (inBand >= bandH - 2 || x % 4 === 0);
			setPixel(
				g,
				x,
				y,
				useNext && next !== undefined ? next : (bands[b] ?? p.sky),
			);
		}
	}
	const streaks: [number, number, number][] = [
		[4, 30, 14],
		[30, 40, 20],
		[46, 26, 10],
		[12, 54, 18],
		[40, 60, 16],
	];
	for (const [x0, y, len] of streaks) {
		for (let i = 0; i < len; i++) setPixel(g, (x0 + i) % SKY_WIDTH, y, p.cloud);
		for (let i = 2; i < len - 2; i++)
			setPixel(g, (x0 + i) % SKY_WIDTH, y + 1, p.cloudShade);
	}
	return g;
}

export interface CloudShape {
	name: string;
	grid: Grid;
}

/** Puffy cumulus built from overlapping ellipses: lit tops, a shaded flat underside. */
function cloud(
	p: CastlePalette,
	w: number,
	h: number,
	puffs: readonly [number, number, number][],
): Grid {
	const g = createGrid(w, h);
	for (const [cx, cy, r] of puffs) fillEllipse(g, cx, cy, r, r * 0.8, p.cloud);
	fillRect(g, 2, h - 4, w - 4, 2, p.cloud);
	// Close any gap between puffs: a hole would soften into a dark speck.
	for (let y = Math.floor(h / 3); y < h; y++) {
		const row = g[y] ?? [];
		const xs = row.flatMap((v, x) => (v == null ? [] : [x]));
		const l = xs[0];
		const r = xs[xs.length - 1];
		if (l !== undefined && r !== undefined)
			fillRect(g, l, y, r - l + 1, 1, p.cloud);
	}
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			if (g[y]?.[x] == null) continue;
			const below = g[y + 1]?.[x];
			if (y >= h - 3 || below == null) setPixel(g, x, y, p.cloudShade);
		}
	return g;
}

export function buildClouds(p: CastlePalette): CloudShape[] {
	return [
		{
			name: "large",
			grid: cloud(p, 40, 18, [
				[10, 11, 6],
				[18, 8, 8],
				[27, 9, 7],
				[33, 12, 5],
			]),
		},
		{
			name: "small",
			grid: cloud(p, 24, 12, [
				[7, 7, 4],
				[13, 5, 5],
				[18, 7, 4],
			]),
		},
	];
}

export const DRAGON_WIDTH = 28;
export const DRAGON_HEIGHT = 18;
export const DRAGON_FRAME_COUNT = 4;

export interface DragonTones {
	body: number;
	bodyShadow: number;
	belly: number;
	wing: number;
	wingShadow: number;
	horn: number;
	eye: number;
}

function line(
	g: Grid,
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	idx: number,
	only?: number,
): void {
	const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
	for (let i = 0; i <= n; i++) {
		const x = Math.round(x0 + ((x1 - x0) * i) / n);
		const y = Math.round(y0 + ((y1 - y0) * i) / n);
		if (only === undefined || g[y]?.[x] === only) setPixel(g, x, y, idx);
	}
}

// Wing tip per frame: up, level, down, level. The level frames differ in
// reach so the flap reads as a stroke, not a toggle.
const WING_TIPS: readonly (readonly [number, number])[] = [
	[9, 0],
	[3, 3],
	[8, 17],
	[5, 5],
];

/**
 * A dragon in profile flying right, seen far off through the windows. It
 * reads by silhouette: a clear head, neck, body and tail line, a bat wing
 * with a scalloped trailing edge and finger bones, a belly stripe, one
 * bright eye.
 */
export function buildDragonFrame(
	p: CastlePalette,
	t: DragonTones,
	frame: number,
): Grid {
	const g = createGrid(DRAGON_WIDTH, DRAGON_HEIGHT);
	// Tail: thick at the hip, a wave, a spade tip.
	line(g, 8, 10, 4, 9, t.body);
	line(g, 8, 11, 4, 10, t.body);
	line(g, 4, 9, 2, 10, t.body);
	fillTriangle(g, -0.2, 8.5, 2.6, 7.6, 2.2, 11.8, t.bodyShadow);
	// Body, belly, legs.
	fillEllipse(g, 13, 10, 5.5, 2.6, t.body);
	line(g, 9, 12, 17, 12, t.belly);
	line(g, 10, 11, 16, 11, t.bodyShadow, t.body);
	fillRect(g, 10, 13, 2, 1, t.bodyShadow);
	fillRect(g, 15, 13, 2, 1, t.bodyShadow);
	// Neck rising forward to the head.
	for (let i = 0; i < 5; i++) fillRect(g, 17 + i, 9 - i, 2, 2, t.body);
	line(g, 18, 11, 22, 7, t.belly);
	fillRect(g, 21, 3, 4, 3, t.body);
	fillRect(g, 25, 4, 2, 2, t.body);
	setPixel(g, 26, 5, t.bodyShadow);
	line(g, 22, 6, 25, 6, t.bodyShadow);
	setPixel(g, 23, 4, t.eye);
	setPixel(g, 21, 2, t.horn);
	setPixel(g, 20, 1, t.horn);
	// Dorsal spines.
	for (const x of [10, 13, 16]) setPixel(g, x, 7, t.bodyShadow);
	// Wing: shoulder to tip, membrane back to the hip, two scallops cut
	// from the trailing edge.
	const [tx, ty] = WING_TIPS[frame % DRAGON_FRAME_COUNT] ?? [9, 0];
	const sx = 16;
	const sy = 8;
	const hx = 11;
	const hy = 9;
	fillTriangle(g, sx, sy, tx, ty, hx, hy, t.wing);
	for (const f of [0.35, 0.7]) {
		const cx = tx + (hx - tx) * f;
		const cy = ty + (hy - ty) * f;
		// Push the notch centre outward, away from the shoulder.
		const ox = cx + (cx - sx) * 0.18;
		const oy = cy + (cy - sy) * 0.18;
		for (let y = Math.floor(oy - 2); y <= Math.ceil(oy + 2); y++)
			for (let x = Math.floor(ox - 2); x <= Math.ceil(ox + 2); x++)
				if (
					Math.hypot(x + 0.5 - ox, y + 0.5 - oy) < 1.8 &&
					g[y]?.[x] === t.wing
				)
					clearPixel(g, x, y);
	}
	line(g, sx, sy, tx, ty, t.body);
	for (const f of [0.4, 0.75])
		line(
			g,
			sx,
			sy,
			Math.round(tx + (hx - tx) * f),
			Math.round(ty + (hy - ty) * f),
			t.wingShadow,
			t.wing,
		);
	setPixel(g, tx, ty, t.horn);
	outlineGrid(g, p.ink);
	return g;
}

// --- torches and banners ----------------------------------------------------

export const TORCH_WIDTH = 12;
export const TORCH_HEIGHT = 24;
export const TORCH_FRAME_COUNT = 4;

/** A wall sconce: iron bracket, wooden haft, a flame that flickers over 4 frames. */
export function buildTorchFrame(p: CastlePalette, frame: number): Grid {
	const g = createGrid(TORCH_WIDTH, TORCH_HEIGHT);
	fillRect(g, 3, 18, 6, 2, p.stoneDark);
	fillRect(g, 3, 18, 6, 1, p.brass);
	fillRect(g, 5, 11, 2, 8, p.wood);
	fillRect(g, 6, 11, 1, 8, p.woodDark);
	fillRect(g, 4, 10, 4, 2, p.brass);
	const lean = [0, 1, 0, -1][frame % TORCH_FRAME_COUNT] ?? 0;
	const tall = [8, 7, 9, 7][frame % TORCH_FRAME_COUNT] ?? 8;
	fillTriangle(g, 2.5, 10, 9.5, 10, 6 + lean, 10 - tall, p.flameDeep);
	fillTriangle(g, 3.5, 10, 8.5, 10, 6 + lean * 0.6, 11 - tall, p.flame);
	fillTriangle(
		g,
		4.5,
		10,
		7.5,
		10,
		6 + lean * 0.3,
		13 - tall * 0.6,
		p.glowWarm,
	);
	setPixel(g, 6, 9, p.glow);
	outlineGrid(g, p.ink);
	return g;
}

export const BANNER_WIDTH = 16;
export const BANNER_HEIGHT = 30;

function inBannerCloth(x: number, y: number): boolean {
	if (x < 2 || x > 13 || y < 3 || y > 28) return false;
	const depth = y - 22;
	return !(depth > 0 && Math.abs(x + 0.5 - 8) < depth);
}

/**
 * A hanging wall banner in two layers, like the tower: the cloth (tint,
 * drawn under) and the brass rod, gold trim and emblem plus every outline
 * (body, drawn over, never tinted).
 */
export function buildBanner(p: CastlePalette): { body: Grid; cloth: Grid } {
	const cloth = createGrid(BANNER_WIDTH, BANNER_HEIGHT);
	const body = createGrid(BANNER_WIDTH, BANNER_HEIGHT);
	for (let y = 0; y < BANNER_HEIGHT; y++)
		for (let x = 0; x < BANNER_WIDTH; x++) {
			if (!inBannerCloth(x, y)) continue;
			const edge =
				!inBannerCloth(x - 1, y) ||
				!inBannerCloth(x + 1, y) ||
				!inBannerCloth(x, y + 1);
			if (edge) setPixel(body, x, y, p.brass);
			else
				setPixel(
					cloth,
					x,
					y,
					x < 5 ? p.tintLight : x > 10 ? p.tintShadow : p.tint,
				);
		}
	// Folds: two darker vertical creases.
	for (let y = 5; y < 24; y++) {
		if (cloth[y]?.[6] != null) setPixel(cloth, 6, y, p.tintShadow);
		if (cloth[y]?.[10] != null) setPixel(cloth, 10, y, p.tintDeep);
	}
	// Emblem: a gold tower.
	fillRect(body, 6, 12, 4, 7, p.brass);
	fillRect(body, 5, 11, 6, 1, p.glowWarm);
	for (const x of [5, 7, 9]) setPixel(body, x, 10, p.glowWarm);
	fillRect(body, 7, 16, 2, 3, p.woodDark);
	// Rod with finials.
	fillRect(body, 0, 2, BANNER_WIDTH, 1, p.woodDark);
	setPixel(body, 0, 1, p.brass);
	setPixel(body, BANNER_WIDTH - 1, 1, p.brass);
	setPixel(body, 0, 3, p.brass);
	setPixel(body, BANNER_WIDTH - 1, 3, p.brass);
	// Disjoint layers, as on the tower: no cloth under the trim or emblem.
	for (let y = 0; y < BANNER_HEIGHT; y++)
		for (let x = 0; x < BANNER_WIDTH; x++)
			if (body[y]?.[x] != null) clearPixel(cloth, x, y);
	const both = createGrid(BANNER_WIDTH, BANNER_HEIGHT);
	for (let y = 0; y < BANNER_HEIGHT; y++)
		for (let x = 0; x < BANNER_WIDTH; x++) {
			const v = body[y]?.[x] ?? cloth[y]?.[x];
			if (v != null) setPixel(both, x, y, v);
		}
	outlineGrid(both, p.ink);
	for (let y = 0; y < BANNER_HEIGHT; y++)
		for (let x = 0; x < BANNER_WIDTH; x++)
			if (
				both[y]?.[x] === p.ink &&
				body[y]?.[x] == null &&
				cloth[y]?.[x] == null
			)
				setPixel(body, x, y, p.ink);
	return { body, cloth };
}
