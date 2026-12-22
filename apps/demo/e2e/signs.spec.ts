import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "./cspGuard";
import {
	enterSampleCabin,
	holdKey,
	scaled,
	standWithin,
	waitUntilStill,
} from "./helpers";

// Signs (.seyn files) in the hosted demo: three signposts in the sample
// world, the popup on approach, the reader on Enter, an internal link that
// walks the player to its target, and a web link that opens a new tab with
// no opener. The demo has no owner mode, so the sign item must be absent.
// CABN_REVIEW_SHOTS=1 also writes review screenshots to
// assets/generated/review/signs/.

const here = dirname(fileURLToPath(import.meta.url));
const SHOTS_DIR = join(
	here,
	"..",
	"..",
	"..",
	"assets",
	"generated",
	"review",
	"signs",
);
const TAKE_SHOTS = process.env.CABN_REVIEW_SHOTS === "1";

interface Pos {
	x: number;
	y: number;
}

interface Snapshot {
	mode: string;
	activeWorldBase: string | null;
	playerPos: Pos;
	signs: { path: string }[];
	focusedSignPath: string | null;
	openSignPath: string | null;
	ownerSigns: unknown;
	clusters: { id: string; pos: Pos }[];
}

function state(page: Page): Promise<Snapshot | undefined> {
	return page.evaluate(() => {
		const store = (
			window as unknown as {
				__cabnStore?: {
					getState(): Omit<Snapshot, "clusters"> & {
						worldMap: { clusters: { id: string; pos: Pos }[] } | null;
					};
				};
			}
		).__cabnStore;
		const s = store?.getState();
		return s
			? {
					mode: s.mode,
					activeWorldBase: s.activeWorldBase,
					playerPos: s.playerPos,
					signs: s.signs,
					focusedSignPath: s.focusedSignPath,
					openSignPath: s.openSignPath,
					ownerSigns: s.ownerSigns,
					clusters: s.worldMap?.clusters ?? [],
				}
			: undefined;
	});
}

/** Where each signpost's board stands — read off the running scene, since only the scene knows where placement put them. */
function signSpots(page: Page): Promise<Record<string, Pos>> {
	return page.evaluate(() => {
		const game = (
			window as unknown as {
				__cabnGame: {
					scene: {
						getScene(key: string): {
							signs: { interactables(): { id: string; pos: Pos }[] } | null;
						};
					};
				};
			}
		).__cabnGame;
		const layer = game.scene.getScene("world").signs;
		return Object.fromEntries(
			(layer?.interactables() ?? []).map((i) => [i.id, i.pos]),
		);
	});
}

async function setTimeOfDay(page: Page, tod: "day" | "night") {
	await page
		.getByRole("button", { name: tod === "day" ? "Day" : "Night" })
		.click();
	await page.waitForTimeout(800);
}

async function shoot(page: Page, name: string, around?: Pos) {
	if (!TAKE_SHOTS) return;
	await mkdir(SHOTS_DIR, { recursive: true });
	const path = join(SHOTS_DIR, `${name}.png`);
	if (!around) {
		await page.screenshot({ path });
		return;
	}
	const box = await page.locator("canvas").first().boundingBox();
	const pos = (await state(page))?.playerPos;
	if (!box || !pos) return;
	const w = 460;
	const h = 320;
	const cx = box.x + box.width / 2 + (around.x - pos.x);
	const cy = box.y + box.height / 2 + (around.y - pos.y);
	await page.screenshot({
		path,
		clip: {
			x: Math.max(box.x, cx - w / 2),
			y: Math.max(box.y, cy - h / 2),
			width: w,
			height: h,
		},
	});
}

test("signs: popup, reader, internal link walks, web link opens a tab; no sign item in the demo", async ({
	page,
	context,
}) => {
	test.setTimeout(scaled(180_000));
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];
	page.on("console", (msg) => {
		if (msg.type() === "error") consoleErrors.push(msg.text());
	});
	page.on("pageerror", (err) => pageErrors.push(err.message));
	// The web link's tab never reaches the real site.
	await context.route("https://github.com/**", (route) =>
		route.fulfill({ status: 200, contentType: "text/html", body: "<p>ok</p>" }),
	);

	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto("/?e2e=1");
	await expect(page.locator("canvas").first()).toBeVisible();
	await page.waitForTimeout(1500);

	await enterSampleCabin(page);
	await expect
		.poll(async () => (await state(page))?.signs.length ?? 0, {
			timeout: scaled(15_000),
		})
		.toBe(3);
	await page.waitForTimeout(1200);

	// Hosted: no owner capability, so no owner slot or toolkit — not hidden, absent.
	expect((await state(page))?.ownerSigns).toBeNull();
	await expect(page.locator('[data-tool="owner"]')).toHaveCount(0);
	await holdKey(page, "o");
	expect(await page.getByTestId("owner-toolkit").count()).toBe(0);
	expect(await page.getByTestId("sign-placing").count()).toBe(0);

	const spots = await signSpots(page);
	expect(Object.keys(spots).sort()).toEqual([
		"docs/about.seyn",
		"src/tour.seyn",
		"welcome.seyn",
	]);
	const welcome = spots["welcome.seyn"] as Pos;

	await setTimeOfDay(page, "day");
	// What matters is the popup, not the spot: the sign focuses anywhere within
	// 84px of its board, and a tight radius around one point can sit behind
	// scenery the player is stopped by (seen ~52px short). Stop as soon as the
	// popup is up; the radius only bounds the walk when it isn't.
	const popup = page.getByTestId("sign-popup");
	await standWithin(page, { x: welcome.x + 50, y: welcome.y + 20 }, 40, {
		until: () => popup.isVisible(),
	});
	await expect(popup).toBeVisible();
	await expect(popup).toContainText("Welcome to harvest-log");
	await expect(popup).toHaveAttribute("data-sign-path", "welcome.seyn");
	await shoot(page, "signpost-day", welcome);
	await shoot(page, "popup-day");
	await setTimeOfDay(page, "night");
	await shoot(page, "signpost-night", welcome);
	await shoot(page, "popup-night");
	await setTimeOfDay(page, "day");

	// Enter reads it (the sign is closer than any arch here).
	const before = (await state(page))?.playerPos;
	await holdKey(page, "Enter");
	const reader = page.getByTestId("sign-reader");
	await expect(reader).toBeVisible();
	await expect(popup).toBeHidden();
	await expect(reader.getByTestId("sign-title")).toHaveText(
		"Welcome to harvest-log",
	);
	// Owner-only controls don't exist here either.
	await expect(reader.getByTestId("sign-edit")).toHaveCount(0);
	await expect(reader.getByTestId("sign-delete")).toHaveCount(0);
	await shoot(page, "reader-day");
	// Arrow keys belong to the reader while it's open; the player holds still.
	await holdKey(page, "ArrowLeft", 300);
	expect((await state(page))?.playerPos).toEqual(before);
	expect((await state(page))?.mode).toBe("world");

	// Web link: new tab, no opener, no referrer.
	const web = reader.locator('a[data-link-kind="url"]');
	await expect(web).toHaveAttribute("target", "_blank");
	await expect(web).toHaveAttribute("rel", "noopener noreferrer");
	await expect(web).toHaveAttribute(
		"href",
		"https://github.com/SebastianFrazier26/cabn",
	);
	const [tab] = await Promise.all([context.waitForEvent("page"), web.click()]);
	await tab.waitForLoadState();
	expect(tab.url()).toBe("https://github.com/SebastianFrazier26/cabn");
	expect(await tab.evaluate(() => window.opener)).toBeNull();
	expect(await tab.evaluate(() => document.referrer)).toBe("");
	await tab.close();
	await page.bringToFront();

	// Internal link: the reader closes and the player walks to the docs fountain.
	const docs = (await state(page))?.clusters.find((c) => c.id === "docs");
	if (!docs) throw new Error("no docs cluster");
	const startDist = Math.hypot(
		(before?.x ?? 0) - docs.pos.x,
		(before?.y ?? 0) - docs.pos.y,
	);
	await reader.getByRole("button", { name: "the docs grove" }).click();
	await expect(reader).toBeHidden();
	// The link's walk is frame-bound: under load it can still be ~900px out
	// and moving at 20s. Wait while it moves; fail only when it stops short.
	const fountain = { x: docs.pos.x, y: docs.pos.y + 86 };
	let last = (await state(page))?.playerPos;
	let lastMoved = Date.now();
	let dist = Number.POSITIVE_INFINITY;
	const deadline = Date.now() + scaled(90_000);
	while (Date.now() < deadline) {
		const p = (await state(page))?.playerPos;
		if (p) {
			dist = Math.hypot(p.x - fountain.x, p.y - fountain.y);
			if (dist < 40) break;
			if (last && Math.hypot(p.x - last.x, p.y - last.y) > 1)
				lastMoved = Date.now();
			else if (Date.now() - lastMoved > scaled(8_000)) break;
			last = p;
		}
		await page.waitForTimeout(250);
	}
	expect(
		dist,
		`the link walk stopped at ${JSON.stringify(last)}, fountain ${JSON.stringify(fountain)}`,
	).toBeLessThan(40);
	expect(startDist).toBeGreaterThan(200);

	// The docs grove's own sign, opened by clicking its post: the click is
	// aimed from where the player stands, so the link's walk must be over.
	await waitUntilStill(page);
	const about = (await signSpots(page))["docs/about.seyn"] as Pos;
	const canvasBox = await page.locator("canvas").first().boundingBox();
	const me = (await state(page))?.playerPos;
	if (!canvasBox || !me) throw new Error("no canvas");
	await page.mouse.click(
		canvasBox.x + canvasBox.width / 2 + (about.x - me.x),
		canvasBox.y + canvasBox.height / 2 + (about.y - me.y),
	);
	await expect(reader).toBeVisible({ timeout: scaled(10_000) });
	await expect(reader).toHaveAttribute("data-sign-path", "docs/about.seyn");
	// A link to a file becomes a button that walks there; Esc closes.
	await expect(reader.getByRole("button", { name: "models.py" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(reader).toBeHidden();
	expect((await state(page))?.mode).toBe("world");

	expect(consoleErrors).toEqual([]);
	expect(pageErrors).toEqual([]);
});
