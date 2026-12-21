import { afterEach, describe, expect, test } from "vitest";
import {
	BATTLE_FX_MONSTER_SPECIES,
	MONSTER_DEFEAT_FRAME_COUNT,
	monsterDefeatKey,
	monsterHitKey,
	setAssetBaseUrl,
} from "../src/assetPaths.js";
import {
	type BattleFxAnim,
	type BattleFxGame,
	battleFxAnims,
	battleFxTextures,
	loadBattleFx,
	monsterDefeatAnim,
	monsterHitAnim,
} from "../src/render/battleFx.js";

function fakeGame(existing: string[] = []) {
	const textures = new Set(existing);
	const anims = new Map<string, BattleFxAnim>();
	const added: string[] = [];
	const game: BattleFxGame = {
		textures: {
			exists: (key) => textures.has(key),
			addImage: (key) => {
				textures.add(key);
				added.push(key);
			},
		},
		anims: {
			exists: (key) => anims.has(key),
			create: (config) => anims.set(config.key, config),
		},
	};
	return { game, anims, added };
}

const fakeImage = {} as HTMLImageElement;

afterEach(() => setAssetBaseUrl(undefined));

describe("battle FX background load", () => {
	test("covers a hit and every defeat frame per species", () => {
		expect(battleFxTextures()).toHaveLength(
			BATTLE_FX_MONSTER_SPECIES.length * (1 + MONSTER_DEFEAT_FRAME_COUNT),
		);
	});

	test("a defeat animation needs all of its frames", () => {
		const have = new Set([
			monsterHitKey("ghost"),
			monsterDefeatKey("ghost", 0),
			monsterDefeatKey("ghost", 1),
		]);
		const keys = battleFxAnims((k) => have.has(k)).map((a) => a.key);
		expect(keys).toEqual([monsterHitAnim("ghost")]);
	});

	test("loads every frame through the asset base and registers the animations", async () => {
		setAssetBaseUrl("/static/cabn");
		const { game, anims, added } = fakeGame();
		const urls: string[] = [];
		await loadBattleFx(game, async (url) => {
			urls.push(url);
			return fakeImage;
		});
		expect(added).toHaveLength(battleFxTextures().length);
		expect(urls.every((u) => u.startsWith("/static/cabn/placeholders/"))).toBe(
			true,
		);
		for (const species of BATTLE_FX_MONSTER_SPECIES) {
			expect(anims.has(monsterHitAnim(species))).toBe(true);
			expect(anims.get(monsterDefeatAnim(species))?.frames).toHaveLength(
				MONSTER_DEFEAT_FRAME_COUNT,
			);
		}
	});

	test("a failed frame leaves only that species' defeat unregistered", async () => {
		const { game, anims } = fakeGame();
		const broken = monsterDefeatKey("imp", 1);
		const brokenPath = battleFxTextures().find((t) => t.key === broken)?.path;
		await loadBattleFx(game, async (url) => {
			if (url === brokenPath) throw new Error("decode failed");
			return fakeImage;
		});
		expect(anims.has(monsterDefeatAnim("imp"))).toBe(false);
		expect(anims.has(monsterHitAnim("imp"))).toBe(true);
		expect(anims.has(monsterDefeatAnim("ghost"))).toBe(true);
	});

	test("skips textures already present and animations already registered", async () => {
		const ghostHit = monsterHitKey("ghost");
		const { game, anims, added } = fakeGame([ghostHit]);
		anims.set(monsterHitAnim("ghost"), {
			key: monsterHitAnim("ghost"),
			frames: [{ key: ghostHit }],
			frameRate: 1,
		});
		await loadBattleFx(game, async () => fakeImage);
		expect(added).not.toContain(ghostHit);
		expect(anims.get(monsterHitAnim("ghost"))?.frameRate).toBe(1);
	});

	test("does nothing to a game destroyed mid-load", async () => {
		const { game, anims, added } = fakeGame();
		await loadBattleFx(
			game,
			async () => fakeImage,
			() => false,
		);
		expect(added).toEqual([]);
		expect(anims.size).toBe(0);
	});
});
