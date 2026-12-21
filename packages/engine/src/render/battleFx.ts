import {
	assetUrl,
	BATTLE_FX_MONSTER_SPECIES,
	MONSTER_DEFEAT_FRAME_COUNT,
	monsterDefeatKey,
	monsterDefeatPath,
	monsterHitKey,
	monsterHitPath,
} from "../assetPaths.js";

/**
 * Battle frames (hit flash + defeat poof) are only drawn once a fight starts
 * in a file, yet they were ~1/3 of the sprite bytes PreloadScene made every
 * visitor wait for (2026-12-21 mobile audit). They now load after the first
 * world or shelf is up. A fight before they land keeps render/monsterSprite's
 * tween-only fallback, which it already had for missing art.
 */
export const BATTLE_FX_DEFER_MS = 2500;

export function monsterHitAnim(species: string): string {
	return `monster-hit-${species}`;
}

export function monsterDefeatAnim(species: string): string {
	return `monster-defeat-${species}`;
}

export interface BattleFxTexture {
	key: string;
	path: string;
}

export function battleFxTextures(): BattleFxTexture[] {
	return BATTLE_FX_MONSTER_SPECIES.flatMap((species) => [
		{ key: monsterHitKey(species), path: monsterHitPath(species) },
		...Array.from({ length: MONSTER_DEFEAT_FRAME_COUNT }, (_, i) => ({
			key: monsterDefeatKey(species, i),
			path: monsterDefeatPath(species, i),
		})),
	]);
}

export interface BattleFxAnim {
	key: string;
	frames: { key: string }[];
	frameRate: number;
	repeat?: number;
}

/**
 * The animations to register given which textures exist. Registered as
 * animations (even the one-frame hit) so render/monsterSprite.ts can test
 * anims.exists(); a defeat needs all of its frames or none is registered.
 */
export function battleFxAnims(
	hasTexture: (key: string) => boolean,
): BattleFxAnim[] {
	const anims: BattleFxAnim[] = [];
	for (const species of BATTLE_FX_MONSTER_SPECIES) {
		const hit = monsterHitKey(species);
		if (hasTexture(hit)) {
			anims.push({
				key: monsterHitAnim(species),
				frames: [{ key: hit }],
				frameRate: 1,
			});
		}
		const defeat = Array.from({ length: MONSTER_DEFEAT_FRAME_COUNT }, (_, i) =>
			monsterDefeatKey(species, i),
		);
		if (defeat.every(hasTexture)) {
			anims.push({
				key: monsterDefeatAnim(species),
				frames: defeat.map((key) => ({ key })),
				frameRate: 10,
				repeat: 0,
			});
		}
	}
	return anims;
}

export interface BattleFxGame {
	textures: {
		exists(key: string): boolean;
		addImage(key: string, source: HTMLImageElement): unknown;
	};
	anims: {
		exists(key: string): boolean;
		create(config: BattleFxAnim): unknown;
	};
}

export type ImageLoader = (url: string) => Promise<HTMLImageElement>;

/**
 * Plain <img> decode rather than a scene's Phaser loader: the fetch must
 * survive the world scene sleeping or restarting under a file view, and
 * textures and animations are game-wide anyway. decode() also rejects an SPA
 * host's index.html answered for a missing sprite, the case PreloadScene's
 * loaded() guards against.
 */
export const loadImageElement: ImageLoader = async (url) => {
	const img = new Image();
	img.crossOrigin = "anonymous";
	img.decoding = "async";
	img.src = url;
	await img.decode();
	return img;
};

/** Loads every missing battle frame, then registers whatever animations are now complete. Never throws: a frame that fails just leaves its fallback. */
export async function loadBattleFx(
	game: BattleFxGame,
	loadImage: ImageLoader = loadImageElement,
	isAlive: () => boolean = () => true,
): Promise<void> {
	const pending = battleFxTextures().filter(
		(t) => !game.textures.exists(t.key),
	);
	await Promise.all(
		pending.map(async (t) => {
			try {
				const img = await loadImage(assetUrl(t.path));
				if (isAlive() && !game.textures.exists(t.key)) {
					game.textures.addImage(t.key, img);
				}
			} catch {
				// Missing or undecodable: the tween-only fallback stays.
			}
		}),
	);
	if (!isAlive()) return;
	for (const anim of battleFxAnims((key) => game.textures.exists(key))) {
		if (!game.anims.exists(anim.key)) game.anims.create(anim);
	}
}
