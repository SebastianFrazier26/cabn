import { type ChildProcess, spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { waitUntilStill } from "./helpers";
import { workerPort } from "./ports";
import { scaled } from "./timeScale";

// Regression for the 2026-09-29 "spellbook shows no text" bug: under a real
// `cabn serve` (not the demo's `vite preview`, which is what the rest of this
// suite runs against), the editor's left page mounted CodeMirror into a host
// div that a same-tick React re-render had already torn down — see
// EditorOverlay.tsx's `openEpisodeKey` comment for the root cause. Read-only
// (never saves), so — unlike signs-owner.spec.ts — this runs straight against
// the fixture directory rather than a temp copy.
//
// Drives navigation via `window.__cabnBus`/`__cabnStore`, exposed by the serve
// host page only under `?e2e=1` (see hostPage.ts's `onGameReady`, mirroring
// apps/demo/src/App.tsx's own test hook): a real serve host has no static
// pixel position to click for a portal, since world layout is computed
// client-side.

const here = dirname(fileURLToPath(import.meta.url));
const REPO = join(here, "..", "..", "..");
const CLI = join(REPO, "packages", "cli", "dist", "main.js");
const FIXTURE = join(
	REPO,
	"packages",
	"cli",
	"tests",
	"fixtures",
	"serve-project",
);
const PORT = workerPort(Number(process.env.CABN_SPELLBOOK_E2E_PORT ?? 5044));

let serve: ChildProcess | undefined;
let url: string;
// Captured for the whole process lifetime (not just the URL-wait above) so a
// flake in any test can print what the server was doing at the time — see
// the afterEach below. `signal` matters more than `code` here: a 144 exit is
// SIGURG (128+16), the signature under investigation for M10's serve-kills bug.
let serveOutput = "";
let serveExit:
	| { code: number | null; signal: NodeJS.Signals | null }
	| undefined;

test.beforeAll(async () => {
	serve = spawn(
		process.execPath,
		[CLI, "serve", FIXTURE, "--port", String(PORT), "--offline"],
		{ stdio: ["ignore", "pipe", "pipe"] },
	);
	serve.stdout?.on("data", (chunk: Buffer) => {
		serveOutput += chunk.toString();
	});
	serve.stderr?.on("data", (chunk: Buffer) => {
		serveOutput += chunk.toString();
	});
	serve.once("exit", (code, signal) => {
		serveExit = { code, signal };
	});
	url = await new Promise<string>((resolveUrl, rejectUrl) => {
		const timer = setTimeout(
			() =>
				rejectUrl(
					new Error(`cabn serve never printed its url: ${serveOutput}`),
				),
			30_000,
		);
		serve?.stdout?.on("data", () => {
			const m =
				/cabn serve: (http:\/\/127\.0\.0\.1:\d+\/\?token=[0-9a-f]+)/.exec(
					serveOutput,
				);
			if (m?.[1]) {
				clearTimeout(timer);
				resolveUrl(m[1]);
			}
		});
		serve?.once("exit", (code) =>
			rejectUrl(new Error(`cabn serve exited (${code}): ${serveOutput}`)),
		);
	});
});

// biome-ignore lint/correctness/noEmptyPattern: Playwright parses this signature itself and requires a literal object pattern, even unused, to know this hook takes no fixtures.
test.afterEach(async ({}, testInfo) => {
	if (testInfo.status !== testInfo.expectedStatus) {
		console.log(
			`[spellbook-serve] cabn serve output so far:\n${serveOutput}\n` +
				`[spellbook-serve] cabn serve exit: ${serveExit ? `code=${serveExit.code} signal=${serveExit.signal}` : "still running"}`,
		);
	}
});

test.afterAll(async () => {
	serve?.kill("SIGINT");
	await new Promise((r) => setTimeout(r, 300));
	if (serve && serve.exitCode === null) serve.kill("SIGKILL");
});

test("spellbook: opening a file under a real cabn serve shows its text", {
	tag: "@core",
}, async ({ page }) => {
	test.setTimeout(scaled(60_000));
	const pageErrors: string[] = [];
	page.on("pageerror", (err) => pageErrors.push(err.message));
	await page.setViewportSize({ width: 1280, height: 800 });

	await page.goto(`${url}&e2e=1`);
	await expect(page.locator("canvas").first()).toBeVisible({
		timeout: scaled(20_000),
	});
	// Not a fixed sleep: the world's entry bake keeps the loading card up (on
	// CI's software GL, ~20s) and the hero doesn't move until it's gone. The
	// hero's position leaves its (0,0) default once the scene has created it.
	await page.waitForFunction(
		() => {
			const s = (
				window as unknown as {
					__cabnStore: {
						getState(): {
							loading: { active: boolean };
							playerPos: { x: number; y: number };
						};
					};
				}
			).__cabnStore.getState();
			return !s.loading.active && (s.playerPos.x !== 0 || s.playerPos.y !== 0);
		},
		undefined,
		{ timeout: scaled(60_000) },
	);

	await page.evaluate((portalId) => {
		(
			window as unknown as { __cabnBus: { emit(e: string, p: unknown): void } }
		).__cabnBus.emit("tool:walk-to-portal", { portalId });
	}, "hello.py");
	await page.waitForFunction(
		() =>
			(
				window as unknown as {
					__cabnStore: {
						getState(): { focusedPortalPreview: { portalId: string } | null };
					};
				}
			).__cabnStore.getState().focusedPortalPreview?.portalId === "hello.py",
		{ timeout: scaled(20_000) },
	);
	await waitUntilStill(page);

	await page.keyboard.down("Enter");
	await page.waitForTimeout(150);
	await page.keyboard.up("Enter");
	await page.waitForFunction(
		() =>
			(
				window as unknown as { __cabnStore: { getState(): { mode: string } } }
			).__cabnStore.getState().mode === "file",
		{ timeout: scaled(10_000) },
	);

	await page.keyboard.press("Alt+KeyQ");
	await page.waitForFunction(
		() =>
			(
				window as unknown as { __cabnStore: { getState(): { mode: string } } }
			).__cabnStore.getState().mode === "editor",
		{ timeout: scaled(10_000) },
	);
	await page.waitForTimeout(600);

	// The bug left this element missing entirely (CodeMirror never mounted),
	// not merely empty — so `.cm-content` existing at all is already most of
	// the regression check; the text assertion below is the rest.
	const content = page.locator(".cm-content");
	await expect(content).toBeVisible();
	await expect(content).toContainText("def greet(name):");
	await expect(content).toContainText('greet("world")');

	expect(pageErrors).toEqual([]);
});
