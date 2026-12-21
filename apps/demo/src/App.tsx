import { CabnGame, type CabnGameHandle } from "@cabn/engine";
// Emitted by Vite as a hashed file in this build's own assets — pdf.js's
// worker is served from the demo's origin, never a CDN.
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { applyE2eLowRes } from "./e2eLowRes";

// build:world (see scripts/build-world.mjs) converts both demo projects and
// writes a shelf.json listing them here, under public/, so it's served as a
// static file by both `vite` (dev) and the production build.
const SHELF_URL = "/worlds/shelf.json";
// ?history=0 exercises CabnGame's history={false} (e2e/history-opt-out.spec.ts); the demo's worlds do ship history.
const HISTORY =
	new URLSearchParams(window.location.search).get("history") !== "0";

// Ships in every build (this file's code runs regardless), but only ever
// touches `window` when a page is explicitly loaded with ?e2e=1 — the CI
// browser smoke test's own trigger, never set by a real visitor. A build-time
// MODE check was the other option; this one needs no separate "test" build,
// so `vite preview` of the same production bundle the demo actually ships is
// what the smoke test exercises.
function exposeTestHookIfRequested(handle: CabnGameHandle | null): void {
	if (new URLSearchParams(window.location.search).get("e2e") !== "1") return;
	const w = window as unknown as {
		__cabnStore: unknown;
		__cabnBus: unknown;
		__cabnGame: unknown;
	};
	w.__cabnStore = handle?.store ?? undefined;
	w.__cabnBus = handle?.bus ?? undefined;
	// The file-caret e2e reads FileScene's camera to click an exact character.
	w.__cabnGame = handle?.game ?? undefined;
	const factor = (window as unknown as { __CABN_E2E_LOWRES?: number })
		.__CABN_E2E_LOWRES;
	const game = handle?.game;
	if (game && factor) {
		if (game.isBooted) applyE2eLowRes(game, factor);
		else game.events.once("ready", () => applyE2eLowRes(game, factor));
	}
}

export function App(): React.ReactElement {
	return (
		<div
			style={{
				display: "flex",
				flexDirection: "column",
				height: "100vh",
				width: "100vw",
				fontFamily: '"Courier New", monospace',
			}}
		>
			<header
				style={{
					padding: "10px 20px",
					background: "#322214",
					color: "#edeee4",
					borderBottom: "3px solid #8c461f",
					display: "flex",
					alignItems: "baseline",
					gap: 12,
				}}
			>
				<h1 style={{ margin: 0, fontSize: 18 }}>cabn</h1>
				{/* Hidden under 480px (index.html): the hero preview is 360px wide, and the hint takes a third of its height. */}
				<span className="demo-hint" style={{ opacity: 0.8, fontSize: 13 }}>
					walk the shelf of worlds — WASD/arrows or click to move, Enter or
					click to go in (cabin, portal) or out (bonfire); inside a file click
					and type to edit, Esc to leave
				</span>
			</header>
			<div style={{ flex: 1, minHeight: 0 }}>
				<CabnGame
					shelfUrl={SHELF_URL}
					onGameReady={exposeTestHookIfRequested}
					pdfWorkerUrl={pdfWorkerUrl}
					history={HISTORY}
				/>
			</div>
		</div>
	);
}
