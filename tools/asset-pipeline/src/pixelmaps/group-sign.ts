import type { PixelMap } from "../pixelmap.js";
import {
	ARCH_VARIANT_IDS,
	type ArchVariantId,
	archVariantPlaque,
} from "./portal-variants.js";
import {
	blank,
	type Grid,
	outline,
	paint,
	SIGNPOST_HEIGHT,
	SIGNPOST_WIDTH,
} from "./signpost.js";

// The waymarker that stands in the gap where a clearing's arches change type
// (2026-12-22): a square board on a capped post carrying the same keystone
// plaque and emblem as the arches it introduces. Square and capped on
// purpose, so it never reads as the arrow-ended .seyn signpost a player can
// open; same 24x32 grid and outline rule as that one.

/** Frame order of the sheet: every arch variant, then the plain arch. Mirrored by the engine's systems/archVariant.ts. */
export const GROUP_SIGN_IDS = [...ARCH_VARIANT_IDS, "generic"] as const;
export type GroupSignId = (typeof GROUP_SIGN_IDS)[number];

const LEGEND: Record<string, number> = {
	O: 0, // ink outline
	M: 61, // warm wood
	L: 63, // light wood
	D: 62, // dark wood
	n: 21, // brass nail heads
	g: 41, // moss base
	G: 42, // moss highlight
	k: 4, // moss shadow
};

// The plain arch's own stone, for the sign of the plain (generic) arches.
const GENERIC = {
	plaque: { bg: 59, border: 60, fg: 58, detail: 58 },
	emblem: ["..FFFF..", ".F....F.", ".F....F.", ".F....F.", "........"],
};

const BOARD = { x0: 4, x1: 19, y0: 4, y1: 15 };
const PLAQUE = { x0: 7, y0: 6 };
const POST_X = 10;
const POST_BOTTOM = 29;

function drawWaymark(g: Grid, emblem: readonly string[]): void {
	for (let y = 1; y <= POST_BOTTOM; y++) {
		paint(g, POST_X + 1, y, "M");
		paint(g, POST_X + 2, y, "M");
		paint(g, POST_X + 3, y, "D");
	}
	for (let x = POST_X; x <= POST_X + 4; x++) paint(g, x, 1, "L");
	for (let y = BOARD.y0; y <= BOARD.y1; y++)
		for (let x = BOARD.x0; x <= BOARD.x1; x++) {
			const edge = y === BOARD.y0 ? "L" : y === BOARD.y1 ? "D" : "M";
			paint(g, x, y, x === BOARD.x1 ? "D" : edge);
		}
	for (const [x, y] of [
		[BOARD.x0 + 1, BOARD.y0 + 1],
		[BOARD.x1 - 1, BOARD.y0 + 1],
		[BOARD.x0 + 1, BOARD.y1 - 1],
		[BOARD.x1 - 1, BOARD.y1 - 1],
	] as const)
		paint(g, x, y, "n");
	// Plaque: a 10x7 frame round the 8x5 emblem, as on the keystone.
	for (let y = 0; y < 7; y++)
		for (let x = 0; x < 10; x++) {
			const frame = x === 0 || x === 9 || y === 0 || y === 6;
			const ch = frame ? "B" : (emblem[y - 1]?.[x - 1] ?? ".");
			paint(
				g,
				PLAQUE.x0 + x,
				PLAQUE.y0 + y,
				ch === "." ? "P" : ch === "D" ? "E" : ch,
			);
		}
	for (const [x, y, ch] of [
		[8, 30, "k"],
		[9, 30, "g"],
		[9, 29, "G"],
		[10, 30, "g"],
		[14, 30, "g"],
		[15, 30, "k"],
		[15, 29, "G"],
		[16, 30, "k"],
	] as const)
		paint(g, x, y, ch);
}

export function groupSignMap(id: GroupSignId): PixelMap {
	const { plaque, emblem } =
		id === "generic" ? GENERIC : archVariantPlaque(id as ArchVariantId);
	const g = blank(SIGNPOST_WIDTH, SIGNPOST_HEIGHT);
	drawWaymark(g, emblem);
	outline(g);
	return {
		name: `prop_group_sign_${id}`,
		width: SIGNPOST_WIDTH,
		height: SIGNPOST_HEIGHT,
		legend: {
			...LEGEND,
			P: plaque.bg,
			B: plaque.border,
			F: plaque.fg,
			// The emblem's 'D' ink, renamed so the board's dark wood keeps 'D'.
			E: plaque.detail,
		},
		rows: g.map((row) => row.join("")),
	};
}
