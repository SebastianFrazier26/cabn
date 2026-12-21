import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { PortalEmbed } from "../src/react/PortalEmbed.js";
import {
	canOpenPortalLink,
	openPortalLink,
	openShowcaseLink,
	shouldMountEmbed,
} from "../src/systems/embedGuard.js";

describe("shouldMountEmbed", () => {
	const allowed = ["https://example.com"];

	const host = "https://cabn.example";

	test("mounts when active and the origin is allowlisted", () => {
		expect(
			shouldMountEmbed("https://example.com/page", allowed, true, host),
		).toBe(true);
	});

	test("refuses when the page's own origin is unknown (fail-closed)", () => {
		expect(
			shouldMountEmbed("https://example.com/page", allowed, true, undefined),
		).toBe(false);
		expect(
			shouldMountEmbed("https://example.com/page", allowed, true, ""),
		).toBe(false);
	});

	test("with no window (server render) nothing mounts", () => {
		expect(shouldMountEmbed("https://example.com/page", allowed, true)).toBe(
			false,
		);
	});

	test("never mounts while inactive, even with an allowlisted origin", () => {
		expect(
			shouldMountEmbed("https://example.com/page", allowed, false, host),
		).toBe(false);
	});

	test("refuses an origin not on the allowlist", () => {
		expect(shouldMountEmbed("https://evil.example", allowed, true, host)).toBe(
			false,
		);
	});

	test("refuses a non-https url even if the host matches", () => {
		expect(shouldMountEmbed("http://example.com", allowed, true, host)).toBe(
			false,
		);
	});

	test("refuses a malformed url", () => {
		expect(shouldMountEmbed("not a url", allowed, true, host)).toBe(false);
	});

	test("refuses everything against an empty allowlist", () => {
		expect(shouldMountEmbed("https://example.com", [], true, host)).toBe(false);
	});

	test("refuses the page's own origin even when the allowlist names it", () => {
		const own = ["https://cabn.example", "https://example.com"];
		expect(
			shouldMountEmbed(
				"https://cabn.example/x",
				own,
				true,
				"https://cabn.example",
			),
		).toBe(false);
		expect(
			shouldMountEmbed(
				"https://example.com/x",
				own,
				true,
				"https://cabn.example",
			),
		).toBe(true);
	});

	test("an opaque page origin doesn't block anything", () => {
		expect(
			shouldMountEmbed("https://example.com/page", allowed, true, "null"),
		).toBe(true);
	});
});

describe("PortalEmbed's fallback card", () => {
	function render(url: string, allowedEmbedOrigins: readonly string[]) {
		return renderToStaticMarkup(
			createElement(PortalEmbed, {
				url,
				allowedEmbedOrigins,
				worldBaseUrl: "/world/",
				active: true,
			}),
		);
	}

	test.each([
		["javascript:alert(1)", "javascript: scheme"],
		["https://evil.example/", "origin not allowlisted"],
		["http://example.com/", "non-https"],
	])("has no link for %s (%s)", (url) => {
		// A known host origin, so only the allowlist can be what refuses.
		vi.stubGlobal("window", { location: { origin: "https://cabn.example" } });
		const html = render(url, ["https://example.com"]);
		expect(html).toContain("cabn-panel");
		expect(html).not.toContain("<iframe");
		expect(html).not.toContain("href=");
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	test("an allowlisted url still embeds", () => {
		vi.stubGlobal("window", { location: { origin: "https://cabn.example" } });
		const html = render("https://example.com/", ["https://example.com"]);
		expect(html).toContain("<iframe");
	});

	test("an allowlisted url renders the card, not a frame, when the page origin is unknown", () => {
		const html = render("https://example.com/", ["https://example.com"]);
		expect(html).not.toContain("<iframe");
	});
});

describe("canOpenPortalLink / openPortalLink", () => {
	const allowed = ["https://example.com"];

	test("allows an https url on the allowlist", () => {
		expect(canOpenPortalLink("https://example.com/about", allowed)).toBe(true);
	});

	test.each([
		["http://example.com/", "non-https"],
		["javascript:alert(1)", "javascript: scheme"],
		["data:text/html,hi", "data: scheme"],
		["https://evil.example/", "origin not allowlisted"],
		["https://example.com.evil.io/", "lookalike host"],
		["not a url", "malformed"],
	])("refuses %s (%s)", (url) => {
		expect(canOpenPortalLink(url, allowed)).toBe(false);
	});

	test("opens a new tab with noopener,noreferrer when allowed", () => {
		const calls: unknown[][] = [];
		const opened = openPortalLink("https://example.com/", allowed, (...a) =>
			calls.push(a),
		);
		expect(opened).toBe(true);
		expect(calls).toEqual([
			["https://example.com/", "_blank", "noopener,noreferrer"],
		]);
	});

	test("never calls window.open for a refused url", () => {
		const calls: unknown[][] = [];
		expect(
			openPortalLink("http://example.com/", allowed, (...a) => calls.push(a)),
		).toBe(false);
		expect(calls).toEqual([]);
	});

	test("is a no-op without a window (non-browser host)", () => {
		expect(openPortalLink("https://example.com/", allowed, undefined)).toBe(
			false,
		);
	});
});

describe("openShowcaseLink", () => {
	test("opens an https link in a noopener tab", () => {
		const calls: unknown[][] = [];
		expect(
			openShowcaseLink("https://github.com/x", (...args) => calls.push(args)),
		).toBe(true);
		expect(calls).toEqual([
			["https://github.com/x", "_blank", "noopener,noreferrer"],
		]);
	});

	test("refuses anything that is not https", () => {
		const open = () => {
			throw new Error("must not open");
		};
		expect(openShowcaseLink("javascript:alert(1)", open)).toBe(false);
		expect(openShowcaseLink("http://example.com/", open)).toBe(false);
		expect(openShowcaseLink("not a url", open)).toBe(false);
	});
});
