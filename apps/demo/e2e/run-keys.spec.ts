import type { Page } from "@playwright/test";
import { expect, test } from "./cspGuard";
import {
	enterSampleWorld,
	holdKey,
	scaled,
	tapInOnePass,
	walkToPortal,
} from "./helpers";

// A run's keys (Space, N, 1/2/4, Esc) were read with Keyboard.JustDown, which
// a key-up in the same pass of Phaser's key queue clears: a quick tap did
// nothing. They are PressLatches now (systems/pressLatch.ts).

interface RunState {
	mode: string;
	focused: string | null;
	speed: number | null;
}

function runState(page: Page): Promise<RunState> {
	return page.evaluate(() => {
		const s = (
			window as unknown as {
				__cabnStore: {
					getState(): {
						mode: string;
						focusedPortalPreview: { portalId: string } | null;
						run: { speed: number } | null;
					};
				};
			}
		).__cabnStore.getState();
		return {
			mode: s.mode,
			focused: s.focusedPortalPreview?.portalId ?? null,
			speed: s.run?.speed ?? null,
		};
	});
}

test("a quick tap of a run key lands: 2 speeds the run up, Esc stops it", async ({
	page,
}) => {
	test.setTimeout(scaled(120_000));
	await enterSampleWorld(page);
	await walkToPortal(
		page,
		"lib/utils.py",
		async () => (await runState(page)).focused,
	);
	await holdKey(page, "Enter");
	await expect
		.poll(async () => (await runState(page)).mode, {
			timeout: scaled(10_000),
		})
		.toBe("file");

	await page.evaluate(() =>
		(
			window as unknown as {
				__cabnBus: { emit(e: string, p?: unknown): void };
			}
		).__cabnBus.emit("tool:wand-use", {}),
	);
	await expect
		.poll(async () => (await runState(page)).mode, {
			timeout: scaled(10_000),
		})
		.toBe("run");
	expect((await runState(page)).speed).toBe(1);

	await tapInOnePass(page, "2");
	await expect
		.poll(async () => (await runState(page)).speed, {
			timeout: scaled(5_000),
		})
		.toBe(2);

	await tapInOnePass(page, "Escape");
	await expect
		.poll(async () => (await runState(page)).mode, {
			timeout: scaled(5_000),
		})
		.toBe("file");
});
