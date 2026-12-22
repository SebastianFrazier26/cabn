import {
	lazy,
	Suspense,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import type { StoreApi } from "zustand/vanilla";
import { assetUrl, MAP_TOWER_ICON_PATH } from "../assetPaths.js";
import type { CabnBus } from "../bridge/events.js";
import type { CabnStore } from "../bridge/store.js";
import { toCssColor } from "../palette.js";
import { isRepoLoaded, loadBrowserRepo } from "../systems/git/loadRepo.js";
import type { CommitChanges, RepoCommit } from "../systems/git/types.js";
import { previewDockOpen } from "../systems/portalFx.js";
import { activeFocusOwner, classifyFocus } from "../systems/uiFocus.js";
import { LAYER_FALLBACK_COLOR } from "../systems/worldLayer.js";
import {
	mapClearings,
	mapProjection,
	mapTowers,
	mergeOverlappingClearings,
	pixelDiscPoints,
	placeMapLabels,
	roadMonsters,
	type WorldMapSummary,
} from "../systems/worldMap.js";
import { LoadingFallback } from "./LoadingOverlay.js";
import { MapBreadcrumb, MapFolders } from "./MapFolders.js";
import { useCabnStore } from "./useCabnStore.js";
import { useLoadingWhile } from "./useLoadingWhile.js";

// Only a world with git history ever shows it, and only after the reader loads.
const MapTimeline = lazy(() =>
	import("./MapTimeline.js").then((m) => ({ default: m.MapTimeline })),
);

interface Props {
	store: StoreApi<CabnStore>;
	bus: CabnBus;
}

export function WorldMap({ store, bus }: Props): React.ReactElement | null {
	const map = useCabnStore(store, (s) => s.worldMap);
	const trail = useCabnStore(store, (s) => s.spaceTrail);
	const mode = useCabnStore(store, (s) => s.mode);
	const open = useCabnStore(store, (s) => s.mapOpen);
	// The dock's header sits in the minimap's corner; M still opens the full map.
	const dockOpen = useCabnStore(store, previewDockOpen);
	const closeRef = useRef<HTMLButtonElement>(null);
	const git = useCabnStore(store, (s) => s.git);
	// null until the git reader loads (lazily: the map itself never pulls the pack in).
	const [commits, setCommits] = useState<RepoCommit[] | null>(null);
	const [loadingTimeline, setLoadingTimeline] = useState(false);
	// Slider position counts from the oldest commit (left) to the newest (right); null = timeline off.
	const [step, setStep] = useState<number | null>(null);
	const [changes, setChanges] = useState<CommitChanges | null>(null);
	const loadTimeline = useMemo(
		() => () => {
			if (!git) return;
			setLoadingTimeline(true);
			loadBrowserRepo(git.historyBase, git.meta)
				.then((repo) => repo.log(git.branch))
				.then(setCommits)
				.catch(() => setCommits([]))
				.finally(() => setLoadingTimeline(false));
		},
		[git],
	);
	useLoadingWhile(store, loadingTimeline, "Reading the world's history…");
	// biome-ignore lint/correctness/useExhaustiveDependencies: reset whenever the map opens/closes or the universe changes.
	useEffect(() => {
		setStep(null);
		setCommits(null);
		if (open && git && isRepoLoaded(git.historyBase)) loadTimeline();
	}, [open, git]);
	const selectedCommit =
		step === null || !commits ? undefined : commits[commits.length - 1 - step];
	useEffect(() => {
		setChanges(null);
		if (!selectedCommit || !git) return;
		let live = true;
		loadBrowserRepo(git.historyBase, git.meta)
			.then((repo) => repo.changes(selectedCommit))
			.then((c) => live && setChanges(c));
		return () => {
			live = false;
		};
	}, [selectedCommit, git]);
	const highlight = useMemo(
		() => new Set(changes?.changes.map((c) => c.path) ?? []),
		[changes],
	);
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			const state = store.getState();
			if (event.metaKey || event.ctrlKey || event.altKey) {
				if (state.mapOpen) event.stopPropagation();
				return;
			}
			if (state.mapOpen && event.key !== "Tab") {
				event.stopPropagation();
				// The timeline slider moves with the arrow keys natively.
				const onSlider =
					(event.target as HTMLElement | null)?.getAttribute?.("type") ===
						"range" && /^(Arrow|Home$|End$|Page)/.test(event.key);
				if (event.key !== "Enter" && event.key !== " " && !onSlider)
					event.preventDefault();
				if (
					!event.repeat &&
					(event.key === "Escape" || event.key.toLowerCase() === "m")
				)
					state.setMapOpen(false);
				return;
			}
			if (
				event.defaultPrevented ||
				event.repeat ||
				event.metaKey ||
				event.ctrlKey ||
				event.altKey
			)
				return;
			if (state.mode !== "world" || !state.worldMap || state.guideOpen) return;
			if (
				activeFocusOwner() === "text" ||
				classifyFocus(event.target as HTMLElement) === "text"
			)
				return;
			if (
				event.key.toLowerCase() !== "m" &&
				!(state.mapOpen && event.key === "Escape")
			)
				return;
			event.preventDefault();
			event.stopPropagation();
			state.setMapOpen(!state.mapOpen);
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [store]);
	useEffect(() => {
		if (!open) return;
		const previous = document.activeElement as HTMLElement | null;
		closeRef.current?.focus();
		return () => {
			previous?.focus();
		};
	}, [open]);
	// A climb into or out of a tower moves the whole page without moving focus
	// (the game reads keys off the window, so focus stays on the page): say
	// where you are now instead. Mounted whatever the map's state, first in
	// both returns: a live region added with its text already set is usually
	// not announced, and the map unmounts while the scene restarts.
	// A bare polite live region, not role="status": the loading card's status
	// is on every world page, and a second one beside it made
	// getByRole("status") ambiguous there.
	const announcer = (
		<div
			aria-live="polite"
			className="cabn-sr-only"
			data-testid="space-announcer"
		>
			{trail && trail.length > 0
				? `You are in ${trail.map((c) => c.label).join(", ")}`
				: ""}
		</div>
	);
	if (!map || mode !== "world") return <>{announcer}</>;
	return (
		<>
			{announcer}
			<div
				className="cabn-panel cabn-minimap"
				data-testid="world-minimap"
				style={{
					display: dockOpen ? "none" : undefined,
					position: "absolute",
					right: 16,
					top: 66,
					zIndex: 5,
					pointerEvents: "auto",
				}}
			>
				<button
					type="button"
					className="cabn-btn neutral"
					style={{ width: "100%" }}
					onClick={(e) => {
						store.getState().setMapOpen(true);
						e.currentTarget.blur();
					}}
				>
					Map (M)
				</button>
				{trail && trail.length > 1 && (
					<div
						data-testid="minimap-space"
						className="cabn-clip-line"
						title={trail.map((c) => c.label).join(" ▸ ")}
						style={{ fontSize: 11, padding: "2px 4px", maxWidth: 200 }}
					>
						in {trail.at(-1)?.label}
					</div>
				)}
				<MapDrawing map={map} store={store} bus={bus} large={false} />
			</div>
			{open && (
				<div
					style={{
						position: "absolute",
						inset: 0,
						zIndex: 12,
						pointerEvents: "auto",
						background: "#0008",
						display: "grid",
						placeItems: "center",
					}}
				>
					<div
						role="dialog"
						aria-modal="true"
						aria-label="World map"
						data-testid="world-map"
						className="cabn-panel"
						style={{
							width: "min(760px, calc(100% - 32px))",
							maxHeight: "calc(100% - 32px)",
							overflow: "auto",
						}}
						onKeyDown={(e) => {
							if (e.key === "Tab") {
								const buttons = Array.from(
									e.currentTarget.querySelectorAll<HTMLElement>(
										"button, input, summary",
									),
								).filter(canTakeFocus);
								const index = buttons.indexOf(
									document.activeElement as HTMLElement,
								);
								e.preventDefault();
								buttons[
									(index + (e.shiftKey ? -1 : 1) + buttons.length) %
										buttons.length
								]?.focus();
							}
						}}
					>
						<div
							style={{
								display: "flex",
								justifyContent: "space-between",
								alignItems: "center",
								padding: 8,
							}}
						>
							{trail ? (
								<MapBreadcrumb
									store={store}
									bus={bus}
									onTravel={() => store.getState().setMapOpen(false)}
								/>
							) : (
								<span>{map.name}</span>
							)}
							<button
								ref={closeRef}
								type="button"
								className="cabn-btn cancel"
								onClick={() => store.getState().setMapOpen(false)}
							>
								Close (Esc)
							</button>
						</div>
						<MapDrawing
							map={map}
							store={store}
							bus={bus}
							large
							highlight={highlight}
						/>
						{git && commits === null && (
							<div
								data-testid="map-timeline"
								style={{ padding: "0 12px 8px", fontSize: 12 }}
							>
								<button
									type="button"
									className="cabn-btn neutral"
									data-testid="map-timeline-load"
									disabled={loadingTimeline}
									onClick={loadTimeline}
								>
									{loadingTimeline
										? "Reading the history…"
										: "Show the commit timeline"}
								</button>
							</div>
						)}
						{commits && commits.length > 0 && (
							<Suspense
								fallback={
									<LoadingFallback
										store={store}
										label="Unrolling the timeline…"
									/>
								}
							>
								<MapTimeline
									commits={commits}
									changes={changes}
									step={step}
									setStep={setStep}
									worldPaths={map.portals}
								/>
							</Suspense>
						)}
						<p style={{ padding: "0 12px", fontSize: 12 }}>
							Gold: you · each clearing shows how many files it holds (clearings
							too close to tell apart share one marker) · red: undefeated
							monsters, with their count · violet diamond: the rift (git
							history) · bright clearings: visited. Select a clearing or a file
							to walk there.
							{map.towers
								? " Towers are folders you can go into: each shows how many files are inside it, and its monsters. Select one to climb in; the folder list below reaches every tower and clearing."
								: ""}
						</p>
						<MapFolders
							store={store}
							bus={bus}
							onTravel={() => store.getState().setMapOpen(false)}
						/>
						<fieldset
							aria-label="Map destinations"
							style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: 8 }}
						>
							{map.portals.map((p) => (
								<button
									type="button"
									className="cabn-btn neutral"
									key={p.id}
									onClick={() => {
										store.getState().setMapOpen(false);
										bus.emit("tool:walk-to-portal", { portalId: p.id });
									}}
								>
									{p.label}
								</button>
							))}
						</fieldset>
					</div>
				</div>
			)}
		</>
	);
}

/**
 * Only what can take focus: focus() on a control inside a closed <details>
 * (other than its own summary) does nothing, and Chrome still gives it a box
 * (content-visibility, not display:none), so a box check alone lets the Tab
 * cycle stick on the folder list.
 */
function canTakeFocus(el: HTMLElement): boolean {
	if ((el as HTMLButtonElement).disabled || el.getClientRects().length === 0)
		return false;
	for (
		let details = el.parentElement?.closest("details");
		details;
		details = details.parentElement?.closest("details")
	) {
		const ownSummary = el.tagName === "SUMMARY" && el.parentElement === details;
		if (!details.open && !ownSummary) return false;
	}
	return true;
}

// The meadow the world is drawn on (the world's own grass and cobble tones),
// so the map reads as the game rather than as a chart over it.
const MEADOW_INK = {
	ground: "#5f9a43",
	groundDots: "#6ead4d",
	roadEdge: "#4a3b2a",
	road: "#cdb98c",
	edge: "#24391b",
	visited: "#b5df74",
	unvisited: "#3f6b30",
	label: "#fff8e1",
	monster: "#e0483e",
};

function MapDrawing({
	map,
	store,
	bus,
	large,
	highlight,
}: Props & {
	map: WorldMapSummary;
	large: boolean;
	highlight?: ReadonlySet<string>;
}): React.ReactElement {
	const rift = useCabnStore(store, (s) => s.riftPos);
	const visited = useCabnStore(store, (s) => s.visitedClusterIds);
	const defeated = useCabnStore(store, (s) => s.defeatedMonsterIds);
	const layerTokens = useCabnStore(store, (s) => s.layerUiTokens);
	const patternId = useId();
	const layerColor = toCssColor(
		layerTokens?.accentPink ?? LAYER_FALLBACK_COLOR,
	);
	// A layer's HUD palette recolours the base world's clearings too; the
	// meadow defaults are the normal world's and would clash with it.
	const ink = layerTokens
		? {
				...MEADOW_INK,
				ground: toCssColor(layerTokens.panelBodyAlt),
				groundDots: toCssColor(layerTokens.panelBody),
				visited: toCssColor(layerTokens.borderOuter),
				unvisited: toCssColor(layerTokens.panelBody),
				edge: toCssColor(layerTokens.textSecondary),
			}
		: MEADOW_INK;
	const width = large ? 720 : 200;
	const height = large ? 400 : 140;
	const project = useMemo(
		() => mapProjection(map, width, height),
		[map, width, height],
	);
	const clearings = useMemo(() => {
		const radiusFor = (portalCount: number) =>
			large
				? portalCount > 0
					? Math.min(13, 7.5 + 0.9 * Math.sqrt(portalCount))
					: 5
				: portalCount > 0
					? 4
					: 3;
		return mergeOverlappingClearings(
			mapClearings(map, defeated, highlight).map((c) => ({
				...c,
				center: project(c.pos),
			})),
			radiusFor,
			new Set(visited),
		).map((c) => ({ ...c, weight: c.portalCount }));
	}, [map, defeated, highlight, project, large, visited]);
	const towers = useMemo(
		() =>
			mapTowers(map, defeated, highlight).map((t) => ({
				...t,
				center: project(t.pos),
			})),
		[map, defeated, highlight, project],
	);
	const towerIcon = large ? { w: 26, h: 34 } : { w: 13, h: 17 };
	const labels = useMemo(
		() =>
			large
				? placeMapLabels([
						...clearings,
						...towers.map((t) => ({
							id: t.id,
							label: t.label,
							center: t.center,
							r: towerIcon.h / 2,
							weight: t.fileCount,
						})),
					])
				: [],
		[clearings, towers, large, towerIcon.h],
	);
	const strays = useMemo(() => roadMonsters(map, defeated), [map, defeated]);
	const px = large ? 2 : 1;
	// A fixed id repeats when the minimap and the open map are both mounted.
	// useId's own punctuation is stripped so the
	// url(#...) reference stays a plain name.
	const pattern = `cabn-meadow-${patternId.replace(/[^\w-]/g, "")}`;
	const font = { fontFamily: "var(--cabn-font-display)" };
	return (
		<svg
			viewBox={`0 0 ${width} ${height}`}
			role="img"
			aria-label={large ? "World layout" : "Minimap layout"}
			shapeRendering="crispEdges"
			style={{ display: "block", width: "100%", background: ink.ground }}
		>
			<defs>
				<pattern
					id={pattern}
					width={8 * px}
					height={8 * px}
					patternUnits="userSpaceOnUse"
				>
					<rect
						width={px}
						height={px}
						x={px}
						y={2 * px}
						fill={ink.groundDots}
					/>
					<rect
						width={px}
						height={px}
						x={5 * px}
						y={6 * px}
						fill={ink.groundDots}
					/>
				</pattern>
			</defs>
			<rect width={width} height={height} fill={`url(#${pattern})`} />
			{map.paths.map((p) => {
				const from = project(p.from);
				const to = project(p.to);
				const key = `${p.from.x}:${p.from.y}:${p.to.x}:${p.to.y}:${p.kind}`;
				return (
					<g key={key}>
						<line
							x1={from.x}
							y1={from.y}
							x2={to.x}
							y2={to.y}
							stroke={ink.roadEdge}
							strokeWidth={large ? 6 : 3}
						/>
						<line
							x1={from.x}
							y1={from.y}
							x2={to.x}
							y2={to.y}
							stroke={p.layer ? layerColor : ink.road}
							strokeWidth={large ? 3 : 1}
							strokeDasharray={p.kind === "import" ? "4 3" : undefined}
						/>
					</g>
				);
			})}
			{clearings.map((c) => {
				const isVisited = c.visited;
				const { x, y } = c.center;
				const walkTo = c.firstPortalId;
				return (
					<g key={c.id}>
						{c.changed.length > 0 && (
							<polygon
								data-testid="map-cluster-changed"
								data-cluster-id={c.id}
								data-portal-ids={JSON.stringify(c.changed)}
								points={pixelDiscPoints(x, y, c.r + 5, px)}
								fill="none"
								stroke="#ffd23f"
								strokeWidth={3}
							/>
						)}
						{/* Mouse-only: a pointer-clickable stand-in for the HTML
						    destination buttons below, which are the real keyboard/AT
						    path — no role or key handler, so it never surfaces as an
						    interactive node inside the svg's role="img" (axe flagged
						    nested-interactive). */}
						{/* biome-ignore lint/a11y/noStaticElementInteractions: mouse-only convenience duplicate; every file is a real, focusable <button> in the fieldset below. */}
						<polygon
							data-testid={large ? "map-cluster" : undefined}
							data-cluster-id={c.id}
							data-cluster-ids={JSON.stringify(c.clusterIds)}
							data-walk-to={walkTo ?? undefined}
							data-portal-count={c.portalCount}
							data-layer={c.layer ? "" : undefined}
							points={pixelDiscPoints(x, y, c.r, px)}
							fill={isVisited ? ink.visited : ink.unvisited}
							stroke={c.layer ? layerColor : ink.edge}
							strokeWidth={c.layer ? 3 : px}
							style={walkTo ? { cursor: "pointer" } : undefined}
							onClick={
								walkTo
									? () => {
											if (store.getState().guideOpen) return;
											store.getState().setMapOpen(false);
											bus.emit("tool:walk-to-portal", { portalId: walkTo });
										}
									: undefined
							}
						>
							<title>
								{c.labels.join(", ")}: {c.portalCount}{" "}
								{c.portalCount === 1 ? "file" : "files"}
								{c.monsters > 0
									? `, ${c.monsters} ${c.monsters === 1 ? "monster" : "monsters"}`
									: ""}
								{isVisited ? " (visited)" : " (unvisited)"}
							</title>
						</polygon>
						{large && c.portalCount > 0 && (
							<text
								x={x}
								y={y + 4}
								textAnchor="middle"
								fontSize={11}
								fill={isVisited ? ink.edge : ink.label}
								style={{ ...font, pointerEvents: "none" }}
							>
								{c.portalCount}
							</text>
						)}
						{c.monsters > 0 && (
							<MonsterPip
								x={x + c.r * 0.75}
								y={y - c.r * 0.75}
								count={c.monsters}
								large={large}
								ink={ink}
							/>
						)}
					</g>
				);
			})}
			{map.landing &&
				(() => {
					const p = project(map.landing);
					const s = large ? 10 : 5;
					return (
						<rect
							data-testid={large ? "map-landing" : undefined}
							x={p.x - s / 2}
							y={p.y - s / 2}
							width={s}
							height={s}
							fill={ink.roadEdge}
							stroke={ink.road}
							strokeWidth={large ? 2 : 1}
						>
							<title>The stairs down</title>
						</rect>
					);
				})()}
			{towers.map((t) => {
				const { x, y } = t.center;
				return (
					<g key={t.id}>
						{t.changed.length > 0 && (
							<polygon
								data-testid="map-tower-changed"
								data-tower-id={t.id}
								data-portal-ids={JSON.stringify(t.changed)}
								points={pixelDiscPoints(x, y, towerIcon.h / 2 + 5, px)}
								fill="none"
								stroke="#ffd23f"
								strokeWidth={3}
							/>
						)}
						{/* Mouse-only, like the clearing discs: the folder list below is the keyboard path. */}
						{/* biome-ignore lint/a11y/noStaticElementInteractions: mouse-only convenience duplicate of the folder list's buttons. */}
						<image
							data-testid={large ? "map-tower" : undefined}
							data-tower-id={t.id}
							data-file-count={t.fileCount}
							href={assetUrl(MAP_TOWER_ICON_PATH)}
							x={x - towerIcon.w / 2}
							y={y - towerIcon.h / 2}
							width={towerIcon.w}
							height={towerIcon.h}
							style={{ imageRendering: "pixelated", cursor: "pointer" }}
							onClick={() => {
								if (store.getState().guideOpen) return;
								store.getState().setMapOpen(false);
								bus.emit("tool:enter-space", { spaceId: t.id });
							}}
						>
							<title>
								{t.label} (tower): {t.fileCount}{" "}
								{t.fileCount === 1 ? "file" : "files"} inside
								{t.monsters > 0
									? `, ${t.monsters} ${t.monsters === 1 ? "monster" : "monsters"}`
									: ""}
							</title>
						</image>
						{large && (
							<g style={{ pointerEvents: "none" }}>
								<rect
									x={x - 10}
									y={y + towerIcon.h / 2 - 2}
									width={20}
									height={12}
									fill={ink.edge}
								/>
								<text
									x={x}
									y={y + towerIcon.h / 2 + 7}
									textAnchor="middle"
									fontSize={9}
									fill={ink.label}
									style={font}
								>
									{t.fileCount > 999 ? "999+" : t.fileCount}
								</text>
							</g>
						)}
						{t.monsters > 0 && (
							<MonsterPip
								x={x + towerIcon.w / 2}
								y={y - towerIcon.h / 2 + 4}
								count={t.monsters}
								large={large}
								ink={ink}
							/>
						)}
					</g>
				);
			})}
			{labels.map((l) => {
				const c =
					clearings.find((k) => k.id === l.id) ??
					towers.find((k) => k.id === l.id);
				return (
					<text
						key={l.id}
						x={l.x}
						y={l.y}
						textAnchor="middle"
						fontSize={11}
						fill={ink.label}
						stroke={ink.edge}
						strokeWidth={3}
						paintOrder="stroke"
						style={{ ...font, pointerEvents: "none" }}
					>
						{c?.label}
					</text>
				);
			})}
			{strays.map((m) => {
				const p = project(m.pos);
				const s = large ? 7 : 3;
				return (
					<rect
						key={m.id}
						data-testid={large ? "map-monster" : undefined}
						x={p.x - s / 2}
						y={p.y - s / 2}
						width={s}
						height={s}
						fill={ink.monster}
						stroke={ink.edge}
						strokeWidth={large ? 1 : 0}
					>
						<title>{m.label}</title>
					</rect>
				);
			})}
			{rift &&
				(() => {
					const r = project(rift);
					const size = large ? 8 : 4;
					return (
						<polygon
							data-testid={large ? "map-rift" : undefined}
							points={`${r.x},${r.y - size} ${r.x + size},${r.y} ${r.x},${r.y + size} ${r.x - size},${r.y}`}
							fill="#8a6fd6"
							stroke="#f1ecff"
							strokeWidth={1}
						>
							<title>The rift of branches</title>
						</polygon>
					);
				})()}
			<PlayerMarker store={store} project={project} large={large} />
		</svg>
	);
}

/**
 * The red monster marker with its count inside (2026-12-22 owner ruling,
 * replacing the bare pip): a pixel disc sized to the digits, so "12" fits as
 * well as "3"; over 99 reads "99+". The minimap keeps the bare pip: at its
 * scale a number is unreadable and the disc outgrew the clearing it marks.
 */
function MonsterPip({
	x,
	y,
	count,
	large,
	ink,
}: {
	x: number;
	y: number;
	count: number;
	large: boolean;
	ink: typeof MEADOW_INK;
}): React.ReactElement {
	if (!large)
		return (
			<rect
				x={x}
				y={y - 2}
				width={3}
				height={3}
				fill={ink.monster}
				style={{ pointerEvents: "none" }}
			/>
		);
	const text = count > 99 ? "99+" : String(count);
	const r = 4 + 2.5 * text.length;
	return (
		<g
			data-testid="map-monster"
			data-monsters={count}
			style={{ pointerEvents: "none" }}
		>
			<polygon
				points={pixelDiscPoints(x, y, r, 2)}
				fill={ink.monster}
				stroke={ink.edge}
				strokeWidth={1}
			/>
			<text
				x={x}
				y={y + 3}
				textAnchor="middle"
				fontSize={9}
				fill={ink.label}
				style={{ fontFamily: "var(--cabn-font-display)" }}
			>
				{text}
			</text>
		</g>
	);
}

/** The only part of the map that follows the player; split out so a move re-renders one marker rather than every road and clearing. */
function PlayerMarker({
	store,
	project,
	large,
}: {
	store: StoreApi<CabnStore>;
	project: ReturnType<typeof mapProjection>;
	large: boolean;
}): React.ReactElement {
	const pos = project(useCabnStore(store, (s) => s.playerPos));
	return (
		<circle
			data-testid={large ? "map-player" : "minimap-player"}
			cx={pos.x}
			cy={pos.y}
			r={large ? 6 : 4}
			fill="#ffd86b"
			stroke="#372811"
			strokeWidth={2}
		>
			<title>You are here</title>
		</circle>
	);
}
