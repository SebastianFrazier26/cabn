import { describe, expect, test } from "vitest";
import {
	registerMemoryWorld,
	resolveBundleUrl,
	resolveRelativeUrl,
} from "../src/render/resolveUrl.js";

describe("resolveRelativeUrl", () => {
	test("prefixes a relative url with the base", () => {
		expect(resolveRelativeUrl("/worlds/", "sample/world.json")).toBe(
			"/worlds/sample/world.json",
		);
	});

	test("passes an absolute (root-relative) url through unchanged", () => {
		expect(resolveRelativeUrl("/worlds/", "/worlds/sample/world.json")).toBe(
			"/worlds/sample/world.json",
		);
	});

	test("handles a base with no trailing content (shelf.json at the site root)", () => {
		expect(resolveRelativeUrl("", "sample/world.json")).toBe(
			"sample/world.json",
		);
	});
});

describe("resolveBundleUrl on an in-memory world", () => {
	test("a present entry resolves to a blob: url with its bytes", async () => {
		const base = registerMemoryWorld("t1", new Map([["a.json", '{"x":1}']]));
		const url = resolveBundleUrl(`${base}a.json`);
		expect(url.startsWith("blob:")).toBe(true);
		expect(await (await fetch(url)).json()).toEqual({ x: 1 });
	});

	// connect-src allows blob: but not data:, so a missing optional sidecar
	// (towers.json in a git universe) must never become a data: fetch.
	test("a missing entry resolves to an empty blob:, never data:", async () => {
		const base = registerMemoryWorld("t2", new Map());
		const url = resolveBundleUrl(`${base}towers.json`);
		expect(url.startsWith("blob:")).toBe(true);
		const res = await fetch(url);
		expect(await res.text()).toBe("");
		await expect(fetch(url).then((r) => r.json())).rejects.toThrow();
	});

	test("re-registering a world does not revoke the shared missing-entry url", async () => {
		const base = registerMemoryWorld("t3", new Map());
		const url = resolveBundleUrl(`${base}nope.json`);
		registerMemoryWorld("t3", new Map());
		expect(resolveBundleUrl(`${base}nope.json`)).toBe(url);
		expect(await (await fetch(url)).text()).toBe("");
	});
});
