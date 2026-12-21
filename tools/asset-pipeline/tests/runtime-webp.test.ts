import { existsSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { shrinkArea } from "../src/downscale.js";
import { placeholdersDir } from "../src/paths.js";
import {
	downscaleFor,
	encodeLosslessWebp,
	matchesRuntimePixels,
	pngSourceName,
	runtimeWebpNames,
} from "../src/runtime-webp.js";

describe("runtime WebP sprites", () => {
	test("the encoder keeps RGB under fully transparent pixels", async () => {
		const data = Buffer.from([
			255, 0, 0, 255, 12, 200, 34, 0, 0, 0, 255, 128, 90, 90, 90, 0,
		]);
		const png = await sharp(data, { raw: { width: 2, height: 2, channels: 4 } })
			.png()
			.toBuffer();
		const webp = await encodeLosslessWebp(png);
		const decoded = await sharp(webp).ensureAlpha().raw().toBuffer();
		expect(decoded.equals(data)).toBe(true);
	});

	test("pngSourceName maps the served name back to its source", () => {
		expect(pngSourceName("ui_icon_orb_soft.webp")).toBe("ui_icon_orb_soft.png");
		expect(pngSourceName("ui_sparkle_gold@8x.webp")).toBe(
			"ui_sparkle_gold@8x.png",
		);
	});

	test("shrinkArea averages each block, weighted by alpha", () => {
		// 4x2: left block opaque red 0/100 + 2 transparent pixels; right block mixed.
		const px = [
			[0, 0, 0, 255],
			[100, 0, 0, 255],
			[200, 0, 0, 0],
			[0, 50, 0, 128],
			[0, 0, 0, 0],
			[0, 0, 0, 0],
			[200, 0, 0, 0],
			[0, 150, 0, 128],
		];
		const data = Buffer.from(px.flat());
		const out = shrinkArea({ data, width: 4, height: 2 }, 2);
		expect([out.width, out.height]).toEqual([2, 1]);
		expect([...out.data]).toEqual([50, 0, 0, 128, 0, 100, 0, 64]);
		expect(() => shrinkArea({ data, width: 4, height: 2 }, 4)).toThrow(
			/does not divide/,
		);
	});

	test("the engine's policy decides each sprite's factor", async () => {
		expect(await downscaleFor("character_idle_soft.webp")).toBe(4);
		expect(await downscaleFor("shade_idle0_soft.webp")).toBe(2);
		expect(await downscaleFor("portal_arch_strip_soft.webp")).toBe(1);
	});

	// A regenerated PNG with a stale WebP beside it would ship old art: this is
	// the check that `pnpm -F @cabn/asset-pipeline runtime-webp` was rerun.
	test("every shipped WebP decodes to exactly its PNG source at the policy's size", async () => {
		const names = await runtimeWebpNames();
		expect(names.length).toBeGreaterThan(100);
		const stale: string[] = [];
		for (const name of names) {
			const png = path.join(placeholdersDir, pngSourceName(name));
			const webp = path.join(placeholdersDir, name);
			if (!existsSync(png) || !existsSync(webp)) {
				stale.push(`${name} (missing)`);
			} else if (
				!(await matchesRuntimePixels(png, webp, await downscaleFor(name)))
			) {
				stale.push(name);
			}
		}
		expect(stale).toEqual([]);
	}, 60_000);
});
