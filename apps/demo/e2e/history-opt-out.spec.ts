import { expect, test } from "./cspGuard";
import { enterSampleWorld, getStoreState } from "./helpers";

// CabnGame's history={false}: a host whose worlds have no git history must not
// request git/meta.json at all (it would 404 on every world entry).

test("history={false} never requests git/meta.json", async ({ page }) => {
	const urls: string[] = [];
	page.on("request", (req) => {
		if (/\/git\/|releases\.json/.test(req.url())) urls.push(req.url());
	});
	await enterSampleWorld(page, { query: "history=0" });
	expect((await getStoreState(page))?.activeWorldBase).not.toBeNull();
	expect(urls).toEqual([]);
});

test("by default the world's git/meta.json is requested", async ({ page }) => {
	const urls: string[] = [];
	page.on("request", (req) => {
		if (/\/git\/meta\.json/.test(req.url())) urls.push(req.url());
	});
	await enterSampleWorld(page);
	expect(urls.length).toBeGreaterThan(0);
});
