import { useEffect, useRef, useState } from "react";
import {
	type CabnGameHandle,
	type CabnGameTarget,
	createCabnGame,
} from "../game.js";
import { configureMedia } from "../render/mediaSources.js";
import type { OwnerCapability } from "../systems/ownerApi.js";
import type { OwnerSignsApi } from "../systems/ownerSigns.js";
import { BagTray } from "./BagTray.js";
import { EditorOverlay } from "./EditorOverlay.js";
import { EncounterBanner } from "./EncounterBanner.js";
import { FileOverlay } from "./FileOverlay.js";
import { FileStatusLine } from "./FileStatusLine.js";
import { GuideDialog } from "./GuideDialog.js";
import { LayerSaveNotice } from "./LayerSaveNotice.js";
import { LoadingOverlay } from "./LoadingOverlay.js";
import { MarkdownPreview } from "./MarkdownPreview.js";
import { MonsterCounter } from "./MonsterCounter.js";
import { OrbSearch } from "./OrbSearch.js";
import { Pensieve } from "./Pensieve.js";
import { PetLayer } from "./PetLayer.js";
import { PortalLivePage } from "./PortalLivePage.js";
import { PortalPreviewDock } from "./PortalPreviewDock.js";
import { PixelTheme } from "./pixelTheme.js";
import { RunOverlay } from "./RunOverlay.js";
import { SceneTransitionOverlay } from "./SceneTransitionOverlay.js";
import { SettingsCorner } from "./SettingsCorner.js";
import { ShelfWorldCard } from "./ShelfWorldCard.js";
import { Signs } from "./SignPanels.js";
import { SpyglassPanel } from "./SpyglassPanel.js";
import { ToolHotbar } from "./ToolHotbar.js";
import { UniverseBadge } from "./UniverseBadge.js";
import { UniversePicker } from "./UniversePicker.js";
import { VictoryToast } from "./VictoryToast.js";
import { WorldMap } from "./WorldMap.js";

// Exactly one of the two: a plain worldUrl boots straight into that world (no
// shelf to return to); shelfUrl boots into the shelf hub, which then boots
// worlds itself as the player walks into cabins (see ShelfScene).
export type CabnGameProps = ({ worldUrl: string } | { shelfUrl: string }) & {
	/**
	 * Fires once per mount with the freshly-created game/store/bus, and again
	 * with null on unmount. Optional — added for host apps that need their own
	 * hooks into the store (e.g. a browser e2e test asserting on game state);
	 * CabnGame itself never calls this for anything internal.
	 */
	onGameReady?: (handle: CabnGameHandle | null) => void;
	/**
	 * Where the host serves pdf.js's worker (pdfjs-dist/build/pdf.worker.min.mjs,
	 * same exact version as the engine's). Required for PDF previews — cabn
	 * never fetches it from a CDN; without it PDFs show a "viewer unavailable"
	 * notice. A Vite host can pass `import url from "pdfjs-dist/build/pdf.worker.min.mjs?url"`.
	 */
	pdfWorkerUrl?: string;
	/**
	 * Owner capability — only `cabn serve --owner`'s host page passes one
	 * (built by `@cabn/engine/owner` against its loopback owner API). `git`
	 * gives the rift's picker an Owner tab (commit edits, create/switch
	 * branches in the real repository); `signs` gives sign placing and edit
	 * controls; `layers` their toggles. The owner reaches all of them through
	 * one key, O, the owner's toolkit. A hosted build or the demo never passes it.
	 */
	owner?: OwnerCapability;
	/** Older spelling of `owner.signs`, still accepted; `owner.signs` wins when both are given. */
	ownerSigns?: OwnerSignsApi;
	/**
	 * Where the host serves cabn's sprite set (the engine's
	 * assets/generated/{originals,placeholders}, as `cabn` copies them).
	 * Default "/assets". A change re-creates the game, like a new worldUrl.
	 * One base per page: the last CabnGame mounted sets it for all.
	 */
	assetBaseUrl?: string;
	/** false hides and disables the AI pets entirely. Default true. Read when the game is created. */
	pets?: boolean;
	/**
	 * false: never request the world's git history (`git/meta.json`), for a
	 * host whose worlds were built with `--no-history`; the rift, timeline and
	 * pensieve stay away, as they would after a 404. Default true. A change
	 * re-creates the game.
	 */
	history?: boolean;
	/**
	 * true lets the markdown preview load pictures from absolute `https:`
	 * addresses (nothing else; see `safeImageUrl`). Default false: images show
	 * as their alt text. The host page's CSP must allow `img-src https:`, and
	 * a viewer's browser then contacts image hosts the repo's author chose
	 * (README, "Images in the markdown preview").
	 */
	markdownImages?: boolean;
};

export function CabnGame(props: CabnGameProps): React.ReactElement {
	const containerRef = useRef<HTMLDivElement>(null);
	// State, not a ref: FileOverlay needs a re-render once the game (and its
	// store) exists, and mutating a ref alone never schedules one.
	const [handle, setHandle] = useState<CabnGameHandle | null>(null);
	// Destructured to stable primitives, not the `props` object itself, so the
	// effect below re-creates the game exactly when the target url changes —
	// not on every render (props is a fresh object every time).
	const worldUrl = "worldUrl" in props ? props.worldUrl : undefined;
	const shelfUrl = "shelfUrl" in props ? props.shelfUrl : undefined;
	const { onGameReady, pdfWorkerUrl, owner, ownerSigns, assetBaseUrl } = props;
	const pets = props.pets !== false;
	const history = props.history !== false;
	const signsApi = owner?.signs ?? ownerSigns;

	useEffect(() => {
		if (!handle) return;
		handle.store.getState().setOwnerSigns(signsApi ?? null);
	}, [handle, signsApi]);

	const layers = owner?.layers;
	useEffect(() => {
		if (!handle) return;
		handle.store.getState().setWorldLayers(layers ?? []);
	}, [handle, layers]);

	useEffect(() => {
		if (pdfWorkerUrl !== undefined) configureMedia({ pdfWorkerUrl });
	}, [pdfWorkerUrl]);

	const [busy, setBusy] = useState(false);
	useEffect(() => {
		if (!handle) return;
		const sync = () => {
			const { loading } = handle.store.getState();
			setBusy(loading.active || loading.visible);
		};
		sync();
		return handle.store.subscribe(sync);
	}, [handle]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: onGameReady is deliberately excluded — an inline arrow-function prop (the common case) is a fresh reference every render and would re-create the whole game each time.
	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		const target: CabnGameTarget =
			worldUrl !== undefined ? { worldUrl } : { shelfUrl: shelfUrl as string };
		const next = createCabnGame(container, target, {
			assetBaseUrl,
			pets,
			history,
		});
		setHandle(next);
		onGameReady?.(next);

		return () => {
			next.game.destroy(true);
			setHandle(null);
			onGameReady?.(null);
		};
		// worldUrl/shelfUrl changing is treated as a fresh game, not a hot-swap —
		// Phaser's scene graph doesn't cleanly support re-pointing an already-
		// booted world/shelf at a different bundle mid-flight. Same for the
		// asset base (textures are cached per game) and pets (a pet sprite is
		// created with the world, not toggled).
	}, [worldUrl, shelfUrl, assetBaseUrl, pets, history]);

	return (
		<div
			style={{ position: "relative", width: "100%", height: "100%" }}
			aria-busy={busy}
			data-testid="cabn-game-root"
		>
			<div ref={containerRef} style={{ width: "100%", height: "100%" }} />
			{handle && (
				<PixelTheme store={handle.store}>
					{/* First, so every HUD panel after it stacks above this in-world layer. */}
					<PortalLivePage store={handle.store} bus={handle.bus} />
					<FileOverlay store={handle.store} />
					<FileStatusLine store={handle.store} bus={handle.bus} />
					<MarkdownPreview
						store={handle.store}
						images={props.markdownImages === true}
					/>
					<PortalPreviewDock store={handle.store} bus={handle.bus} />
					<ShelfWorldCard store={handle.store} />
					<ToolHotbar store={handle.store} bus={handle.bus} owner={owner} />
					<SpyglassPanel store={handle.store} bus={handle.bus} />
					<OrbSearch store={handle.store} bus={handle.bus} />
					<BagTray store={handle.store} bus={handle.bus} />
					<SettingsCorner store={handle.store} />
					<WorldMap store={handle.store} bus={handle.bus} />
					<MonsterCounter store={handle.store} />
					<EncounterBanner store={handle.store} bus={handle.bus} />
					<VictoryToast store={handle.store} />
					<GuideDialog store={handle.store} />
					<UniverseBadge store={handle.store} />
					<UniversePicker store={handle.store} bus={handle.bus} owner={owner} />
					<Pensieve store={handle.store} />
					<Signs store={handle.store} bus={handle.bus} />
					{pets && <PetLayer store={handle.store} bus={handle.bus} />}
					<EditorOverlay store={handle.store} bus={handle.bus} />
					<RunOverlay store={handle.store} bus={handle.bus} />
					<LayerSaveNotice store={handle.store} bus={handle.bus} />
					<SceneTransitionOverlay store={handle.store} bus={handle.bus} />
					<LoadingOverlay store={handle.store} />
				</PixelTheme>
			)}
		</div>
	);
}
