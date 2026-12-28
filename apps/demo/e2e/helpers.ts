import type { Page } from "@playwright/test";
import { expect } from "./cspGuard";

export { scaled, TIME_SCALE } from "./timeScale";

import { scaled } from "./timeScale";

/** Below this, walkToward never hands over to click-walking (see its comment). */
const CLICK_HANDOVER_MIN_PX = 120;

/** Per-burst overhead beyond the requested hold that marks input as too laggy for key-bursts. */
const HIGH_LATENCY_MS = 400;

/**
 * Budget for a world to go active after Enter. The fetches finish in ~10ms;
 * the wait is WorldScene's synchronous ground-field bake, which on CI's
 * software-GL runner took >25s on a slow day (the 2026-11-17 smoke failures:
 * loading card up, store still null at 20s), so 10s * scale was too tight.
 */
export const WORLD_LOAD_TIMEOUT_MS = scaled(45_000);

export interface CabnStoreSnapshot {
	mode: string;
	activeWorldBase: string | null;
	playerPos: { x: number; y: number };
	monsters: { species: string }[];
	loading?: { active: boolean; visible: boolean; error: unknown };
	focusedPortalPreview?: { portalId: string } | null;
	petChatOpen?: boolean;
	openSignPath?: string | null;
	signDraft?: unknown;
}

// window.__cabnStore only exists when the page is loaded with ?e2e=1 — see
// apps/demo/src/App.tsx's exposeTestHookIfRequested.
export function getStoreState(
	page: Page,
): Promise<CabnStoreSnapshot | undefined> {
	return page.evaluate(() => {
		const store = (
			window as unknown as {
				__cabnStore?: { getState(): CabnStoreSnapshot };
			}
		).__cabnStore;
		return store?.getState();
	});
}

/**
 * Resolves once the scene-load card has gone, i.e. past WorldScene's entry
 * bake. activeWorldBase is set when the scene is created, but since #30 the
 * bake runs on after that behind an opaque ground-coloured curtain with the
 * player frozen (update() returns early), which takes seconds on software GL.
 * Anything that walks, or samples pixels, straight after "the world is
 * active" would be fighting the curtain. Best-effort: a card that never
 * clears (a load error) just ends the wait, so the caller's own assertion
 * reports the real failure.
 */
export async function waitForLoadIdle(
	page: Page,
	maxMs = WORLD_LOAD_TIMEOUT_MS,
): Promise<void> {
	const deadline = Date.now() + maxMs;
	while (Date.now() < deadline) {
		const loading = (await getStoreState(page))?.loading;
		if (!loading?.active) return;
		await page.waitForTimeout(250);
	}
}

export async function holdKeys(
	page: Page,
	keys: string[],
	ms: number,
): Promise<void> {
	for (const k of keys) await page.keyboard.down(k);
	await page.waitForTimeout(ms);
	for (const k of keys) await page.keyboard.up(k);
}

export function holdKey(page: Page, key: string, ms = 150): Promise<void> {
	return holdKeys(page, [key], ms);
}

const TAP_KEY_CODES: Record<string, number> = {
	Enter: 13,
	Escape: 27,
	" ": 32,
};

/**
 * Down and up in one task, not page.keyboard.press: both land in one pass of
 * Phaser's key queue, the quick tap a slow frame makes of a real press, which
 * Keyboard.JustDown reads as no press at all. Phaser keys on keyCode, which
 * KeyboardEventInit can't set. `key` is Enter, Escape, " ", or one letter or
 * digit.
 */
export function tapInOnePass(page: Page, key: string): Promise<void> {
	const keyCode = TAP_KEY_CODES[key] ?? key.toUpperCase().charCodeAt(0);
	return page.evaluate(
		([k, code]) => {
			for (const type of ["keydown", "keyup"]) {
				const e = new KeyboardEvent(type, { key: k as string, bubbles: true });
				Object.defineProperty(e, "keyCode", { value: code });
				window.dispatchEvent(e);
			}
		},
		[key, keyCode] as const,
	);
}

/** Stops a walk early, checked before every step. */
type WalkUntil = () => Promise<boolean>;

/**
 * Steers toward `target` in short key-bursts, re-reading position after each
 * and re-choosing which arrow keys to press. Movement speed is constant (see
 * playerController.ts — no deceleration), so one fixed diagonal held for the
 * whole walk overshoots the axis that arrives first. Keys are released after
 * every burst: holding them across polls lets a frame-starved runner carry
 * the player past the target (or lose the held state when an embed or modal
 * takes focus) and the walk never converges.
 */
export async function walkToward(
	page: Page,
	target: { x: number; y: number },
	withinPx: number,
	options: { maxMs?: number; burstMs?: number; until?: WalkUntil } = {},
): Promise<void> {
	const maxMs = scaled(options.maxMs ?? 60_000);
	const maxBurstMs = options.burstMs ?? 100;
	let burstMs = maxBurstMs;
	let lastDist = Number.POSITIVE_INFINITY;
	let laggyBursts = 0;
	let overshoots = 0;
	await waitForLoadIdle(page);
	const deadline = Date.now() + maxMs;

	while (Date.now() < deadline) {
		if (await options.until?.()) return;
		const now = await getStoreState(page);
		const pos = now?.playerPos;
		if (!pos) break;
		// A reader or chat an earlier click opened holds the player still.
		if (now && holdsPlayer(now)) await closeHoldingPanels(page, now);
		const dx = target.x - pos.x;
		const dy = target.y - pos.y;
		const dist = Math.hypot(dx, dy);
		if (dist <= withinPx) return;
		// A burst that moves the player further than the tolerance window can
		// leap over it forever on a frame-starved runner: shrink on overshoot,
		// grow again when a burst moved nothing (shorter than one frame).
		if (dist > lastDist + 0.5) {
			burstMs = Math.max(30, burstMs / 2);
			overshoots++;
		} else if (Math.abs(dist - lastDist) <= 0.5)
			burstMs = Math.min(maxBurstMs * 2, burstMs * 2);
		lastDist = dist;
		// Overshot three times on a short walk: the window is narrower than one
		// frame's step, which no key hold can fix.
		if (overshoots >= 3 && dist <= CLICK_HANDOVER_MIN_PX) return;

		const keys: string[] = [];
		if (Math.abs(dx) > 4) keys.push(dx > 0 ? "ArrowRight" : "ArrowLeft");
		if (Math.abs(dy) > 4) keys.push(dy > 0 ? "ArrowDown" : "ArrowUp");
		const burstStart = Date.now();
		await holdKeys(page, keys, burstMs);
		// Every CDP call costs ~0.5s on the GPU-less CI runner, so a "100ms"
		// burst holds the key ~1.6s and no burst length can stop short of the
		// target. Shrinking the hold can't help; hand over to the game's own
		// click-walker, which stops on arrival. Gated on laggy bursts AND repeated
		// overshoot: a slow burst alone also happens on a healthy machine in a
		// heavy world, where the keyboard walk still converges (git.spec rift).
		laggyBursts =
			Date.now() - burstStart - burstMs > HIGH_LATENCY_MS ? laggyBursts + 1 : 0;
		if (laggyBursts >= 2 && overshoots >= 2) {
			// A short nudge can't converge on a slow runner at all: one frame of
			// held key already moves the player past a tight window. Clicking
			// instead is worse there, because a click this close to the player
			// lands on whatever stands beside them (the pet, the guide, an arch)
			// and interacts with it instead of walking. Near enough is enough.
			if (dist <= CLICK_HANDOVER_MIN_PX) return;
			return clickWalkToward(page, target, withinPx, {
				maxMs: options.maxMs ?? 60_000,
				...(options.until ? { until: options.until } : {}),
			});
		}
	}

	throw new Error(
		`walkToward: did not reach (${target.x}, ${target.y}) within ${maxMs}ms`,
	);
}

/** Loads the shelf and walks into the sample-project cabin; resolves once its world is active. */
export async function enterSampleWorld(
	page: Page,
	options: {
		settleMs?: number;
		/** Pass null to keep a viewport the spec already set. */
		viewport?: { width: number; height: number } | null;
		/** Extra query string for the demo page, e.g. "history=0". */
		query?: string;
	} = {},
): Promise<void> {
	const settleMs = options.settleMs ?? 1500;
	const viewport =
		options.viewport === undefined
			? { width: 1280, height: 800 }
			: options.viewport;
	if (viewport) await page.setViewportSize(viewport);
	await page.goto(options.query ? `/?e2e=1&${options.query}` : "/?e2e=1");
	await expect(page.locator("canvas").first()).toBeVisible();
	await page.waitForTimeout(1500);
	await enterSampleCabin(page);
	await page.waitForTimeout(settleMs);
}

/** The sample-project cabin on the shelf, and ShelfScene's CABIN_ENTER_RADIUS (70) less a margin. */
export const SAMPLE_CABIN = { x: 0, y: -480 };
const CABIN_ENTER_WITHIN_PX = 50;

/**
 * From the shelf, into the sample-project cabin: stands still within Enter's
 * reach, presses Enter and waits out the world load. For specs that do their
 * own goto (routes, a check on the shelf first); the rest use enterSampleWorld.
 */
export function enterSampleCabin(page: Page): Promise<void> {
	return enterCabin(page, SAMPLE_CABIN, { base: "/worlds/sample/" });
}

/**
 * enterSampleCabin for any cabin on the shelf. `base` is the world base the
 * cabin should load (a wrong cabin then fails here, naming both);
 * `awaitWorld: false` returns once the entry has started, for specs that
 * watch the load itself.
 */
export async function enterCabin(
	page: Page,
	cabin: { x: number; y: number },
	options: { awaitWorld?: boolean; base?: string } = {},
): Promise<void> {
	// On a laggy runner walkToward hands over to click-walking, and its click
	// toward the cabin lands on the cabin, whose arrival goes in by itself.
	// Walking on after that would steer the world's player to the shelf's
	// coordinates, so the walk stops the moment the entry starts.
	// A load that already failed counts too: on a slow runner the click-walk's
	// own entry can 404 before this reads the store, and the Enter pressed
	// below would then land on the error panel's focused "Back to shelf".
	const entering = async () => {
		const s = await getStoreState(page);
		return (
			s?.activeWorldBase != null ||
			s?.loading?.active === true ||
			s?.loading?.error != null
		);
	};
	// The shelf's own load holds the loading flag too; past it, the flag means
	// the entry.
	await waitForLoadIdle(page);
	await standWithin(page, cabin, CABIN_ENTER_WITHIN_PX, {
		until: entering,
	});
	if (!(await entering())) await holdKeys(page, ["Enter"], 150);
	if (options.awaitWorld === false) return;
	const loaded = expect.poll(
		async () => (await getStoreState(page))?.activeWorldBase ?? null,
		{
			message: `entering the cabin at (${cabin.x}, ${cabin.y})`,
			timeout: WORLD_LOAD_TIMEOUT_MS,
		},
	);
	if (options.base) await loaded.toBe(options.base);
	else await loaded.not.toBeNull();
	await waitForLoadIdle(page);
}

/**
 * Brings the player to rest within `radiusPx` of `target`, for a key that acts
 * on where the player stands (Enter at a door, Esc at a landing). walkToward
 * alone doesn't promise that: on a slow runner it hands back "near enough"
 * (up to CLICK_HANDOVER_MIN_PX away) after repeated overshoot, and a
 * click-walk or summoned walk still under way keeps carrying the player off
 * after it returns. So: wait for the player to stop, check, and walk again
 * with shorter bursts until they stop inside the radius.
 */
export async function standWithin(
	page: Page,
	target: { x: number; y: number },
	radiusPx: number,
	options: { maxMs?: number; until?: WalkUntil } = {},
): Promise<{ x: number; y: number } | undefined> {
	const deadline = Date.now() + scaled(options.maxMs ?? 90_000);
	let burstMs = 100;
	let attempts = 0;
	let pos: { x: number; y: number } | undefined;
	const until = options.until ? { until: options.until } : {};
	while (Date.now() < deadline) {
		if (await options.until?.()) return pos;
		await waitUntilStill(page);
		pos = (await getStoreState(page))?.playerPos;
		if (pos && Math.hypot(target.x - pos.x, target.y - pos.y) <= radiusPx)
			return pos;
		// Under heavy load one key burst carries the player ~80px whatever its
		// length (the hold lasts as long as the CDP round trip), so a window
		// narrower than that never converges by keys; seen oscillating for the
		// whole budget 60px from a cabin. From the third try, click the spot
		// instead: the click-walker stops on arrival. A target that is itself
		// clickable needs `until`, as for the keyboard walk's handover.
		if (++attempts >= 3)
			await clickWalkToward(page, target, radiusPx / 2, until);
		else await walkToward(page, target, radiusPx / 2, { burstMs, ...until });
		burstMs = Math.max(30, burstMs / 2);
	}
	throw new Error(
		`standWithin: never came to rest within ${radiusPx}px of (${target.x}, ${target.y}); last ${JSON.stringify(pos)}`,
	);
}

/**
 * Walks by clicking the ground toward `target` in canvas-sized hops, waiting
 * for the player to stop between clicks. Unlike walkToward this lets the
 * game's own click-walker steer and stop on arrival (it never overshoots), so
 * it still works when software GL renders ~5fps and a held key keeps carrying
 * the player past the target for several polls before the test can react.
 * Clicks are placed from the player's on-screen position (playerOnScreen).
 */
export async function clickWalkToward(
	page: Page,
	target: { x: number; y: number },
	withinPx: number,
	options: { maxMs?: number; until?: WalkUntil } = {},
): Promise<void> {
	const maxMs = scaled(options.maxMs ?? 60_000);
	await waitForLoadIdle(page);
	const deadline = Date.now() + maxMs;
	const canvas = page.locator("canvas").first();
	const box = await canvas.boundingBox();
	if (!box) throw new Error("canvas has no bounding box");
	const reach = Math.min(box.width, box.height) / 2 - 80;
	const startMode = (await getStoreState(page))?.mode;

	let last: { x: number; y: number } | undefined;
	let detour = false;
	while (Date.now() < deadline) {
		if (await options.until?.()) return;
		const pre = await getStoreState(page);
		const pos = pre?.playerPos;
		if (!pos) break;
		const dx = target.x - pos.x;
		const dy = target.y - pos.y;
		// A click can land on something beside the player instead of the
		// ground: the pet trailing them (its chat opens), a signpost (its
		// reader opens; the scene then ignores clicks) or an arch (its file
		// opens), and each holds the player for the rest of the budget. Seen
		// nightly in art-polish, pets and monsters. Back out, and aim the next
		// click off the line. Not a key step: on the runner one burst carried
		// the player ~170px, and the click back hit the pet again (run
		// 52398950262).
		if (pre && (holdsPlayer(pre) || pre.mode !== startMode)) {
			await closeHoldingPanels(page, pre);
			if (pre.mode !== startMode) {
				await holdKey(page, "Escape");
				await expect
					.poll(async () => (await getStoreState(page))?.mode, {
						timeout: scaled(15_000),
					})
					.toBe(startMode);
			}
			detour = true;
			last = undefined;
			continue;
		}
		const dist = Math.hypot(dx, dy);
		if (dist <= withinPx) return;
		const moving =
			last !== undefined && Math.hypot(pos.x - last.x, pos.y - last.y) > 1;
		last = pos;
		if (moving) {
			await page.waitForTimeout(500);
			continue;
		}
		// The player is not always at the canvas centre: the camera stops at
		// the scene's edge, and a spec may have parked it (world-bounds).
		const at = (await playerOnScreen(page, box)) ?? {
			x: box.x + box.width / 2,
			y: box.y + box.height / 2,
			scale: 1,
		};
		const hop = dist * at.scale > reach ? reach / (dist * at.scale) : 1;
		// A detour clicks 60° off the line, at least 80px out, clear of
		// whatever stood on it; the next click heads for the target again.
		const turn = detour ? Math.PI / 3 : 0;
		const out = detour ? Math.max(1, 80 / Math.max(dist, 1)) : 1;
		detour = false;
		const rx = (dx * Math.cos(turn) - dy * Math.sin(turn)) * out;
		const ry = (dx * Math.sin(turn) + dy * Math.cos(turn)) * out;
		const ox = rx * hop * at.scale;
		const oy = ry * hop * at.scale;
		// Shortened along the same line, not clamped per axis (which would bend
		// the walk), to stay CLICK_EDGE_PX inside the canvas, clear of the HUD
		// overlays along its edges.
		const t = Math.min(
			1,
			fitAlong(
				at.x,
				ox,
				box.x + CLICK_EDGE_PX,
				box.x + box.width - CLICK_EDGE_PX,
			),
			fitAlong(
				at.y,
				oy,
				box.y + CLICK_EDGE_PX,
				box.y + box.height - CLICK_EDGE_PX,
			),
		);
		// With the player inside that margin (the camera held at the scene's
		// edge) no point on the line qualifies: click the nearest point that
		// does, which still leads away from the edge.
		const inset = (v: number, lo: number, size: number) =>
			Math.min(lo + size - CLICK_EDGE_PX, Math.max(lo + CLICK_EDGE_PX, v));
		await page.mouse.click(
			t > 0 ? at.x + ox * t : inset(at.x + ox, box.x, box.width),
			t > 0 ? at.y + oy * t : inset(at.y + oy, box.y, box.height),
		);
		await page.waitForTimeout(500);
	}
	throw new Error(
		`clickWalkToward: did not reach (${target.x}, ${target.y}) within ${maxMs}ms`,
	);
}

/** Clicks keep this far from the canvas edges, where the HUD overlays sit. */
const CLICK_EDGE_PX = 80;

/** The largest t in [0, 1] keeping `from + t * offset` within [lo, hi]; 0 when `from` is already outside. */
function fitAlong(
	from: number,
	offset: number,
	lo: number,
	hi: number,
): number {
	if (from < lo || from > hi) return 0;
	if (offset > 0) return Math.min(1, (hi - from) / offset);
	if (offset < 0) return Math.min(1, (lo - from) / offset);
	return 1;
}

/** The player's position in page pixels, read off the active scene's camera; undefined when no scene is up. */
async function playerOnScreen(
	page: Page,
	box: { x: number; y: number; width: number; height: number },
): Promise<{ x: number; y: number; scale: number } | undefined> {
	const view = await page.evaluate(() => {
		type View = { x: number; y: number; width: number; height: number };
		const game = (
			window as unknown as {
				__cabnGame?: {
					scene: {
						getScenes(active: boolean): {
							sys: { settings: { key: string } };
							cameras: { main: { worldView: View } };
						}[];
					};
				};
			}
		).__cabnGame;
		const scene = game?.scene
			.getScenes(true)
			.find((s) => ["world", "shelf"].includes(s.sys.settings.key));
		if (!scene) return undefined;
		const { x, y, width, height } = scene.cameras.main.worldView;
		return { x, y, width, height };
	});
	const pos = (await getStoreState(page))?.playerPos;
	if (!view || !pos || view.width <= 0) return undefined;
	const scale = box.width / view.width;
	return {
		x: box.x + (pos.x - view.x) * scale,
		y: box.y + (pos.y - view.y) * scale,
		scale,
	};
}

/** Resolves once the player's position is unchanged across `settleMs`; a fixed sleep can't know how far a slow runner got. */
export async function waitUntilStill(
	page: Page,
	options: { settleMs?: number; maxMs?: number } = {},
): Promise<void> {
	const settleMs = options.settleMs ?? 600;
	const deadline = Date.now() + scaled(options.maxMs ?? 30_000);
	let last = (await getStoreState(page))?.playerPos;
	while (Date.now() < deadline) {
		await page.waitForTimeout(settleMs);
		const pos = (await getStoreState(page))?.playerPos;
		if (last && pos && pos.x === last.x && pos.y === last.y) return;
		last = pos;
	}
	throw new Error("waitUntilStill: player kept moving");
}

/**
 * Waits for the summoned walk to bring `portalId` into focus. A fixed budget
 * can't tell a slow walk from a dead one: the walk covers up to ~2000px at
 * 320px/s of game time, which is ~6s at 60fps but 16s+ at the 3-6fps a
 * software-GL or CPU-contended runner renders, so 20s flaked. The walker
 * steers in a straight line and gives up when a collider stops it (an arch
 * or an orbiting monster beside the route; seen ~1 run in 3 at 120px out), so
 * when the player has stopped moving without focus the walk is summoned
 * again from where they stand, as a player would. On the nightly runner the
 * walk also stops with nothing in the way, every ~85px (run 52391123723:
 * four summons, 85px each, 60s apart, toward config/settings.json; probably
 * the walker's progress watchdog reading one long frame as "stuck"), so a
 * stall is 4s (scaled), not 20s, and the restarts are bounded only by the
 * overall budget.
 */
async function waitForFocus(
	page: Page,
	portalId: string,
	readFocused: () => Promise<string | null | undefined>,
): Promise<void> {
	const STALL_MS = scaled(4_000);
	const deadline = Date.now() + scaled(120_000);
	let restarts = 0;
	let last = (await getStoreState(page))?.playerPos;
	let lastMoved = Date.now();
	while (Date.now() < deadline) {
		if ((await readFocused()) === portalId) return;
		const pos = (await getStoreState(page))?.playerPos;
		if (pos && last && Math.hypot(pos.x - last.x, pos.y - last.y) > 1) {
			lastMoved = Date.now();
		} else if (Date.now() - lastMoved > STALL_MS) {
			if (restarts++ >= 30) break;
			await summonWalk(page, portalId);
			lastMoved = Date.now();
		}
		last = pos;
		await page.waitForTimeout(250);
	}
	const at = await getStoreState(page);
	expect(
		await readFocused(),
		`walk-to-portal never focused ${portalId}; mode ${at?.mode}, player ${JSON.stringify(at?.playerPos)}`,
	).toBe(portalId);
}

function summonWalk(page: Page, portalId: string): Promise<void> {
	return page.evaluate((id) => {
		(
			window as unknown as { __cabnBus: { emit(e: string, p: unknown): void } }
		).__cabnBus.emit("tool:walk-to-portal", { portalId: id });
	}, portalId);
}

/**
 * Summons the in-game walk-to-portal tool and resolves with the player's
 * position once it has actually stopped at the arch. `readFocused` supplies
 * the portal id from each spec's own state snapshot (the field name differs
 * per spec); the 20s wait covers the summoned walk, which is frame-bound.
 */
export async function walkToPortal(
	page: Page,
	portalId: string,
	readFocused: () => Promise<string | null | undefined>,
): Promise<{ x: number; y: number }> {
	await summonWalk(page, portalId);
	await waitForFocus(page, portalId, readFocused);
	await waitUntilStill(page);
	return (await getStoreState(page))?.playerPos ?? { x: 0, y: 0 };
}

/**
 * walkToPortal to `portalId`, then Enter until its file view is up. One
 * Enter can go unanswered on a slow runner (the summoned walk's last frames
 * still under way, or the view's lazy chunk loading), so it is pressed again
 * after a while; a second Enter while the file is already opening is ignored
 * once the mode has changed, and the loop stops there.
 */
export async function openPortalFile(
	page: Page,
	portalId: string,
	readFocused: () => Promise<string | null | undefined> = async () =>
		(await getStoreState(page))?.focusedPortalPreview?.portalId,
): Promise<void> {
	await walkToPortal(page, portalId, readFocused);
	await approachPortal(page, portalId);
	await page.waitForTimeout(900);
	const deadline = Date.now() + scaled(30_000);
	while (Date.now() < deadline) {
		// approachPortal's click-walk can enter the arch itself, and an entry
		// can still be loading; an Enter after either types a newline into
		// the file (run 52398950262).
		const now = await getStoreState(page);
		if (now?.mode === "file") return;
		if (now?.loading?.active) {
			await page.waitForTimeout(250);
			continue;
		}
		await holdKey(page, "Enter");
		const opened = Date.now() + scaled(5_000);
		while (Date.now() < opened) {
			if ((await getStoreState(page))?.mode === "file") return;
			await page.waitForTimeout(250);
		}
	}
	expect(
		(await getStoreState(page))?.mode,
		`Enter at ${portalId} never opened its file`,
	).toBe("file");
}

/** A panel WorldScene holds the player still under, ignoring clicks: the pet's chat, a sign's reader or the owner's sign editor. */
function holdsPlayer(s: CabnStoreSnapshot): boolean {
	return !!s.petChatOpen || s.openSignPath != null || s.signDraft != null;
}

function closeHoldingPanels(page: Page, s: CabnStoreSnapshot): Promise<void> {
	return page.evaluate(
		({ chat, sign, draft }) => {
			const st = (
				window as unknown as {
					__cabnStore: {
						getState(): {
							setPetChatOpen(open: boolean): void;
							setOpenSign(path: string | null): void;
							setSignDraft(draft: null): void;
						};
					};
				}
			).__cabnStore.getState();
			if (chat) st.setPetChatOpen(false);
			if (sign) st.setOpenSign(null);
			if (draft) st.setSignDraft(null);
		},
		{
			chat: !!s.petChatOpen,
			sign: s.openSignPath != null,
			draft: s.signDraft != null,
		},
	);
}

/** WorldScene's PORTAL_ENTER_RADIUS (70) less a margin. */
const PORTAL_ENTER_WITHIN_PX = 60;

/**
 * Focus (100px) reaches further than Enter (70px), and on the nightly runner
 * the summoned walk sometimes gives up in between (run 52391123723: stopped
 * 86px from lib/utils.py, focused, and Enter did nothing). From there, walk
 * on to the arch; a click-walk that enters it on the way counts.
 */
export async function approachPortal(
	page: Page,
	portalId: string,
): Promise<void> {
	const arch = await page.evaluate((id) => {
		const game = (
			window as unknown as {
				__cabnGame?: {
					scene: {
						getScene(key: string): {
							portalWorldPos?: Map<string, { x: number; y: number }>;
						} | null;
					};
				};
			}
		).__cabnGame;
		return game?.scene.getScene("world")?.portalWorldPos?.get(id) ?? null;
	}, portalId);
	const pos = (await getStoreState(page))?.playerPos;
	if (!arch || !pos) return;
	if (Math.hypot(arch.x - pos.x, arch.y - pos.y) <= PORTAL_ENTER_WITHIN_PX)
		return;
	await standWithin(page, arch, PORTAL_ENTER_WITHIN_PX - 20, {
		until: async () => (await getStoreState(page))?.mode !== "world",
	});
}
