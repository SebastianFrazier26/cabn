import { existsSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { placeholdersDir } from "../src/paths.js";
import {
	decodesIdentically,
	encodeLosslessWebp,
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

	// A regenerated PNG with a stale WebP beside it would ship old art: this is
	// the check that `pnpm -F @cabn/asset-pipeline runtime-webp` was rerun.
	test("every shipped WebP decodes to exactly its PNG source", async () => {
		const names = await runtimeWebpNames();
		expect(names.length).toBeGreaterThan(100);
		const stale: string[] = [];
		for (const name of names) {
			const png = path.join(placeholdersDir, pngSourceName(name));
			const webp = path.join(placeholdersDir, name);
			if (!existsSync(png) || !existsSync(webp)) {
				stale.push(`${name} (missing)`);
			} else if (!(await decodesIdentically(png, webp))) {
				stale.push(name);
			}
		}
		expect(stale).toEqual([]);
	}, 60_000);
});
