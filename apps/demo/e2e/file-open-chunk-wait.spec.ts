import { expect, test } from "./cspGuard";
import {
	enterSampleWorld,
	getStoreState,
	holdKey,
	scaled,
	walkToPortal,
} from "./helpers";

// A file opened before its folder's chunk has arrived used to show "binary or
// unreadable file". WorldScene now waits for (and retries) the chunk.

interface FileState {
	mode: string;
	activePortalContent: string | null;
	focusedPortalPreview: { portalId: string } | null;
}

const fileState = (page: import("@playwright/test").Page) =>
	page.evaluate(() => {
		const s = (
			window as unknown as { __cabnStore: { getState(): FileState } }
		).__cabnStore.getState();
		return {
			mode: s.mode,
			content: s.activePortalContent,
			focused: s.focusedPortalPreview?.portalId ?? null,
		};
	});

test("a text file opened before its chunk loads waits for it instead of reading as binary", async ({
	page,
}) => {
	test.setTimeout(scaled(120_000));
	// Until Enter, every fetch of the chunk fails. The fetch Enter starts is
	// then held open rather than failed and unblocked after a fixed sleep: the
	// engine gives up after ~1.2s of retries, which on the nightly runner the
	// test's own round trips used up before it unblocked, so the file opened
	// (correctly) as unreadable and the spec failed. Holding it checks the
	// same thing, that the file waits for its chunk, without that race.
	let entered = false;
	let release = () => {};
	const released = new Promise<void>((r) => {
		release = r;
	});
	let held = false;
	await page.route("**/worlds/sample/chunks/docs.json", async (route) => {
		if (!entered) return route.abort("failed");
		held = true;
		await released;
		return route.continue();
	});
	await enterSampleWorld(page);
	await walkToPortal(
		page,
		"docs/models.md",
		async () => (await fileState(page)).focused,
	);

	entered = true;
	await holdKey(page, "Enter");
	await expect.poll(() => held, { timeout: scaled(10_000) }).toBe(true);
	const waiting = await fileState(page);
	expect(waiting.mode, "must not open as an unreadable file").toBe("world");

	release();
	await expect
		.poll(async () => (await fileState(page)).mode, {
			timeout: scaled(10_000),
		})
		.toBe("file");
	const opened = await fileState(page);
	expect(opened.content).toContain("Data models");
	expect((await getStoreState(page))?.mode).toBe("file");
	await expect(page.getByText("binary or unreadable file")).toHaveCount(0);
});
