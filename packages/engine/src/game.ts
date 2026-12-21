import Phaser from "phaser";
import { setAssetBaseUrl } from "./assetPaths.js";
import { createCabnBus } from "./bridge/events.js";
import { createCabnStore } from "./bridge/store.js";
import { BATTLE_FX_DEFER_MS, loadBattleFx } from "./render/battleFx.js";
import { attachKeyboardFocusGate } from "./render/keyboardFocusGate.js";
import type { BootSceneData } from "./scenes/BootScene.js";
import { BootScene, HISTORY_REGISTRY_KEY } from "./scenes/BootScene.js";
import { FileScene } from "./scenes/FileScene.js";
import { PreloadScene } from "./scenes/PreloadScene.js";
import { ShelfScene } from "./scenes/ShelfScene.js";
import { WorldScene } from "./scenes/WorldScene.js";
import { PHASER_FPS_CONFIG } from "./systems/frameTiming.js";
import { prefersReducedMotion } from "./systems/reducedMotion.js";
import {
	SCENE_LOADING_REGISTRY_KEY,
	SceneLoadCoordinator,
	STARTUP_SHELF_LABEL,
	STARTUP_WORLD_LABEL,
} from "./systems/sceneLoading.js";
import { loadTimeOfDayOverride } from "./systems/timeOfDaySettings.js";

/** How often "auto" re-checks the clock — frequent enough that a session left open actually crosses the day/night boundary live, cheap enough (one Date + a couple of comparisons) that it's not worth gating behind anything fancier. */
const TIME_OF_DAY_REFRESH_MS = 60_000;

export interface CabnGameHandle {
	game: Phaser.Game;
	store: ReturnType<typeof createCabnStore>;
	bus: ReturnType<typeof createCabnBus>;
}

/** Boot straight into a single world, or into the shelf hub listing many. */
export type CabnGameTarget = BootSceneData;

export interface CabnGameOptions {
	/** Where the host serves the sprite set (assets/generated/{originals,placeholders}); default "/assets". */
	assetBaseUrl?: string;
	/** false: no AI pets at all (no sprite, corner button, setup panel or chat). Default true. */
	pets?: boolean;
	/** false: never request the bundle's git history (`git/meta.json`), for worlds built without it. Default true. */
	history?: boolean;
}

/**
 * Store/bus live in game.registry rather than being threaded through every
 * scene.start() payload — they're cross-cutting singletons for this game
 * instance, not per-scene data (see bridge/events.ts for the state-vs-event
 * split scenes are expected to respect).
 */
export function createCabnGame(
	parent: HTMLElement,
	target: CabnGameTarget,
	options: CabnGameOptions = {},
): CabnGameHandle {
	// Before the Game exists: PreloadScene reads it when it queues the sprites.
	setAssetBaseUrl(options.assetBaseUrl);
	const store = createCabnStore();
	store.getState().setPetsEnabled(options.pets !== false);
	const bus = createCabnBus();
	store.getState().setTimeOfDayOverride(loadTimeOfDayOverride() ?? "auto");
	const timeOfDayInterval = setInterval(
		() => store.getState().refreshTimeOfDay(),
		TIME_OF_DAY_REFRESH_MS,
	);
	// A backgrounded tab's timers are throttled/paused by the browser, so the
	// 60s interval above can't be trusted to have fired the instant a session
	// left open overnight regains focus — re-resolving on visibilitychange
	// (not "focus", which also fires for e.g. window-manager alt-tab cycling
	// that never actually hid the tab) makes the theme flip land the moment
	// the tab becomes visible again instead of up to 60s later.
	const onVisibilityChange = () => {
		if (document.visibilityState === "visible") {
			store.getState().refreshTimeOfDay();
		}
	};
	document.addEventListener("visibilitychange", onVisibilityChange);

	const game = new Phaser.Game({
		type: Phaser.AUTO,
		parent,
		width: parent.clientWidth || 800,
		height: parent.clientHeight || 600,
		pixelArt: true,
		roundPixels: true,
		backgroundColor: "#1f2a17",
		// The engine plays no Phaser sound (checked 2026-11-17: no this.sound,
		// load.audio or sound manager use). Left on, Phaser built a WebAudio
		// context at boot, 80-110 ms of main-thread time. Anything that adds
		// sound must drop this and unlock audio on the first user gesture.
		audio: { noAudio: true },
		fps: PHASER_FPS_CONFIG,
		physics: {
			default: "arcade",
			arcade: { gravity: { x: 0, y: 0 }, debug: false },
		},
		scale: {
			mode: Phaser.Scale.RESIZE,
			parent,
		},
		// Each scene declares `active: false` in its own constructor (see
		// BootScene et al.) so none of them auto-start — "boot" is kicked off
		// explicitly below, once the target is available to pass as init data.
		scene: [BootScene, PreloadScene, WorldScene, ShelfScene, FileScene],
	});

	const sceneLoading = new SceneLoadCoordinator(
		store,
		bus,
		prefersReducedMotion,
	);
	const detachSceneLoading = sceneLoading.attach();
	sceneLoading.expect(
		"shelfUrl" in target ? STARTUP_SHELF_LABEL : STARTUP_WORLD_LABEL,
	);
	// After the SceneManager's own READY handler, which is what instantiates
	// the scenes; their event emitters then live as long as the game.
	let battleFxTimer: ReturnType<typeof setTimeout> | null = null;
	let destroyed = false;
	const scheduleBattleFx = (): void => {
		if (battleFxTimer !== null) return;
		battleFxTimer = setTimeout(
			() => void loadBattleFx(game, undefined, () => !destroyed),
			BATTLE_FX_DEFER_MS,
		);
	};
	game.events.once(Phaser.Core.Events.READY, () => {
		for (const key of ["world", "shelf"]) {
			game.scene.getScene(key)?.events.on(Phaser.Scenes.Events.CREATE, () => {
				sceneLoading.settled();
				scheduleBattleFx();
			});
		}
	});

	game.registry.set("store", store);
	game.registry.set("bus", bus);
	game.registry.set(HISTORY_REGISTRY_KEY, options.history !== false);
	game.registry.set(SCENE_LOADING_REGISTRY_KEY, sceneLoading);
	const detachKeyboardFocusGate = attachKeyboardFocusGate(
		game,
		() => store.getState().loading.active || store.getState().loading.visible,
	);
	game.events.once(Phaser.Core.Events.DESTROY, () => {
		destroyed = true;
		if (battleFxTimer !== null) clearTimeout(battleFxTimer);
		detachKeyboardFocusGate();
		detachSceneLoading();
		clearInterval(timeOfDayInterval);
		document.removeEventListener("visibilitychange", onVisibilityChange);
	});
	game.scene.start("boot", target);

	return { game, store, bus };
}
