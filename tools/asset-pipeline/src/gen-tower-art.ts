import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { RGB } from "./color.js";
import {
	composeSheet,
	concatHorizontal,
	type RawImage,
	upscaleNearest,
	writeRawRgbaPng,
} from "./image-io.js";
import { paletteJsonPath, placeholdersDir } from "./paths.js";
import { type Grid, toPixelMap } from "./pixel-shapes.js";
import { renderPixelMap } from "./pixelmap.js";
import { DEFAULT_SOFTEN_OPTIONS, soften } from "./soften.js";
import { buildBiomeTileFrames } from "./world-art/biome-tiles.js";
import {
	buildBanner,
	buildCastleFloorFrames,
	buildClouds,
	buildDragonFrame,
	buildSky,
	buildTorchFrame,
	buildWindowWall,
	type CastlePalette,
	DRAGON_FRAME_COUNT,
	type DragonTones,
	TORCH_FRAME_COUNT,
} from "./world-art/castle-interior.js";
import {
	buildLanding,
	buildMapTowerIcon,
	buildTower,
	type LandingPalette,
	TOWER_STOREY_COUNTS,
	type TowerPalette,
} from "./world-art/tower.js";

// Palette indices (assets/generated/palette.json), same convention as
// gen-world-art.ts's PALETTE table.
const I = {
	ink: 0,
	parchment: 27,
	cream: 29,
	steelGray: 28,
	paleGhostBlue: 30,
	slateBlue: 31,
	plum: 32,
	lilac: 33,
	crimson: 34,
	periwinkle: 37,
	meadowShadow: 40,
	meadowBase: 41,
	meadowHighlight: 42,
	gladeShadow: 46,
	gladeBase: 47,
	gladeHighlight: 48,
	pathShadow: 49,
	pathBase: 50,
	pathHighlight: 51,
	skyBlue: 53,
	sunYellow: 54,
	mushroomRed: 55,
	autumnOrange: 56,
	autumnOrangeDark: 57,
	stoneLight: 58,
	stoneMid: 59,
	stoneDark: 60,
	woodWarm: 61,
	woodDark: 62,
	terracotta: 64,
	lanternGlow: 65,
	royalBlue: 66,
	navy: 67,
	brass: 25,
	mossShadow: 4,
	mossHighlight: 9,
} as const;

// The tint layer is light neutrals: multiplied by a world colour they keep
// four distinct steps of it.
const TINT = {
	tintLight: I.cream,
	tint: I.stoneLight,
	tintShadow: I.stoneMid,
	tintDeep: I.steelGray,
};

const TOWER_PALETTE: TowerPalette = {
	ink: I.ink,
	stoneLight: I.stoneLight,
	stone: I.stoneMid,
	stoneDark: I.stoneDark,
	stoneDeep: I.slateBlue,
	mossShadow: I.mossShadow,
	moss: I.mossHighlight,
	woodDark: I.woodDark,
	wood: I.woodWarm,
	brass: I.brass,
	glow: I.lanternGlow,
	glowWarm: I.sunYellow,
	...TINT,
};

const LANDING_PALETTE: LandingPalette = {
	ink: I.ink,
	stoneLight: I.stoneLight,
	stone: I.stoneMid,
	stoneDark: I.stoneDark,
	stoneDeep: I.slateBlue,
	well: I.royalBlue,
	wellDeep: I.navy,
	brass: I.brass,
	glow: I.lanternGlow,
};

const CASTLE_PALETTE: CastlePalette = {
	ink: I.ink,
	stoneLight: I.stoneLight,
	stone: I.stoneMid,
	stoneDark: I.stoneDark,
	stoneDeep: I.slateBlue,
	sand: I.pathShadow,
	sandLight: I.pathBase,
	mossShadow: I.mossShadow,
	moss: I.mossHighlight,
	woodDark: I.woodDark,
	wood: I.woodWarm,
	brass: I.brass,
	glow: I.lanternGlow,
	glowWarm: I.sunYellow,
	flame: I.autumnOrange,
	flameDeep: I.mushroomRed,
	...TINT,
	skyHigh: I.periwinkle,
	sky: I.skyBlue,
	skyLow: I.paleGhostBlue,
	horizon: I.cream,
	cloud: I.cream,
	cloudShade: I.paleGhostBlue,
};

const DRAGONS: Record<string, DragonTones> = {
	red: {
		body: I.mushroomRed,
		bodyShadow: I.crimson,
		belly: I.sunYellow,
		wing: I.terracotta,
		wingShadow: I.autumnOrangeDark,
		horn: I.cream,
		eye: I.sunYellow,
	},
	teal: {
		body: I.gladeBase,
		bodyShadow: I.gladeShadow,
		belly: I.gladeHighlight,
		wing: I.periwinkle,
		wingShadow: I.plum,
		horn: I.cream,
		eye: I.sunYellow,
	},
};

const CELL = 2;
const SEED = 20261222;

function softOptions(seed: number, edgeFeatherPx = 1) {
	// gen-world-art.ts's worldArtSoftenOptions, so this art matches the props.
	return {
		...DEFAULT_SOFTEN_OPTIONS,
		cellSize: CELL,
		jitterStrength: 0,
		grainStrength: 0,
		bloomStrength: 0.12,
		bloomThreshold: 235,
		edgeFeatherPx,
		seed,
	};
}

function render(
	grid: Grid,
	name: string,
	palette: RGB[],
	seed: number,
	feather?: number,
) {
	const crisp = renderPixelMap(toPixelMap(name, grid), palette);
	return { crisp, soft: soften(crisp, softOptions(seed, feather)) };
}

async function write(
	name: string,
	crisp: RawImage,
	soft: RawImage,
): Promise<void> {
	await writeRawRgbaPng(
		await upscaleNearest(crisp, 8),
		path.join(placeholdersDir, `${name}.png`),
	);
	await writeRawRgbaPng(soft, path.join(placeholdersDir, `${name}_soft.png`));
}

export interface TowerArtImages {
	towers: { storeys: number; body: RawImage; tint: RawImage[] }[];
	landing: RawImage;
	mapIcon: RawImage;
	floor: RawImage[];
	wall: RawImage;
	sky: RawImage;
	clouds: RawImage[];
	dragons: RawImage[][];
	torch: RawImage[];
	banner: { body: RawImage; cloth: RawImage };
	meadow: RawImage[];
}

async function generate(palette: RGB[]): Promise<TowerArtImages> {
	let seed = SEED;
	const next = () => seed++;
	const towers: TowerArtImages["towers"] = [];
	for (const storeys of TOWER_STOREY_COUNTS) {
		const art = buildTower(TOWER_PALETTE, storeys);
		// One seed per tower so every flag frame softens alike.
		const s = next();
		const body = render(art.body, `tower_${storeys}_body`, palette, s);
		const tints = art.tintFrames.map((g, i) =>
			render(g, `tower_${storeys}_tint_${i}`, palette, s),
		);
		await write(`tower_${storeys}_body`, body.crisp, body.soft);
		await write(
			`tower_${storeys}_tint_strip`,
			concatHorizontal(tints.map((t) => t.crisp)),
			concatHorizontal(tints.map((t) => t.soft)),
		);
		towers.push({ storeys, body: body.soft, tint: tints.map((t) => t.soft) });
	}
	const landing = render(
		buildLanding(LANDING_PALETTE),
		"tower_landing",
		palette,
		next(),
	);
	await write("tower_landing", landing.crisp, landing.soft);
	const icon = render(
		buildMapTowerIcon({
			...TOWER_PALETTE,
			roof: I.mushroomRed,
			roofShadow: I.crimson,
		}),
		"ui_map_tower",
		palette,
		next(),
	);
	await write("ui_map_tower", icon.crisp, icon.soft);

	const floorSeed = next();
	const floor = buildCastleFloorFrames(CASTLE_PALETTE).map((g, i) =>
		render(g, `castle_floor_${i}`, palette, floorSeed + i * 0, 2),
	);
	await write(
		"castle_floor_tiles",
		composeSheet(
			floor.map((f) => f.crisp),
			5,
		),
		composeSheet(
			floor.map((f) => f.soft),
			5,
		),
	);
	const wall = render(
		buildWindowWall(CASTLE_PALETTE),
		"castle_wall",
		palette,
		next(),
		0,
	);
	await write("castle_wall", wall.crisp, wall.soft);
	const sky = render(
		buildSky(CASTLE_PALETTE),
		"castle_sky",
		palette,
		next(),
		0,
	);
	await write("castle_sky", sky.crisp, sky.soft);
	const clouds: RawImage[] = [];
	for (const c of buildClouds(CASTLE_PALETTE)) {
		const r = render(c.grid, `castle_cloud_${c.name}`, palette, next(), 2);
		await write(`castle_cloud_${c.name}`, r.crisp, r.soft);
		clouds.push(r.soft);
	}
	const dragons: RawImage[][] = [];
	for (const [name, tones] of Object.entries(DRAGONS)) {
		const s = next();
		const frames = Array.from({ length: DRAGON_FRAME_COUNT }, (_, f) =>
			render(
				buildDragonFrame(CASTLE_PALETTE, tones, f),
				`castle_dragon_${name}_${f}`,
				palette,
				s,
			),
		);
		await write(
			`castle_dragon_${name}_strip`,
			concatHorizontal(frames.map((f) => f.crisp)),
			concatHorizontal(frames.map((f) => f.soft)),
		);
		dragons.push(frames.map((f) => f.soft));
	}
	const torchSeed = next();
	const torch = Array.from({ length: TORCH_FRAME_COUNT }, (_, f) =>
		render(
			buildTorchFrame(CASTLE_PALETTE, f),
			`castle_torch_${f}`,
			palette,
			torchSeed,
		),
	);
	await write(
		"castle_torch_strip",
		concatHorizontal(torch.map((f) => f.crisp)),
		concatHorizontal(torch.map((f) => f.soft)),
	);
	const bannerSeed = next();
	const banner = buildBanner(CASTLE_PALETTE);
	const bannerBody = render(banner.body, "castle_banner", palette, bannerSeed);
	const bannerCloth = render(
		banner.cloth,
		"castle_banner_cloth",
		palette,
		bannerSeed,
	);
	await write("castle_banner", bannerBody.crisp, bannerBody.soft);
	await write("castle_banner_cloth", bannerCloth.crisp, bannerCloth.soft);

	const meadow = buildBiomeTileFrames({
		shadow: I.meadowShadow,
		base: I.meadowBase,
		highlight: I.meadowHighlight,
	}).map((g, i) => render(g, `meadow_${i}`, palette, 1, 2).soft);
	return {
		towers,
		landing: landing.soft,
		mapIcon: icon.soft,
		floor: floor.map((f) => f.soft),
		wall: wall.soft,
		sky: sky.soft,
		clouds,
		dragons,
		torch: torch.map((f) => f.soft),
		banner: { body: bannerBody.soft, cloth: bannerCloth.soft },
		meadow,
	};
}

export async function loadPalette(): Promise<RGB[]> {
	return JSON.parse(await readFile(paletteJsonPath, "utf8")).colors.map(
		(c: { rgb: RGB }) => c.rgb,
	);
}

export async function generateTowerArt(): Promise<TowerArtImages> {
	await mkdir(placeholdersDir, { recursive: true });
	return generate(await loadPalette());
}

/** Multiply tint, as Phaser's setTint does. */
export function tinted(image: RawImage, color: number): RawImage {
	const data = Buffer.from(image.data);
	const rgb = [(color >> 16) & 255, (color >> 8) & 255, color & 255];
	for (let i = 0; i < data.length; i += 4)
		for (let c = 0; c < 3; c++)
			data[i + c] = Math.round(((data[i + c] ?? 0) * (rgb[c] ?? 255)) / 255);
	return { data, width: image.width, height: image.height };
}

export function blank(
	width: number,
	height: number,
	rgba?: [number, number, number, number],
): RawImage {
	const data = Buffer.alloc(width * height * 4);
	if (rgba) for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
	return { data, width, height };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	const art = await generateTowerArt();
	console.log(
		`tower art: ${art.towers.length} towers, landing, map icon, ${art.floor.length} floor frames, wall, sky, ${art.clouds.length} clouds, ${art.dragons.length} dragons, torch, banner`,
	);
}
