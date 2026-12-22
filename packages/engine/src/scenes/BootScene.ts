import {
	EMBED_INDEX_FILENAME,
	type EmbedVerdict,
	GIT_META_FILENAME,
	type GitMeta,
	MEDIA_INDEX_FILENAME,
	type MediaPreview,
	MONSTER_INDEX_FILENAME,
	type Monster,
	mergeMonsterIndex,
	parseEmbedIndex,
	parseGitMeta,
	parseMediaIndex,
	parseMonsterIndex,
	parseShowcase,
	parseSignIndex,
	parseTowers,
	SHOWCASE_FILENAME,
	type Showcase,
	SIGN_INDEX_FILENAME,
	type SignEntry,
	TOWERS_FILENAME,
	validateManifest,
	validateShelf,
} from "@cabn/world-schema";
import Phaser from "phaser";
import { resolveBundleUrl, resolveRelativeUrl } from "../render/resolveUrl.js";
import { perfMark } from "../systems/perfMarks.js";
import {
	SCENE_LOADING_REGISTRY_KEY,
	type SceneLoadCoordinator,
} from "../systems/sceneLoading.js";

export type BootSceneData =
	| {
			worldUrl: string;
			returnTo?: { shelfUrl: string };
			/** This world's position in shelf.json's `worlds` (ShelfScene sets it); absent when a host boots a world directly. */
			shelfIndex?: number;
			/** Set when the rift reloads into an alternate universe: history.json stays the main world's (`historyBase`). */
			universe?: { slug: string; branch: string; historyBase: string };
	  }
	| { shelfUrl: string };

/**
 * Fetches and validates world.json/shelf.json before anything else touches
 * it — a malformed bundle should fail loudly here, not surface as a
 * confusing missing-sprite or undefined-position error three scenes later.
 */
export class BootScene extends Phaser.Scene {
	private target!: BootSceneData;
	/** Set by the loader when the manifest request itself failed (network, 404), so the error can say which. */
	private fetchFailure: string | null = null;

	constructor() {
		// active: false — Phaser would otherwise auto-start the first scene in
		// the game config's scene array before init() ever runs.
		super({ key: "boot", active: false });
	}

	init(data: BootSceneData): void {
		this.target = data;
		perfMark(
			"shelfUrl" in data ? "cabn:boot:shelf-start" : "cabn:boot:world-start",
		);
	}

	preload(): void {
		// Phaser's loader skips a key already in the cache, so without this a
		// second world (another cabin, or a universe through the rift) would
		// boot with the first world's manifest.
		this.cache.json.remove("shelf-manifest");
		this.cache.json.remove("world-manifest");
		this.fetchFailure = null;
		this.load.once(
			Phaser.Loader.Events.FILE_LOAD_ERROR,
			(file: Phaser.Loader.File) => {
				// A 2xx that failed is a parse error (an SPA fallback page), not a fetch failure.
				const status = file.xhrLoader?.status ?? 0;
				if (status >= 200 && status < 300) return;
				this.fetchFailure = status ? `HTTP ${status}` : "no response";
			},
		);
		if ("shelfUrl" in this.target) {
			this.load.json("shelf-manifest", this.target.shelfUrl);
		} else {
			this.load.json("world-manifest", resolveBundleUrl(this.target.worldUrl));
		}
	}

	create(): void {
		// A manifest's own dir is the base for every relative path inside it
		// (chunks/<id>.json, a shelf entry's worldUrl, etc.) — derived here once
		// instead of re-parsed by every consumer downstream.
		if ("shelfUrl" in this.target) {
			const raw = this.cache.json.get("shelf-manifest");
			let shelfManifest: ReturnType<typeof validateShelf>;
			try {
				shelfManifest = validateShelf(raw);
			} catch {
				this.failBoot("shelf.json");
				return;
			}
			const shelfBase = this.target.shelfUrl.slice(
				0,
				this.target.shelfUrl.lastIndexOf("/") + 1,
			);
			perfMark("cabn:boot:shelf-manifest-ready");
			this.scene.start("preload", {
				shelfManifest,
				shelfBase,
				shelfUrl: this.target.shelfUrl,
			});
			return;
		}

		const raw = this.cache.json.get("world-manifest");
		let baseManifest: ReturnType<typeof validateManifest>;
		try {
			baseManifest = validateManifest(raw);
		} catch {
			this.failBoot("world.json");
			return;
		}
		const worldBase = this.target.worldUrl.slice(
			0,
			this.target.worldUrl.lastIndexOf("/") + 1,
		);
		const { returnTo, shelfIndex, universe } = this.target;
		const historyBase = universe?.historyBase ?? worldBase;
		Promise.all([
			loadMediaIndex(resolveRelativeUrl(worldBase, MEDIA_INDEX_FILENAME)),
			loadMonsterIndex(resolveRelativeUrl(worldBase, MONSTER_INDEX_FILENAME)),
			loadEmbedIndex(resolveRelativeUrl(worldBase, EMBED_INDEX_FILENAME)),
			loadSignIndex(resolveRelativeUrl(worldBase, SIGN_INDEX_FILENAME)),
			this.registry.get(HISTORY_REGISTRY_KEY) === false
				? Promise.resolve(null)
				: loadGitMeta(resolveRelativeUrl(historyBase, GIT_META_FILENAME)),
			loadShowcase(resolveRelativeUrl(worldBase, SHOWCASE_FILENAME)),
			loadTowers(resolveRelativeUrl(worldBase, TOWERS_FILENAME)),
		]).then(
			([
				media,
				extraMonsters,
				embeds,
				signs,
				gitMeta,
				showcase,
				towersJson,
			]) => {
				if (!this.scene.isActive()) return;
				perfMark("cabn:boot:sidecars-ready");
				// Merged here, once, so every scene and HUD piece downstream sees one
				// `manifest.monsters` and never needs to know monsters.json exists.
				const manifest = mergeMonsterIndex(baseManifest, extraMonsters);
				this.scene.start("preload", {
					manifest,
					worldBase,
					returnTo,
					media,
					...(shelfIndex !== undefined ? { shelfIndex } : {}),
					embeds,
					signs,
					showcase,
					towers: parseTowers(towersJson, baseManifest),
					...(gitMeta
						? {
								git: {
									meta: gitMeta,
									historyBase,
									universe: universe
										? { slug: universe.slug, branch: universe.branch }
										: null,
								},
							}
						: {}),
				});
			},
		);
	}

	private failBoot(file: "world.json" | "shelf.json"): void {
		const loading = this.registry.get(SCENE_LOADING_REGISTRY_KEY) as
			| SceneLoadCoordinator
			| undefined;
		const target = this.target;
		const shelfUrl =
			"shelfUrl" in target ? undefined : target.returnTo?.shelfUrl;
		loading?.fail({
			...bootFailureCopy(file, this.fetchFailure),
			retry: () => this.scene.restart(target),
			...(shelfUrl ? { back: () => this.scene.restart({ shelfUrl }) } : {}),
		});
	}
}

/** Tells a manifest that never arrived (retrying may help) from one that arrived unreadable (it won't). */
function bootFailureCopy(
	file: "world.json" | "shelf.json",
	fetchFailure: string | null,
): { message: string; detail: string } {
	const what = file === "shelf.json" ? "the shelf" : "this world";
	return fetchFailure
		? {
				message: `The path to ${what} has washed out.`,
				detail: `${file} couldn't be fetched (${fetchFailure}).`,
			}
		: {
				message: `The map of ${what} is torn.`,
				detail: `${file} isn't something this version of cabn can read.`,
			};
}

/**
 * media.json is optional (bundles from before it existed don't have one) and
 * advisory (a portal without an entry just shows world.json's preview), so
 * every failure here — 404, an HTML fallback page, bad JSON, a future
 * version — resolves to "no media" rather than failing the world load.
 * Plain fetch, not the Phaser loader, for the same reason: a loader error
 * would be treated as a broken boot.
 */
async function loadMediaIndex(url: string): Promise<Map<string, MediaPreview>> {
	try {
		const res = await fetch(url);
		if (!res.ok) return new Map();
		return parseMediaIndex(await res.json());
	} catch {
		return new Map();
	}
}

/** Same contract as loadMediaIndex: optional, advisory, never fails the load. */
async function loadMonsterIndex(url: string): Promise<Monster[]> {
	try {
		const res = await fetch(url);
		if (!res.ok) return [];
		return parseMonsterIndex(await res.json());
	} catch {
		return [];
	}
}

/** game.registry key for CabnGameOptions.history; false skips git/meta.json, so the world has no rift, timeline or pensieve. */
export const HISTORY_REGISTRY_KEY = "historyEnabled";

/** git/meta.json: same optional/advisory contract — no git directory just means no rift, timeline or pensieve. */
async function loadGitMeta(url: string): Promise<GitMeta | null> {
	try {
		const res = await fetch(url);
		if (!res.ok) return null;
		return parseGitMeta(await res.json());
	} catch {
		return null;
	}
}

/** embeds.json: same optional/advisory contract as media.json — any failure means "no verdicts", i.e. every url preview is tried as a live iframe as before. */
async function loadEmbedIndex(url: string): Promise<Map<string, EmbedVerdict>> {
	try {
		const res = await fetch(url);
		if (!res.ok) return new Map();
		return parseEmbedIndex(await res.json());
	} catch {
		return new Map();
	}
}

/** showcase.json: same optional/advisory contract as media.json — any failure means no hero and no description, as before it existed. */
async function loadShowcase(url: string): Promise<Showcase> {
	try {
		const res = await fetch(url);
		if (!res.ok) return parseShowcase(null);
		return parseShowcase(await res.json());
	} catch {
		return parseShowcase(null);
	}
}

/** towers.json: the raw JSON, checked against the manifest by parseTowers; any failure (or no file: a flat world) is null. */
async function loadTowers(url: string): Promise<unknown> {
	try {
		const res = await fetch(url);
		if (!res.ok) return null;
		return await res.json();
	} catch {
		return null;
	}
}

/** signs.json: same optional/advisory contract as media.json — any failure means a world without signs. */
async function loadSignIndex(url: string): Promise<SignEntry[]> {
	try {
		const res = await fetch(url);
		if (!res.ok) return [];
		return parseSignIndex(await res.json());
	} catch {
		return [];
	}
}
