import type { Page } from "@playwright/test";
import { expect, test } from "./cspGuard";
import { enterCabin, scaled, standWithin } from "./helpers";

// M9 showcase worlds: the notes world's injected config (notes-showcase.json)
// gives its shelf cabin a description card and its root a hero site portal.
// A fresh visit must see the hero's live page without taking a step.

const HERO = "@cabn-site/home";
const HERO_ORIGIN = "https://example.com";
const STUB_PAGE = `<!doctype html><html><head><title>stub</title></head>
<body style="margin:0;font:16px sans-serif"><h1>hero stub</h1></body></html>`;

interface Snapshot {
	activeWorldBase: string | null;
	playerPos: { x: number; y: number };
	nearWebPortal: { portalId: string; url: string } | null;
	nearShelfWorld: { id: string; description?: string } | null;
}

function state(page: Page): Promise<Snapshot | undefined> {
	return page.evaluate(() => {
		const s = (
			window as unknown as { __cabnStore?: { getState(): Snapshot } }
		).__cabnStore?.getState();
		return s
			? {
					activeWorldBase: s.activeWorldBase,
					playerPos: s.playerPos,
					nearWebPortal: s.nearWebPortal
						? {
								portalId: s.nearWebPortal.portalId,
								url: s.nearWebPortal.url,
							}
						: null,
					nearShelfWorld: s.nearShelfWorld
						? {
								id: s.nearShelfWorld.id,
								description: s.nearShelfWorld.description,
							}
						: null,
				}
			: undefined;
	});
}

test("showcase: cabin card on approach, hero site live at spawn", async ({
	page,
}) => {
	test.setTimeout(scaled(120_000));
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];
	page.on("console", (msg) => {
		if (msg.type() === "error") consoleErrors.push(msg.text());
	});
	page.on("pageerror", (err) => pageErrors.push(err.message));
	await page.route(`${HERO_ORIGIN}/**`, (route) =>
		route.fulfill({ contentType: "text/html", body: STUB_PAGE }),
	);

	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto("/?e2e=1");
	await expect(page.locator("canvas").first()).toBeVisible();
	await page.waitForTimeout(1500);

	// The sample world (north) has no showcase info: no card.
	// The card shows within CABIN_CARD_RADIUS (170) of a cabin. walkToward
	// alone can stop up to 120px off on a loaded machine, and a tight window
	// never converges there (each key burst moves ~80px), so: rest within
	// 80px of a spot 70px short of the cabin, at most 150px out.
	await standWithin(page, { x: 0, y: -410 }, 80);
	await expect
		.poll(async () => (await state(page))?.nearShelfWorld?.id ?? null)
		.toBe("sample-project");
	await expect(page.getByTestId("shelf-world-card")).toHaveCount(0);

	// The notes world (south) does.
	await standWithin(page, { x: 0, y: 410 }, 80);
	await expect
		.poll(async () => (await state(page))?.nearShelfWorld?.id ?? null)
		.toBe("notes-vault");
	await expect(page.getByTestId("shelf-world-description")).toContainText(
		"markdown notes vault",
	);
	await expect(
		page.getByRole("button", { name: "cabn on GitHub ↗" }),
	).toBeVisible();

	await enterCabin(page, { x: 0, y: 480 });
	await expect
		.poll(async () => (await state(page))?.activeWorldBase ?? null, {
			timeout: scaled(15_000),
		})
		.toBe("/worlds/notes/");
	await expect(page.getByTestId("shelf-world-card")).toHaveCount(0);

	// No movement: the hero's live page is already up.
	await expect
		.poll(async () => (await state(page))?.nearWebPortal?.portalId ?? null, {
			timeout: scaled(10_000),
		})
		.toBe(HERO);
	expect((await state(page))?.nearWebPortal?.url).toBe(`${HERO_ORIGIN}/`);
	await expect(page.locator(`iframe[src^="${HERO_ORIGIN}"]`)).toHaveCount(1, {
		timeout: scaled(10_000),
	});

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
});
