import {
	createGrid,
	fillEllipse,
	fillRect,
	fillTriangle,
	type Grid,
	outlineGrid,
	setPixel,
} from "../pixel-shapes.js";

/**
 * A folder tower seen from outside (docs/superpowers/specs/2026-12-22-cabn-
 * towers.md, owner Q9: one design, 2-4 storeys by size, roof and banner in
 * the world's colour, lit door, flag). Two layers per storey count, same
 * frame size and disjoint pixels, so draw order doesn't matter:
 * - the body: stone, door, windows, the flagpole and every outline, never
 *   tinted;
 * - the tint strip: roof, banner cloth and flag, in light neutral tones the
 *   engine multiplies by the world colour (as with the fountain gem), one
 *   frame per flag pose.
 * Props density: drawn at soften cellSize 2, shown unscaled.
 */
export interface TowerPalette {
	ink: number;
	stoneLight: number;
	stone: number;
	stoneDark: number;
	stoneDeep: number;
	mossShadow: number;
	moss: number;
	woodDark: number;
	wood: number;
	brass: number;
	glow: number;
	glowWarm: number;
	/** Tint-layer tones, lightest first: they take the world colour by multiply. */
	tintLight: number;
	tint: number;
	tintShadow: number;
	tintDeep: number;
}

export const TOWER_STOREY_COUNTS = [2, 3, 4] as const;
export type TowerStoreys = (typeof TOWER_STOREY_COUNTS)[number];
export const TOWER_FLAG_FRAME_COUNT = 4;
export const TOWER_WIDTH = 48;

const FLAG_H = 14;
const ROOF_H = 24;
const PARAPET_H = 7;
const STOREY_H = 20;
const BASE_H = 5;
const SHAFT_L = 8;
const SHAFT_R = 39;
const CX = 23.5;

export function towerHeight(storeys: TowerStoreys): number {
	return FLAG_H + ROOF_H + PARAPET_H + storeys * STOREY_H + BASE_H;
}

interface Rows {
	roofTop: number;
	roofBase: number;
	parapetTop: number;
	shaftTop: number;
	plinthTop: number;
	height: number;
}

function rows(storeys: TowerStoreys): Rows {
	const roofTop = FLAG_H;
	const roofBase = roofTop + ROOF_H - 1;
	const parapetTop = roofBase + 1;
	const shaftTop = parapetTop + PARAPET_H;
	const plinthTop = shaftTop + storeys * STOREY_H;
	return {
		roofTop,
		roofBase,
		parapetTop,
		shaftTop,
		plinthTop,
		height: towerHeight(storeys),
	};
}

/** Cylinder shading: lit from the up-left like every landmark, so tones step darker left to right. */
function wallTone(p: TowerPalette, x: number, l: number, r: number): number {
	const f = (x - l) / Math.max(1, r - l);
	if (f < 0.16) return p.stoneLight;
	if (f < 0.6) return p.stone;
	if (f < 0.86) return p.stoneDark;
	return p.stoneDeep;
}

function darker(p: TowerPalette, tone: number): number {
	if (tone === p.stoneLight) return p.stone;
	if (tone === p.stone) return p.stoneDark;
	return p.stoneDeep;
}

/** Block courses 4 rows tall, 6 wide, every other course offset by 3. */
function drawMasonry(
	g: Grid,
	p: TowerPalette,
	x0: number,
	x1: number,
	y0: number,
	y1: number,
): void {
	for (let y = y0; y <= y1; y++) {
		const course = Math.floor((y - y0) / 4);
		const bed = (y - y0) % 4 === 3;
		for (let x = x0; x <= x1; x++) {
			const tone = wallTone(p, x, x0, x1);
			const joint = (x - x0 + (course % 2) * 3) % 6 === 5;
			setPixel(g, x, y, bed || joint ? darker(p, tone) : tone);
		}
	}
}

function drawArchOpening(
	g: Grid,
	cx: number,
	top: number,
	w: number,
	h: number,
	fill: (x: number, y: number, inArch: boolean) => number | null,
): void {
	const r = w / 2;
	for (let y = top; y < top + h; y++) {
		for (let x = Math.floor(cx - r); x < Math.ceil(cx + r); x++) {
			const dx = x + 0.5 - cx;
			const archY = top + r;
			const inArch = y < archY;
			if (inArch && Math.hypot(dx, y + 0.5 - archY) > r) continue;
			const v = fill(x, y, inArch);
			if (v !== null) setPixel(g, x, y, v);
		}
	}
}

function drawWindow(g: Grid, p: TowerPalette, cx: number, top: number): void {
	// Stone surround first, then the lit glass inset by one.
	drawArchOpening(g, cx, top - 1, 8, 12, () => p.stoneLight);
	drawArchOpening(g, cx, top, 6, 10, (x, y) => {
		if (Math.abs(x + 0.5 - cx) < 0.6) return p.woodDark;
		if (y === top + 5) return p.woodDark;
		return y < top + 5 && x < cx ? p.glow : p.glowWarm;
	});
	fillRect(g, Math.round(cx - 5), top + 10, 10, 1, p.stoneLight);
	fillRect(g, Math.round(cx - 5), top + 11, 10, 1, p.stoneDark);
}

function drawSlit(g: Grid, p: TowerPalette, x: number, top: number): void {
	fillRect(g, x, top, 1, 5, p.ink);
	setPixel(g, x - 1, top + 5, p.stoneLight);
	setPixel(g, x, top + 5, p.stoneLight);
	setPixel(g, x + 1, top + 5, p.stoneLight);
}

function drawDoor(g: Grid, p: TowerPalette, bottom: number): void {
	const cx = CX;
	const w = 10;
	const h = 15;
	const top = bottom - h + 1;
	// Voussoirs: a light stone ring alternating with dark joints.
	drawArchOpening(g, cx, top - 2, w + 4, h + 2, (x, y, inArch) =>
		inArch && (x + y) % 3 === 0 ? p.stoneDark : p.stoneLight,
	);
	// Open door: warm light inside, the leaf swung in on the left.
	drawArchOpening(g, cx, top, w, h, (x, y) => {
		if (x < cx - 2) return y % 4 === 0 ? p.woodDark : p.wood;
		return y > bottom - 4 ? p.glowWarm : p.glow;
	});
	setPixel(g, Math.round(cx - 3), top + 8, p.brass);
	// Two sconces either side, a lit dot over a bracket.
	for (const sx of [Math.round(cx - 9), Math.round(cx + 8)]) {
		setPixel(g, sx, top + 2, p.glowWarm);
		setPixel(g, sx, top + 3, p.glow);
		setPixel(g, sx, top + 4, p.brass);
	}
}

function drawPlinth(g: Grid, p: TowerPalette, r: Rows): void {
	fillRect(g, SHAFT_L - 2, r.plinthTop, SHAFT_R - SHAFT_L + 5, BASE_H, p.stone);
	fillRect(g, SHAFT_L - 2, r.plinthTop, SHAFT_R - SHAFT_L + 5, 1, p.stoneLight);
	fillRect(
		g,
		SHAFT_L - 2,
		r.plinthTop + BASE_H - 1,
		SHAFT_R - SHAFT_L + 5,
		1,
		p.stoneDeep,
	);
	fillRect(g, SHAFT_R + 1, r.plinthTop + 1, 2, BASE_H - 1, p.stoneDark);
	// A step out of the door.
	fillRect(g, 18, r.plinthTop + 1, 12, 2, p.stoneLight);
	fillRect(g, 18, r.plinthTop + 3, 12, 1, p.stoneDark);
}

function drawParapet(g: Grid, p: TowerPalette, r: Rows): void {
	const l = SHAFT_L - 3;
	const rr = SHAFT_R + 3;
	for (let y = r.parapetTop; y < r.shaftTop; y++) {
		const band = y - r.parapetTop;
		for (let x = l; x <= rr; x++) {
			const tone = wallTone(p, x, l, rr);
			// Machicolation corbels: dark drops between corbels on the lower rows.
			if (band >= 4 && (x - l) % 4 === 3) {
				setPixel(g, x, y, band === PARAPET_H - 1 ? p.stoneDeep : p.ink);
				continue;
			}
			if (band === 0) setPixel(g, x, y, p.stoneLight);
			else if (band === 3) setPixel(g, x, y, darker(p, tone));
			else setPixel(g, x, y, tone);
		}
	}
	// Corbels taper back into the shaft.
	for (let x = SHAFT_L - 1; x <= SHAFT_R + 1; x++)
		setPixel(g, x, r.shaftTop, p.stoneDeep);
}

function drawStringCourse(g: Grid, p: TowerPalette, y: number): void {
	fillRect(g, SHAFT_L - 1, y, SHAFT_R - SHAFT_L + 3, 1, p.stoneLight);
	fillRect(g, SHAFT_L - 1, y + 1, SHAFT_R - SHAFT_L + 3, 1, p.stoneDark);
}

function drawMoss(g: Grid, p: TowerPalette, r: Rows): void {
	const tufts: [number, number, number][] = [
		[SHAFT_L, 6, 3],
		[SHAFT_L + 4, 3, 2],
		[SHAFT_R - 6, 4, 2],
		[SHAFT_R - 2, 7, 3],
	];
	for (const [x, h, w] of tufts) {
		for (let i = 0; i < h; i++) {
			const y = r.plinthTop - 1 - i;
			const width = Math.max(1, w - Math.floor(i / 2));
			fillRect(g, x, y, width, 1, i === h - 1 ? p.moss : p.mossShadow);
		}
	}
}

function drawPole(g: Grid, p: TowerPalette, r: Rows): void {
	const x = 23;
	fillRect(g, x, 2, 1, r.roofTop + 2, p.woodDark);
	fillRect(g, x + 1, 2, 1, r.roofTop + 2, p.wood);
	fillEllipse(g, 23.5, 1.5, 1.5, 1.5, p.brass);
}

/** Roof cone with shingle courses 3 rows tall, scalloped seams, a darker eave band. */
function drawRoof(g: Grid, p: TowerPalette, r: Rows): void {
	const mask = createGrid(TOWER_WIDTH, r.height);
	const l = SHAFT_L - 5;
	const rr = SHAFT_R + 5;
	fillTriangle(
		mask,
		l + 0.5,
		r.roofBase + 1,
		rr + 0.5,
		r.roofBase + 1,
		CX + 0.5,
		r.roofTop - 1,
		1,
	);
	for (let y = r.roofTop; y <= r.roofBase; y++) {
		let xl = Number.POSITIVE_INFINITY;
		let xr = Number.NEGATIVE_INFINITY;
		for (let x = 0; x < TOWER_WIDTH; x++)
			if (mask[y]?.[x] === 1) {
				xl = Math.min(xl, x);
				xr = Math.max(xr, x);
			}
		if (!Number.isFinite(xl)) continue;
		const course = Math.floor((y - r.roofTop) / 3);
		const rowInCourse = (y - r.roofTop) % 3;
		for (let x = xl; x <= xr; x++) {
			const f = (x - xl) / Math.max(1, xr - xl);
			let tone =
				f < 0.22
					? p.tintLight
					: f < 0.62
						? p.tint
						: f < 0.88
							? p.tintShadow
							: p.tintDeep;
			if (rowInCourse === 2 && (x + course * 2) % 4 !== 1)
				tone =
					tone === p.tintLight
						? p.tint
						: tone === p.tint
							? p.tintShadow
							: p.tintDeep;
			if (y >= r.roofBase - 1)
				tone = y === r.roofBase ? p.tintDeep : p.tintShadow;
			setPixel(g, x, y, tone);
		}
	}
}

/** A swallowtail banner on the top storey, hung from a brass rod (the rod is body, the cloth tint). */
function bannerTop(r: Rows): number {
	return r.shaftTop + 3;
}

function drawBannerCloth(g: Grid, p: TowerPalette, r: Rows): void {
	const top = bannerTop(r) + 1;
	const l = 19;
	const w = 10;
	const h = 13;
	for (let y = top; y < top + h; y++) {
		for (let x = l; x < l + w; x++) {
			const depth = y - top;
			// Swallowtail: a notch rising from the bottom centre.
			if (depth >= h - 3 && Math.abs(x + 0.5 - (l + w / 2)) < h - depth - 0.5)
				continue;
			const edge = x === l || x === l + w - 1;
			setPixel(g, x, y, edge ? p.tintShadow : x < l + 3 ? p.tintLight : p.tint);
		}
	}
	// Emblem: a little diamond in the light tone.
	const ex = l + w / 2 - 0.5;
	const ey = top + 5;
	for (let dy = -2; dy <= 2; dy++)
		for (let dx = -2; dx <= 2; dx++)
			if (Math.abs(dx) + Math.abs(dy) <= 2)
				setPixel(
					g,
					Math.round(ex + dx),
					ey + dy,
					Math.abs(dx) + Math.abs(dy) === 2 ? p.tintDeep : p.tintLight,
				);
}

function drawFlag(g: Grid, p: TowerPalette, frame: number): void {
	const len = 11;
	for (let i = 0; i < len; i++) {
		const x = 25 + i;
		// The wave travels outward from the pole, growing toward the free end.
		const amp = (i / len) * 2.2;
		const off = Math.round(
			amp * Math.sin((i / len) * Math.PI * 1.5 - (frame * Math.PI) / 2),
		);
		const top = 3 + off;
		const h = i > len - 3 ? 4 : 6;
		for (let y = top; y < top + h; y++) {
			const tone =
				y === top ? p.tintLight : y === top + h - 1 ? p.tintShadow : p.tint;
			setPixel(g, x, y + (h === 4 ? 1 : 0), tone);
		}
	}
}

export interface TowerArt {
	storeys: TowerStoreys;
	body: Grid;
	/** TOWER_FLAG_FRAME_COUNT tint frames, flag poses in order. */
	tintFrames: Grid[];
}

export function buildTower(p: TowerPalette, storeys: TowerStoreys): TowerArt {
	const r = rows(storeys);
	const body = createGrid(TOWER_WIDTH, r.height);
	drawPole(body, p, r);
	drawMasonry(body, p, SHAFT_L, SHAFT_R, r.shaftTop, r.plinthTop - 1);
	for (let s = 1; s < storeys; s++)
		drawStringCourse(body, p, r.shaftTop + s * STOREY_H - 1);
	drawParapet(body, p, r);
	// Storey 0 is the ground floor (door); the top storey carries the banner.
	for (let s = 0; s < storeys; s++) {
		const top = r.plinthTop - (s + 1) * STOREY_H;
		if (s === 0) continue;
		if (s === storeys - 1) continue;
		drawWindow(body, p, CX, top + 4);
		drawSlit(body, p, SHAFT_L + 4, top + 7);
		drawSlit(body, p, SHAFT_R - 4, top + 7);
	}
	drawDoor(body, p, r.plinthTop - 1);
	drawPlinth(body, p, r);
	drawMoss(body, p, r);
	// Banner rod and its finials (body), cloth goes in the tint layer.
	const rodY = bannerTop(r);
	fillRect(body, 17, rodY, 14, 1, p.brass);
	setPixel(body, 16, rodY, p.glowWarm);
	setPixel(body, 31, rodY, p.glowWarm);

	const tintBase = createGrid(TOWER_WIDTH, r.height);
	drawRoof(tintBase, p, r);
	drawBannerCloth(tintBase, p, r);
	// Disjoint layers: where the roof or the cloth is, the body is empty, so
	// the tint shows whichever layer the engine draws first.
	for (let y = 0; y < r.height; y++)
		for (let x = 0; x < TOWER_WIDTH; x++)
			if (tintBase[y]?.[x] != null) {
				const row = body[y];
				if (row) row[x] = null;
			}
	// Outline the static silhouette once (body + roof + banner), keeping the
	// ink in the body so it is never tinted.
	const silhouette = createGrid(TOWER_WIDTH, r.height);
	for (let y = 0; y < r.height; y++)
		for (let x = 0; x < TOWER_WIDTH; x++) {
			const v = body[y]?.[x] ?? tintBase[y]?.[x] ?? null;
			if (v !== null) setPixel(silhouette, x, y, v);
		}
	outlineGrid(silhouette, p.ink);
	for (let y = 0; y < r.height; y++)
		for (let x = 0; x < TOWER_WIDTH; x++)
			if (
				silhouette[y]?.[x] === p.ink &&
				body[y]?.[x] == null &&
				tintBase[y]?.[x] == null
			)
				setPixel(body, x, y, p.ink);

	const tintFrames: Grid[] = [];
	for (let f = 0; f < TOWER_FLAG_FRAME_COUNT; f++) {
		const flag = createGrid(TOWER_WIDTH, r.height);
		drawFlag(flag, p, f);
		outlineGrid(flag, p.ink);
		const frame = tintBase.map((row) => [...row]);
		for (let y = 0; y < r.height; y++)
			for (let x = 0; x < TOWER_WIDTH; x++) {
				const v = flag[y]?.[x];
				// The flag's own outline must not paint over the pole or roof.
				if (v == null || body[y]?.[x] != null || frame[y]?.[x] != null)
					continue;
				setPixel(frame, x, y, v);
			}
		tintFrames.push(frame);
	}
	return { storeys, body, tintFrames };
}

export const LANDING_WIDTH = 56;
export const LANDING_HEIGHT = 46;

export interface LandingPalette {
	ink: number;
	stoneLight: number;
	stone: number;
	stoneDark: number;
	stoneDeep: number;
	well: number;
	wellDeep: number;
	brass: number;
	glow: number;
}

/**
 * The stairwell landing at a tower space's centre, in place of the bonfire:
 * a round flagstone platform in the 3/4 view with a stair going down through
 * it (the way out of the tower), Pokemon-style: a dark opening whose steps
 * get darker the deeper they go, a low parapet around its back, and a
 * lantern on a post.
 */
export function buildLanding(p: LandingPalette): Grid {
	const g = createGrid(LANDING_WIDTH, LANDING_HEIGHT);
	const cx = LANDING_WIDTH / 2;
	const cy = 26;
	fillEllipse(g, cx, cy + 4, 26, 15, p.stoneDark);
	fillEllipse(g, cx, cy, 26, 15, p.stone);
	for (let y = 0; y < LANDING_HEIGHT; y++)
		for (let x = 0; x < LANDING_WIDTH; x++) {
			if (g[y]?.[x] !== p.stone) continue;
			const nx = (x + 0.5 - cx) / 26;
			const ny = (y + 0.5 - cy) / 15;
			const d = Math.hypot(nx, ny);
			const a = Math.atan2(ny, nx);
			const seg = ((a + Math.PI) / (2 * Math.PI)) * 12;
			const radial = Math.abs(seg - Math.round(seg)) < 0.07;
			if (d > 0.93) setPixel(g, x, y, ny < 0 ? p.stoneLight : p.stoneDark);
			else if (Math.abs(d - 0.7) < 0.05 || (radial && d > 0.7))
				setPixel(g, x, y, p.stoneDark);
			else if (nx < -0.2 && ny < -0.1 && (x + y) % 5 === 0)
				setPixel(g, x, y, p.stoneLight);
		}
	// The stair opening: steps from the front lip down to darkness at the
	// back, two rows a tread, a dark riser under each.
	const ox = Math.round(cx) - 9;
	const oy = cy - 7;
	const ow = 18;
	const treads = [
		p.stoneLight,
		p.stone,
		p.stoneDark,
		p.stoneDeep,
		p.well,
		p.wellDeep,
	];
	for (let i = 0; i < treads.length; i++) {
		// Treads further down are further back (higher on screen).
		const ty = oy + (treads.length - 1 - i) * 2;
		fillRect(g, ox, ty, ow, 1, treads[i] ?? p.wellDeep);
		fillRect(g, ox, ty + 1, ow, 1, i < 3 ? p.stoneDeep : p.wellDeep);
	}
	fillRect(g, ox, oy - 2, ow, 2, p.wellDeep);
	// Side walls of the opening, lit on the right-hand wall's face.
	fillRect(g, ox - 2, oy - 2, 2, 14, p.stoneDark);
	fillRect(g, ox + ow, oy - 2, 2, 14, p.stoneLight);
	// The front lip.
	fillRect(g, ox - 2, oy + 12, ow + 4, 1, p.stoneLight);
	// Back parapet with a post at each corner.
	fillRect(g, ox - 3, oy - 6, ow + 6, 3, p.stone);
	fillRect(g, ox - 3, oy - 6, ow + 6, 1, p.stoneLight);
	fillRect(g, ox - 3, oy - 4, ow + 6, 1, p.stoneDark);
	for (const px of [ox - 4, ox + ow + 2]) {
		fillRect(g, px, oy - 8, 3, 8, p.stone);
		fillRect(g, px, oy - 8, 3, 1, p.stoneLight);
	}
	// Lantern on the right post.
	const lx = ox + ow + 3;
	fillRect(g, lx - 1, oy - 12, 3, 4, p.glow);
	fillRect(g, lx - 1, oy - 13, 3, 1, p.brass);
	setPixel(g, lx, oy - 14, p.brass);
	outlineGrid(g, p.ink);
	return g;
}

export const MAP_TOWER_WIDTH = 13;
export const MAP_TOWER_HEIGHT = 17;

/** The map marker for a tower: the exterior in miniature, roof in a fixed warm red (the map tints nothing). */
export function buildMapTowerIcon(
	p: TowerPalette & { roof: number; roofShadow: number },
): Grid {
	const g = createGrid(MAP_TOWER_WIDTH, MAP_TOWER_HEIGHT);
	fillRect(g, 6, 0, 1, 3, p.woodDark);
	fillRect(g, 7, 0, 3, 2, p.roof);
	fillTriangle(g, 1, 9, 12, 9, 6.5, 2, p.roof);
	for (let y = 3; y < 9; y++)
		for (let x = 7; x < 12; x++)
			if (g[y]?.[x] === p.roof && x > 6 + (y - 3) / 3)
				setPixel(g, x, y, p.roofShadow);
	fillRect(g, 3, 9, 7, 7, p.stone);
	fillRect(g, 3, 9, 2, 7, p.stoneLight);
	fillRect(g, 8, 9, 2, 7, p.stoneDark);
	fillRect(g, 2, 9, 9, 1, p.stoneLight);
	fillRect(g, 5, 13, 3, 3, p.glow);
	setPixel(g, 6, 11, p.glowWarm);
	outlineGrid(g, p.ink);
	return g;
}
