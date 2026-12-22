import { mulberry32 } from "./deterministicRandom.js";

/**
 * Per-world visual theme derived from WorldMeta.themeSeed — the same seed
 * must always tint that world's cabin (on the shelf), its cabinets (inside
 * the world), and its bonfire the same way so a world reads as one place
 * without hand-authoring a palette per project.
 */
export interface Theme {
	/** 0xRRGGBB, ready for Phaser's GameObject#setTint. */
	tint: number;
	hue: number;
	saturation: number;
	lightness: number;
}

// mulberry32 itself now lives in deterministicRandom.ts (shared with the
// M10b world-art placement logic) — still a deliberate duplication of
// @cabn/converter's own copy in layout.ts, not an import from it: engine has
// no other reason to depend on converter (a Node-conversion package) for a
// ~10-line, well-known PRNG.

// Narrow bands, not the full 0-1 range: the brief is "same family, slightly
// different place" — a world tinted near-black or neon would read as broken,
// not themed. Hue rotates freely; saturation/lightness stay inside the
// cottagecore palette's tasteful middle.
const SATURATION_MIN = 0.22;
const SATURATION_RANGE = 0.18; // -> max 0.40
const LIGHTNESS_MIN = 0.42;
const LIGHTNESS_RANGE = 0.16; // -> max 0.58

function hslToHex(hue: number, saturation: number, lightness: number): number {
	const c = (1 - Math.abs(2 * lightness - 1)) * saturation;
	const hPrime = hue / 60;
	const x = c * (1 - Math.abs((hPrime % 2) - 1));
	const m = lightness - c / 2;

	let r = 0;
	let g = 0;
	let b = 0;
	if (hPrime < 1) [r, g, b] = [c, x, 0];
	else if (hPrime < 2) [r, g, b] = [x, c, 0];
	else if (hPrime < 3) [r, g, b] = [0, c, x];
	else if (hPrime < 4) [r, g, b] = [0, x, c];
	else if (hPrime < 5) [r, g, b] = [x, 0, c];
	else [r, g, b] = [c, 0, x];

	const toByte = (channel: number) => Math.round((channel + m) * 255);
	return (toByte(r) << 16) | (toByte(g) << 8) | toByte(b);
}

/** Pure: identical seed -> identical theme, every time. */
export function themeFromSeed(seed: number): Theme {
	// >>> 0 folds negative/fractional seeds (e.g. a hand-authored manifest's
	// stray value) into the same unsigned-32-bit space mulberry32 expects,
	// rather than producing NaN or an out-of-range hue downstream.
	const rand = mulberry32(seed >>> 0);
	const hue = rand() * 360;
	const saturation = SATURATION_MIN + rand() * SATURATION_RANGE;
	const lightness = LIGHTNESS_MIN + rand() * LIGHTNESS_RANGE;
	return {
		tint: hslToHex(hue, saturation, lightness),
		hue,
		saturation,
		lightness,
	};
}

/**
 * Blends `color` toward white by `strength` (0 = untouched, 1 = pure white)
 * before it's handed to Phaser's `setTint` — used for the in-world cabinet
 * marker, where the M10b batch-3 review wants the per-world theme to "stay
 * subtle". `setTint` is multiplicative per-channel, so applying a saturated
 * theme color at full strength to a light wood sprite is what actually
 * produced the "dark red and green noise" look, not the wood art itself;
 * lightening the tint color first (rather than, say, overlaying a separate
 * low-alpha rect) keeps this a one-line change at every existing setTint
 * call site.
 */
// World tints are muted on purpose (SATURATION/LIGHTNESS bands above); on a
// tower's light-neutral roof that multiplies down to grey-brown. Towers keep
// the world's hue at a livelier saturation so a roof reads as coloured.
export const TOWER_TINT_SATURATION = 0.55;
export const TOWER_TINT_LIGHTNESS = 0.6;

/** The world colour for tower roofs, banners and flags: the theme's hue, brighter. */
export function towerTint(theme: Pick<Theme, "hue">): number {
	return hslToHex(theme.hue, TOWER_TINT_SATURATION, TOWER_TINT_LIGHTNESS);
}

export function subtleTint(color: number, strength: number): number {
	const clamped = Math.min(1, Math.max(0, strength));
	const r = (color >> 16) & 0xff;
	const g = (color >> 8) & 0xff;
	const b = color & 0xff;
	const mix = (channel: number) =>
		Math.round(channel + (255 - channel) * (1 - clamped));
	return (mix(r) << 16) | (mix(g) << 8) | mix(b);
}
