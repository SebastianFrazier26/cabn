import { type ChildProcess, spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "./cspGuard";
import { scaled, standWithin, waitForLoadIdle } from "./helpers";
import { workerPort } from "./ports";

// Folders as towers (docs/superpowers/specs/2026-12-22-cabn-towers.md), on a
// small world built for them: cabn.json's towers.minFiles is lowered so
// `castle` is a tower with `castle/keep` a tower inside it, and `garden`
// (no subfolder) stays an ordinary clearing. Served for real by `cabn
// serve`, since the demo's own two worlds have no towers.
const FIXTURE: Record<string, string> = {
	"README.md": "# Tower test world\n",
	"main.py": "print('hi')\n",
	"cabn.json": JSON.stringify({
		cabnConfigVersion: 1,
		towers: { minFiles: 3 },
	}),
	"garden/rose.md": "# Rose\n",
	"garden/tulip.md": "# Tulip\n",
	"castle/gate.md": "# Gate\n",
	"castle/hall.py": "x = 1\n",
	// A TODO makes a monster on a file two towers deep.
	"castle/keep/throne.py": "# TODO: mend the throne\ny = 2\n",
	"castle/keep/banner.md": "# Banner\n",
	"castle/keep/crypt/bones.md": "# Bones\n",
	"castle/keep/crypt/urn.md": "# Urn\n",
	// Hidden: only the owner's shadow layer shows it, inside the castle.
	"castle/.secret/plan.md": "# The plan\n",
};

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, "..", "..", "..", "packages", "cli", "dist", "main.js");
const PORT = workerPort(Number(process.env.CABN_TOWERS_E2E_PORT ?? 5049));
const OWNER_PORT = workerPort(
	Number(process.env.CABN_TOWERS_OWNER_E2E_PORT ?? 5050),
);

let root: string;
let serve: ChildProcess | undefined;
let ownerServe: ChildProcess | undefined;
let url: string;
let ownerUrl: string;
let serveOutput = "";

function startServe(
	port: number,
	extra: string[],
): Promise<{ child: ChildProcess; url: string }> {
	let output = "";
	const child = spawn(
		process.execPath,
		[CLI, "serve", root, "--port", String(port), "--offline", ...extra],
		{ stdio: ["ignore", "pipe", "pipe"] },
	);
	child.stderr?.on("data", (c: Buffer) => {
		output += c.toString();
	});
	return new Promise((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new Error(`cabn serve never printed its url: ${output}`)),
			60_000,
		);
		child.stdout?.on("data", (c: Buffer) => {
			output += c.toString();
			const m =
				/cabn serve: (http:\/\/127\.0\.0\.1:\d+\/\?token=[0-9a-f]+)/.exec(
					output,
				);
			if (m?.[1]) {
				clearTimeout(timer);
				resolve({ child, url: m[1] });
			}
		});
		child.once("exit", (code) =>
			reject(new Error(`cabn serve exited (${code}): ${output}`)),
		);
	});
}

test.beforeAll(async () => {
	test.setTimeout(90_000);
	root = await mkdtemp(join(tmpdir(), "cabn-towers-"));
	for (const [path, text] of Object.entries(FIXTURE)) {
		await mkdir(dirname(join(root, path)), { recursive: true });
		await writeFile(join(root, path), text);
	}
	serve = spawn(
		process.execPath,
		[CLI, "serve", root, "--port", String(PORT), "--offline"],
		{ stdio: ["ignore", "pipe", "pipe"] },
	);
	serve.stderr?.on("data", (c: Buffer) => {
		serveOutput += c.toString();
	});
	url = await new Promise<string>((resolve, reject) => {
		const timer = setTimeout(
			() =>
				reject(new Error(`cabn serve never printed its url: ${serveOutput}`)),
			60_000,
		);
		serve?.stdout?.on("data", (c: Buffer) => {
			serveOutput += c.toString();
			const m =
				/cabn serve: (http:\/\/127\.0\.0\.1:\d+\/\?token=[0-9a-f]+)/.exec(
					serveOutput,
				);
			if (m?.[1]) {
				clearTimeout(timer);
				resolve(m[1]);
			}
		});
		serve?.once("exit", (code) =>
			reject(new Error(`cabn serve exited (${code}): ${serveOutput}`)),
		);
	});
});

test.afterAll(async () => {
	ownerServe?.kill("SIGINT");
	serve?.kill("SIGINT");
	await new Promise((r) => setTimeout(r, 300));
	if (serve && serve.exitCode === null) serve.kill("SIGKILL");
	if (root) await rm(root, { recursive: true, force: true });
});

interface TowerSnapshot {
	ready: boolean;
	space: string | null;
	trail: string[];
	playerPos: { x: number; y: number };
	plots: { id: string; pos: { x: number; y: number } }[];
	monsterCount: number;
}

function snap(page: Page): Promise<TowerSnapshot> {
	return page.evaluate(() => {
		const s = (
			window as unknown as {
				__cabnStore: {
					getState(): {
						portals: unknown[];
						loading: { active: boolean; visible: boolean };
						spaceTrail: { id: string; label: string }[] | null;
						monsters: unknown[];
						playerPos: { x: number; y: number };
						worldMap: {
							towers?: { id: string; pos: { x: number; y: number } }[];
						} | null;
					};
				};
			}
		).__cabnStore.getState();
		const trail = s.spaceTrail ?? [];
		return {
			ready: s.portals.length > 0 && !s.loading.active && !s.loading.visible,
			space: trail.at(-1)?.id ?? null,
			trail: trail.map((c) => c.label),
			playerPos: s.playerPos,
			plots: s.worldMap?.towers ?? [],
			monsterCount: s.monsters.length,
		};
	});
}

async function waitInSpace(page: Page, space: string): Promise<TowerSnapshot> {
	await expect
		.poll(
			async () => {
				const s = await snap(page);
				return s.ready ? s.space : null;
			},
			{ timeout: scaled(30_000) },
		)
		.toBe(space);
	await waitForLoadIdle(page);
	return snap(page);
}

/**
 * A walk to a door or the landing may hand over to click-walking on a laggy
 * runner, and a click on either goes through it by itself: stop walking once
 * the space starts to change, and leave the key unpressed.
 *
 * The key is tapped, down and up in one task, not page.keyboard.press: that
 * lands both in one pass of Phaser's key queue, the quick tap a slow frame
 * makes of a real press, which Keyboard.JustDown reads as no press at all.
 * 2026-12-22: Esc at the landing dropped it on Chrome for Testing, every run.
 */
async function standThenPress(
	page: Page,
	target: { x: number; y: number },
	radiusPx: number,
	key: "Enter" | "Escape",
): Promise<void> {
	const from = (await snap(page)).space;
	const travelling = async () => {
		const s = await snap(page);
		return !s.ready || s.space !== from;
	};
	await standWithin(page, target, radiusPx, { until: travelling });
	if (!(await travelling())) await tapInOnePass(page, key);
}

function tapInOnePass(page: Page, key: "Enter" | "Escape"): Promise<void> {
	return page.evaluate((k) => {
		const keyCode = k === "Enter" ? 13 : 27;
		for (const type of ["keydown", "keyup"]) {
			const e = new KeyboardEvent(type, { key: k, code: k, bubbles: true });
			// KeyboardEventInit has no keyCode, and Phaser keys on it.
			Object.defineProperty(e, "keyCode", { value: keyCode });
			window.dispatchEvent(e);
		}
	}, key);
}

/**
 * Collects every loading-card label from now on. The climb into this small
 * world can be over in well under a second, between two polls of the label,
 * so the label is recorded as the store sets it rather than sampled.
 */
async function recordLoadingLabels(
	page: Page,
): Promise<() => Promise<string[]>> {
	await page.evaluate(() => {
		const w = window as unknown as {
			__cabnStore: {
				subscribe(
					fn: (s: { loading: { label?: string | null } }) => void,
				): void;
			};
			__towerLabels: string[];
		};
		w.__towerLabels = [];
		w.__cabnStore.subscribe((s) => {
			const label = s.loading.label;
			if (label && w.__towerLabels.at(-1) !== label)
				w.__towerLabels.push(label);
		});
	});
	return () =>
		page.evaluate(
			() => (window as unknown as { __towerLabels: string[] }).__towerLabels,
		);
}

function emit(page: Page, event: string, payload: unknown): Promise<void> {
	return page.evaluate(
		([e, p]) =>
			(
				window as unknown as {
					__cabnBus: { emit(e: string, p: unknown): void };
				}
			).__cabnBus.emit(e as string, p),
		[event, payload] as const,
	);
}

test("a walk to a file inside a tower climbs into it and stands on its landing", {
	tag: "@core",
}, async ({ page }) => {
	await page.goto(`${url}&e2e=1`);
	const outside = await waitInSpace(page, "@root");
	expect(outside.plots.map((p) => p.id)).toEqual(["@tower/castle"]);
	await emit(page, "tool:walk-to-portal", { portalId: "castle/gate.md" });
	const inside = await waitInSpace(page, "@tower/castle");
	expect(inside.trail.at(-1)).toBe("castle");
	// In through the door: the player starts at the landing, not at a saved spot.
	expect(Math.hypot(inside.playerPos.x, inside.playerPos.y)).toBeLessThan(400);
});

test("in through the door, down the stairs, and on into a nested tower", async ({
	page,
}) => {
	test.setTimeout(scaled(180_000));
	await page.goto(`${url}&e2e=1`);
	const outside = await waitInSpace(page, "@root");
	const plot = outside.plots[0];
	if (!plot) throw new Error("no tower plot on the root's map");
	// The door is just below the plot's centre (towerSeam.ts doorPos). Enter
	// acts where the player stands, so they must be at rest well inside
	// TOWER_DOOR_RADIUS (90), not still sliding past it.
	const labels = await recordLoadingLabels(page);
	await standThenPress(
		page,
		{ x: plot.pos.x, y: plot.pos.y + 16 },
		30,
		"Enter",
	);
	await expect
		.poll(labels, { timeout: scaled(5_000) })
		.toContain("Climbing into castle…");
	await waitInSpace(page, "@tower/castle");

	// Esc at the landing climbs back down, out in front of the door. Esc
	// reaches 140px out; walking at the landing can stall ~45px from its centre.
	await standThenPress(page, { x: 0, y: 0 }, 80, "Escape");
	const back = await waitInSpace(page, "@root");
	expect(back.playerPos.y).toBeGreaterThan(plot.pos.y);
	expect(Math.abs(back.playerPos.x - plot.pos.x)).toBeLessThan(80);
	// Out in front of the door (still in the root), the spyglass looks inside.
	expect(back.space).toBe("@root");
	await setStore(page, "setSpyglassOpen", true);
	const lens = page.getByTestId("spyglass-tower");
	await expect(lens).toBeVisible({ timeout: scaled(5_000) });
	await expect(lens).toContainText("keep/ (tower)");
	await setStore(page, "setSpyglassOpen", false);

	// A file two towers deep: one restart, straight into the inner space.
	await emit(page, "tool:walk-to-portal", {
		portalId: "castle/keep/crypt/bones.md",
	});
	const deep = await waitInSpace(page, "@tower/castle/keep");
	expect(deep.trail.slice(1)).toEqual(["castle", "keep"]);
	// The monster counter counts the whole world in every space, so walking
	// between spaces never looks like clearing it.
	expect(back.monsterCount).toBeGreaterThan(0);
	expect(deep.monsterCount).toBe(back.monsterCount);
	await expect(page.locator(".cabn-victory-toast")).toHaveCount(0);
	// The carried walk is still heading for the file: walking takes over. Not
	// a bare ArrowDown press: one shorter than a frame never reaches the
	// scene (Phaser reads isDown after the whole key queue), and the walk
	// would carry the player out of Esc's reach (140px) after it.
	await standThenPress(page, { x: 0, y: 0 }, 80, "Escape");
	await waitInSpace(page, "@tower/castle");

	// The save remembers the space: a reload comes back into the castle.
	await page.reload();
	await waitInSpace(page, "@tower/castle");
});

function setStore(page: Page, action: string, value: unknown): Promise<void> {
	return page.evaluate(
		([a, v]) => {
			const state = (
				window as unknown as {
					__cabnStore: { getState(): Record<string, (v: unknown) => void> };
				}
			).__cabnStore.getState();
			state[a as string]?.(v);
		},
		[action, value] as const,
	);
}

test("the map, the folder list and the orb know about towers", async ({
	page,
}) => {
	test.setTimeout(scaled(150_000));
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(`${url}&e2e=1`);
	await waitInSpace(page, "@root");
	await expect(page.getByTestId("minimap-space")).toHaveCount(0);

	await setStore(page, "setMapOpen", true);
	const map = page.getByTestId("world-map");
	await expect(map).toBeVisible();
	const tower = map.getByTestId("map-tower");
	await expect(tower).toHaveCount(1);
	// Everything inside, the inner tower's files included.
	await expect(tower).toHaveAttribute("data-file-count", "6");
	// The clearing list shows the root's own clearings, not the tower's.
	await expect(map.locator('[data-testid="map-cluster"]')).toHaveCount(2);
	// Into the castle from the folder list, by keyboard.
	await map.locator('summary[data-space-id="@tower/castle"]').click();
	const goIn = map.locator(
		'[data-testid="map-folder-enter"][data-space-id="@tower/castle"]',
	);
	await goIn.focus();
	await page.keyboard.press("Enter");
	await waitInSpace(page, "@tower/castle");
	await expect(page.getByTestId("minimap-space")).toHaveText("in castle");
	// The status line stays mounted through the climb and now names the castle.
	await expect(page.getByTestId("space-announcer")).toHaveCount(1);
	await expect(page.getByTestId("space-announcer")).toContainText(", castle");

	// The breadcrumb climbs back out.
	await setStore(page, "setMapOpen", true);
	const crumbs = page.getByTestId("map-breadcrumb");
	await expect(crumbs).toContainText("castle");
	await crumbs.getByRole("button").first().click();
	await waitInSpace(page, "@root");

	// The orb says which tower a file is in.
	await setStore(page, "setSearchOpen", true);
	await page.getByPlaceholder("search the world...").fill("bones");
	await expect(page.getByTestId("orb-tower-badge").first()).toHaveText(
		"in castle ▸ keep",
		{ timeout: scaled(10_000) },
	);
});

test("the map's Tab order reaches past a closed folder list to the close button", async ({
	page,
}) => {
	await page.goto(`${url}&e2e=1`);
	await waitInSpace(page, "@root");
	await setStore(page, "setMapOpen", true);
	const map = page.getByTestId("world-map");
	await expect(map).toBeVisible();
	const close = map.getByRole("button", { name: "Close (Esc)" });
	// The castle's folder is closed: nothing inside it may hold focus up.
	await expect(
		map.locator('summary[data-space-id="@tower/castle"]'),
	).toBeVisible();
	const seen = new Set<string>();
	for (let i = 0; i < 40; i++) {
		await page.keyboard.press("Tab");
		const label = await page.evaluate(
			() => document.activeElement?.textContent ?? "",
		);
		seen.add(label);
		if (await close.evaluate((el) => el === document.activeElement)) break;
	}
	await expect(close).toBeFocused();
	expect([...seen].some((l) => l.startsWith("castle"))).toBe(true);
});

interface LayerSnapshot {
	space: string | null;
	activeLayerId: string | null;
	layerClusters: string[];
}

function layerSnap(page: Page): Promise<LayerSnapshot> {
	return page.evaluate(() => {
		const s = (
			window as unknown as {
				__cabnStore: {
					getState(): {
						spaceTrail: { id: string }[] | null;
						activeLayerId: string | null;
						worldMap: { clusters: { id: string; layer?: true }[] } | null;
					};
				};
			}
		).__cabnStore.getState();
		return {
			space: s.spaceTrail?.at(-1)?.id ?? null,
			activeLayerId: s.activeLayerId,
			layerClusters: (s.worldMap?.clusters ?? [])
				.filter((c) => c.layer)
				.map((c) => c.id),
		};
	});
}

test("owner: the shadow layer shows inside a tower, where its hidden folder lives", async ({
	page,
}) => {
	test.setTimeout(scaled(150_000));
	({ child: ownerServe, url: ownerUrl } = await startServe(OWNER_PORT, [
		"--owner",
		"--no-history",
	]));
	await page.goto(`${ownerUrl}&e2e=1`);
	await waitInSpace(page, "@root");
	await emit(page, "tool:walk-to-portal", { portalId: "castle/gate.md" });
	await waitInSpace(page, "@tower/castle");
	await emit(page, "layer:toggle", { layerId: "shadow" });
	await expect
		.poll(async () => (await layerSnap(page)).activeLayerId, {
			timeout: scaled(30_000),
		})
		.toBe("shadow");
	await waitForLoadIdle(page);
	// Still in the castle, with the hidden folder as a layer clearing here.
	const shown = await layerSnap(page);
	expect(shown.space).toBe("@tower/castle");
	expect(shown.layerClusters).toHaveLength(1);
	await emit(page, "layer:toggle", { layerId: "shadow" });
	await expect
		.poll(async () => (await layerSnap(page)).activeLayerId, {
			timeout: scaled(30_000),
		})
		.toBeNull();
	await waitForLoadIdle(page);
	expect((await layerSnap(page)).space).toBe("@tower/castle");
});
