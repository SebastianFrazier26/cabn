import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { RGB } from "../src/color.js";
import { GROUP_SIGN_SHEET_COLS, renderGroupSigns } from "../src/group-signs.js";
import { paletteJsonPath } from "../src/paths.js";
import { GROUP_SIGN_IDS, groupSignMap } from "../src/pixelmaps/group-sign.js";
import { ARCH_VARIANT_IDS } from "../src/pixelmaps/portal-variants.js";
import {
	SIGNPOST_HEIGHT,
	SIGNPOST_WIDTH,
	signpostMap,
} from "../src/pixelmaps/signpost.js";

const palette: RGB[] = JSON.parse(
	readFileSync(paletteJsonPath, "utf8"),
).colors.map((c: { rgb: RGB }) => c.rgb);

describe("arch-group waymarkers", () => {
	test("one frame per arch variant in sheet order, then the plain arch", () => {
		expect(GROUP_SIGN_IDS).toEqual([...ARCH_VARIANT_IDS, "generic"]);
	});

	test("each frame is the signpost's 24x32 grid, ringed in ink, and a different silhouette", () => {
		const seyn = signpostMap().rows.map((r) => r.replace(/[^.]/g, "#"));
		for (const id of GROUP_SIGN_IDS) {
			const { rows, width, height } = groupSignMap(id);
			expect([width, height]).toEqual([SIGNPOST_WIDTH, SIGNPOST_HEIGHT]);
			const at = (x: number, y: number) => rows[y]?.[x] ?? ".";
			for (let y = 0; y < height; y++)
				for (let x = 0; x < width; x++) {
					if (at(x, y) === "." || at(x, y) === "O") continue;
					for (const [dx, dy] of [
						[1, 0],
						[-1, 0],
						[0, 1],
						[0, -1],
					] as const)
						expect(at(x + dx, y + dy), `${id} (${x},${y})`).not.toBe(".");
				}
			expect(rows.map((r) => r.replace(/[^.]/g, "#"))).not.toEqual(seyn);
		}
	});

	test("renders a deterministic sheet of whole frames", () => {
		const a = renderGroupSigns(palette);
		const b = renderGroupSigns(palette);
		expect(a.soft.data.equals(b.soft.data)).toBe(true);
		const rows = Math.ceil(GROUP_SIGN_IDS.length / GROUP_SIGN_SHEET_COLS);
		expect([a.crisp.width, a.crisp.height]).toEqual([
			SIGNPOST_WIDTH * GROUP_SIGN_SHEET_COLS,
			SIGNPOST_HEIGHT * rows,
		]);
		expect(a.soft.width / GROUP_SIGN_SHEET_COLS / (a.soft.height / rows)).toBe(
			SIGNPOST_WIDTH / SIGNPOST_HEIGHT,
		);
	});
});
