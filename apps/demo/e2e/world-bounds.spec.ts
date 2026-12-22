import type { Page } from "@playwright/test";
import { PNG } from "pngjs";
import { expect, test } from "./cspGuard";
import { enterSampleCabin, scaled, WORLD_LOAD_TIMEOUT_MS } from "./helpers";

// Regression coverage for the M10 perf fix that shrank the ground-field
// bake area from a flat viewport-based margin to exactly half the viewport
// (render/worldBounds.ts) — the invariant it must never break is the one
// WorldScene.ts's own computeWorldBounds doc calls out: the camera must
// never be able to scroll to a position that shows unbaked ground. Phaser
// never lets the camera's view rectangle scroll outside `camera.setBounds()`,
// so the four corners of that rectangle (read back live via
// `camera.getBounds()`, not recomputed independently) are the worst case —
// if any one of them shows the raw scene background colour instead of baked
// grass, some reachable camera position has a void in it.

// game.ts's Phaser.Game `backgroundColor` — the one colour that can only
// ever mean "nothing was drawn here", never a real ground/decal pixel.
const BACKGROUND_RGB = { r: 0x1f, g: 0x2a, b: 0x17 };
const VOID_COLOR_DISTANCE = 30;

function colorDistance(r: number, g: number, b: number): number {
	return Math.hypot(
		r - BACKGROUND_RGB.r,
		g - BACKGROUND_RGB.g,
		b - BACKGROUND_RGB.b,
	);
}

type Corner = "topLeft" | "topRight" | "bottomLeft" | "bottomRight";

/** Reads the scene's *actual* runtime camera bounds (not a value recomputed independently by the test) and turns each of its four corners into the camera scroll position that puts that corner at the matching screen corner. */
async function cornerScrollPositions(
	page: Page,
	sceneKey: string,
): Promise<Record<Corner, { x: number; y: number }>> {
	return page.evaluate((key) => {
		const game = (
			window as unknown as {
				__cabnGame: {
					scale: { width: number; height: number };
					scene: {
						getScene(k: string): {
							cameras: {
								main: {
									stopFollow(): void;
									getBounds(): {
										x: number;
										y: number;
										width: number;
										height: number;
									};
								};
							};
						};
					};
				};
			}
		).__cabnGame;
		const scene = game.scene.getScene(key);
		const cam = scene.cameras.main;
		cam.stopFollow();
		const b = cam.getBounds();
		const vw = game.scale.width;
		const vh = game.scale.height;
		return {
			topLeft: { x: b.x, y: b.y },
			topRight: { x: b.x + b.width - vw, y: b.y },
			bottomLeft: { x: b.x, y: b.y + b.height - vh },
			bottomRight: { x: b.x + b.width - vw, y: b.y + b.height - vh },
		};
	}, sceneKey);
}

async function scrollCameraTo(
	page: Page,
	sceneKey: string,
	pos: { x: number; y: number },
): Promise<void> {
	await page.evaluate(
		({ key, pos }) => {
			const game = (
				window as unknown as {
					__cabnGame: {
						scene: {
							getScene(k: string): {
								cameras: { main: { setScroll(x: number, y: number): void } };
							};
						};
					};
				}
			).__cabnGame;
			game.scene.getScene(key).cameras.main.setScroll(pos.x, pos.y);
		},
		{ key: sceneKey, pos },
	);
	// Camera scroll takes effect on the next render pass, not synchronously.
	await page.waitForTimeout(100);
}

/** True if a `size`x`size` block inset from the given screen corner is entirely (within VOID_COLOR_DISTANCE) the raw background colour — one stray light/decal pixel shouldn't hide a real void, so every sampled pixel must match, not just one. */
function cornerIsVoid(png: PNG, corner: Corner, size = 10, inset = 4): boolean {
	const xs =
		corner === "topLeft" || corner === "bottomLeft"
			? range(inset, inset + size)
			: range(png.width - inset - size, png.width - inset);
	const ys =
		corner === "topLeft" || corner === "topRight"
			? range(inset, inset + size)
			: range(png.height - inset - size, png.height - inset);
	for (const y of ys) {
		for (const x of xs) {
			const idx = (png.width * y + x) * 4;
			const r = png.data[idx] ?? 0;
			const g = png.data[idx + 1] ?? 0;
			const b = png.data[idx + 2] ?? 0;
			if (colorDistance(r, g, b) > VOID_COLOR_DISTANCE) return false;
		}
	}
	return true;
}

function range(start: number, end: number): number[] {
	return Array.from({ length: Math.max(0, end - start) }, (_, i) => start + i);
}

async function assertNoVoidAtAnyCorner(
	page: Page,
	sceneKey: string,
): Promise<void> {
	const corners = await cornerScrollPositions(page, sceneKey);
	for (const [name, pos] of Object.entries(corners) as [
		Corner,
		{ x: number; y: number },
	][]) {
		await scrollCameraTo(page, sceneKey, pos);
		const screenshot = await page.locator("canvas").first().screenshot();
		const png = PNG.sync.read(screenshot);
		expect(
			cornerIsVoid(png, name),
			`${sceneKey} scene: ${name} corner (scroll ${pos.x},${pos.y}) shows unbaked void`,
		).toBe(false);
	}
}

async function setDay(page: Page): Promise<void> {
	await page.getByRole("button", { name: "Day" }).click();
	await page.waitForTimeout(500);
}

async function runCheckAtViewport(
	page: Page,
	viewport: { width: number; height: number },
): Promise<void> {
	await page.setViewportSize(viewport);
	await page.goto("/?e2e=1");
	await page.locator("canvas").first().waitFor({ state: "visible" });
	await page.waitForTimeout(1500);
	await setDay(page);

	await assertNoVoidAtAnyCorner(page, "shelf");
	// The corner sweep stopped the follow and left the camera at the bottom
	// right: at 1920x1200 that puts the sample cabin off the canvas, and the
	// walk there (its click-walk fallback especially) needs to see it.
	await page.evaluate(() => {
		const game = (
			window as unknown as {
				__cabnGame: {
					scene: {
						getScene(k: string): {
							player: { body: unknown };
							cameras: {
								main: {
									startFollow(
										target: unknown,
										roundPixels: boolean,
										lerpX: number,
										lerpY: number,
									): void;
								};
							};
						};
					};
				};
			}
		).__cabnGame;
		const shelf = game.scene.getScene("shelf");
		shelf.cameras.main.startFollow(shelf.player.body, true, 0.1, 0.1);
	});

	// Past the entry curtain too: it is the raw background colour
	// (WorldScene's ENTRY_CURTAIN), exactly what the void check looks for.
	await enterSampleCabin(page);
	await page.waitForTimeout(500);
	await setDay(page);

	await assertNoVoidAtAnyCorner(page, "world");
}

test("no unbaked void at any reachable camera corner — 1280x720", async ({
	page,
}) => {
	test.setTimeout(scaled(120_000) + 2 * WORLD_LOAD_TIMEOUT_MS);
	await runCheckAtViewport(page, { width: 1280, height: 720 });
});

test("no unbaked void at any reachable camera corner — 1920x1200", async ({
	page,
}) => {
	test.setTimeout(scaled(120_000) + 2 * WORLD_LOAD_TIMEOUT_MS);
	await runCheckAtViewport(page, { width: 1920, height: 1200 });
});
