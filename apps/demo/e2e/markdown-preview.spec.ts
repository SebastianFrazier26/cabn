import type { Page } from "@playwright/test";
import { expect, test } from "./cspGuard";
import { holdKey, scaled, walkToward } from "./helpers";

// The file view's rendered markdown preview (react/MarkdownPreview.tsx):
// toggles both ways, renders the document, and keeps untrusted markup inert.

function mode(page: Page): Promise<string | undefined> {
	return page.evaluate(
		() =>
			(
				window as unknown as {
					__cabnStore?: { getState(): { mode: string } };
				}
			).__cabnStore?.getState().mode,
	);
}

function focusedPortal(page: Page): Promise<string | undefined> {
	return page.evaluate(
		() =>
			(
				window as unknown as {
					__cabnStore?: {
						getState(): { focusedPortalPreview: { portalId: string } | null };
					};
				}
			).__cabnStore?.getState().focusedPortalPreview?.portalId,
	);
}

async function openMarkdownFile(page: Page, portalId: string) {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto("/?e2e=1");
	await expect(page.locator("canvas").first()).toBeVisible();
	await page.waitForTimeout(1500);
	await walkToward(page, { x: 0, y: -480 }, 50);
	await holdKey(page, "Enter");
	await expect
		.poll(() => mode(page), { timeout: scaled(10_000) })
		.toBe("world");
	await page.waitForTimeout(1500);
	await page.evaluate((id) => {
		(
			window as unknown as { __cabnBus: { emit(e: string, p: unknown): void } }
		).__cabnBus.emit("tool:walk-to-portal", { portalId: id });
	}, portalId);
	await expect
		.poll(() => focusedPortal(page), { timeout: scaled(20_000) })
		.toBe(portalId);
	await page.waitForTimeout(900);
	await holdKey(page, "Enter");
	await expect.poll(() => mode(page)).toBe("file");
	await page.waitForTimeout(600);
}

test("markdown preview: renders, toggles back to source, keeps untrusted markup inert", async ({
	page,
}) => {
	test.setTimeout(scaled(120_000));
	const dialogs: string[] = [];
	page.on("dialog", (d) => {
		dialogs.push(d.message());
		void d.dismiss();
	});
	await openMarkdownFile(page, "docs/models.md");

	await page.getByTestId("cabn-md-preview-toggle").click();
	const preview = page.getByTestId("cabn-md-preview");
	await expect(preview).toBeVisible();
	await expect(preview.locator("h1")).toHaveText("Data models");
	await expect(preview.locator("h2").first()).toHaveText("Fields");
	await expect(preview.locator("li")).toHaveCount(3);
	await expect(preview.locator("code").first()).toHaveText("HarvestRecord");

	await page.keyboard.press("Escape");
	await expect(preview).toBeHidden();
	expect(await mode(page)).toBe("file");

	// Untrusted markup typed onto the page, then previewed with Alt+P.
	await page.keyboard.press("ControlOrMeta+End");
	await page.keyboard.press("Enter");
	await page.keyboard.press("Enter");
	await page.keyboard.type(
		'[bad](javascript:window.__mdx=1) [good](https://example.com/) <img src=x onerror="window.__mdx=2"> <script>window.__mdx=3</script> ![a pic](https://example.com/p.png)',
	);
	await page.waitForTimeout(300);
	await page.keyboard.press("Alt+KeyP");
	await expect(preview).toBeVisible();
	await expect(preview.getByText("bad", { exact: true })).toBeVisible();
	await expect(preview.locator("a")).toHaveCount(1);
	const good = preview.locator("a");
	await expect(good).toHaveAttribute("href", "https://example.com/");
	await expect(good).toHaveAttribute("target", "_blank");
	await expect(good).toHaveAttribute("rel", "noopener noreferrer");
	// The demo leaves CabnGame's markdownImages off, so even an https image stays alt text.
	await expect(preview.locator("img, script, iframe")).toHaveCount(0);
	await expect(preview.getByTestId("cabn-md-image-alt")).toHaveText(
		"[image: a pic]",
	);
	await expect(preview).toContainText("<img src=x onerror=");
	await page.waitForTimeout(500);
	expect(
		await page.evaluate(() => (window as unknown as { __mdx?: number }).__mdx),
	).toBeUndefined();
	expect(dialogs).toEqual([]);

	await page.getByTestId("cabn-md-source-toggle").click();
	await expect(preview).toBeHidden();
	await page.keyboard.press("Escape");
	await page.getByRole("button", { name: "Discard" }).click();
	await expect
		.poll(() => mode(page), { timeout: scaled(10_000) })
		.toBe("world");
});
