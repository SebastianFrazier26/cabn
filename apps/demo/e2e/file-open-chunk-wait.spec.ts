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
	let blocked = true;
	await page.route("**/worlds/sample/chunks/docs.json", (route) =>
		blocked ? route.abort("failed") : route.continue(),
	);
	await enterSampleWorld(page);
	await walkToPortal(
		page,
		"docs/models.md",
		async () => (await fileState(page)).focused,
	);

	await holdKey(page, "Enter");
	await page.waitForTimeout(300);
	const waiting = await fileState(page);
	expect(waiting.mode, "must not open as an unreadable file").toBe("world");

	blocked = false;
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
