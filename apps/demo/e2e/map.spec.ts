import type { Page } from "@playwright/test";
import type { CabnStore } from "../../../packages/engine/src/bridge/store.js";
import { expect, test } from "./cspGuard";
import {
	enterSampleCabin,
	enterSampleWorld,
	holdKey,
	scaled,
	standWithin,
} from "./helpers";

async function state(page: Page) {
	return page.evaluate(() => {
		const s = (
			window as unknown as { __cabnStore: { getState(): CabnStore } }
		).__cabnStore.getState();
		return {
			pos: s.playerPos,
			map: s.worldMap,
			open: s.mapOpen,
			mode: s.mode,
			base: s.activeWorldBase,
			search: s.searchOpen,
			visited: s.visitedClusterIds,
		};
	});
}

test("map: movement, modal keys, typing, destinations and shelf lifecycle", async ({
	page,
}, testInfo) => {
	test.setTimeout(scaled(180_000));
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto("/?e2e=1");
	await expect(page.locator("canvas")).toBeVisible();
	await page.waitForTimeout(1500);
	await expect(page.getByTestId("world-minimap")).toHaveCount(0);
	await enterSampleCabin(page);
	await expect(page.getByTestId("world-minimap")).toBeVisible();
	await page.waitForTimeout(1200);
	const spawn = (await state(page)).pos;
	const marker = page.getByTestId("minimap-player");
	const oldX = await marker.getAttribute("cx");
	await holdKey(page, "ArrowRight", 300);
	expect(await marker.getAttribute("cx")).not.toBe(oldX);
	await page.keyboard.press("m");
	await expect(page.getByRole("dialog", { name: "World map" })).toBeVisible();
	await page.screenshot({ path: testInfo.outputPath("map-overview.png") });
	// Each monster marker carries its count as the number inside it.
	for (const pip of await page.getByTestId("map-monster").all()) {
		const count = await pip.getAttribute("data-monsters");
		if (count !== null)
			await expect(pip.locator("text")).toHaveText(
				Number(count) > 99 ? "99+" : count,
			);
	}
	const before = (await state(page)).pos;
	await holdKey(page, "ArrowRight", 300);
	expect((await state(page)).pos).toEqual(before);
	await page.keyboard.press("f");
	expect((await state(page)).search).toBe(false);
	await page.keyboard.press("Control+f");
	expect((await state(page)).search).toBe(false);
	await page.keyboard.press("Escape");
	await expect(page.getByTestId("world-map")).toHaveCount(0);
	expect((await state(page)).base).not.toBeNull();
	await page.keyboard.press("f");
	const input = page.locator("input").first();
	await expect(input).toBeVisible();
	await input.fill("m");
	await input.press("m");
	expect((await state(page)).open).toBe(false);
	await page.keyboard.press("Escape");
	// Focus back off the search box. Not a click on the canvas: where the
	// player stands by now varies with the arrow holds above, and a fixed
	// spot sometimes lands on the welcome signpost, whose reader then takes
	// the M.
	await page.evaluate(() =>
		(document.activeElement as HTMLElement | null)?.blur(),
	);
	await page.keyboard.press("m");
	await expect(page.getByTestId("world-map")).toBeVisible();
	// A clearing walks to its first file; clearings whose markers would
	// overlap at the map's zoom share one marker, which walks to its
	// representative's first file (data-walk-to).
	const markers = page.getByTestId("map-cluster");
	const groups = await markers.evaluateAll((els) =>
		els.map((el) => ({
			id: el.getAttribute("data-cluster-id"),
			ids: JSON.parse(el.getAttribute("data-cluster-ids") ?? "[]") as string[],
			count: Number(el.getAttribute("data-portal-count")),
			walkTo: el.getAttribute("data-walk-to"),
		})),
	);
	const summary = (await state(page)).map;
	if (!summary) throw new Error("No world map");
	// Every clearing is on the map exactly once, and the counts add up.
	expect(groups.flatMap((g) => g.ids).sort()).toEqual(
		summary.clusters.map((c) => c.id).sort(),
	);
	expect(groups.reduce((sum, g) => sum + g.count, 0)).toBe(
		summary.portals.filter((p) => p.clusterId !== undefined).length,
	);
	const pick = groups.find((g) => g.walkTo);
	const target = summary.portals.find((p) => p.id === pick?.walkTo);
	if (!pick || !target) throw new Error("No map portal");
	await page
		.locator(`[data-testid="map-cluster"][data-cluster-id="${pick.id}"]`)
		.click();
	await expect(page.getByTestId("world-map")).toHaveCount(0);
	// The walk is frame-bound: on a loaded machine it can take well over 20s
	// and still be on its way. Wait while it moves; fail only when it stops.
	let last = (await state(page)).pos;
	let lastMoved = Date.now();
	const deadline = Date.now() + scaled(90_000);
	let dist = Number.POSITIVE_INFINITY;
	while (Date.now() < deadline) {
		const { pos } = await state(page);
		dist = Math.hypot(pos.x - target.pos.x, pos.y - target.pos.y);
		if (dist < 110) break;
		if (Math.hypot(pos.x - last.x, pos.y - last.y) > 1) lastMoved = Date.now();
		else if (Date.now() - lastMoved > scaled(8_000)) break;
		last = pos;
		await page.waitForTimeout(250);
	}
	expect(dist, `the map walk stopped at ${JSON.stringify(last)}`).toBeLessThan(
		110,
	);
	expect((await state(page)).mode).toBe("world");
	// Esc only goes back to the shelf within 140px of the bonfire, so the
	// map walk must be over and the player at rest by it.
	await standWithin(page, spawn, 45);
	await page.keyboard.press("m");
	await expect(page.getByTestId("world-map")).toBeVisible();
	await page.keyboard.press("Enter");
	await page.waitForTimeout(300);
	expect((await state(page)).base).not.toBeNull();
	await expect(page.getByTestId("world-map")).toHaveCount(0);
	await holdKey(page, "Escape");
	await expect(page.getByTestId("world-minimap")).toHaveCount(0);
	expect((await state(page)).map).toBeNull();
	expect((await state(page)).visited).toEqual([]);
	expect(errors).toEqual([]);
});

// @core: the minimap's width lives in PIXEL_THEME_CSS, which only a browser
// applies; no unit test sees it.
test("minimap: 200px on desktop, about a third of a phone's width", {
	tag: "@core",
}, async ({ page }) => {
	await enterSampleWorld(page, { viewport: { width: 1280, height: 800 } });
	const minimap = page.getByTestId("world-minimap");
	await expect(minimap).toBeVisible();
	expect(await minimap.evaluate((el) => getComputedStyle(el).width)).toBe(
		"200px",
	);
	await page.setViewportSize({ width: 390, height: 844 });
	await expect
		.poll(async () => (await minimap.boundingBox())?.width ?? 0)
		.toBeLessThanOrEqual(390 / 3 + 1);
	expect((await minimap.boundingBox())?.width ?? 0).toBeGreaterThan(390 * 0.25);
});
