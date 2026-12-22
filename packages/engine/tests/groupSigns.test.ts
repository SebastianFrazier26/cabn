import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
	GROUP_SIGN_SHEET_COLS,
	GROUP_SIGN_SHEET_ROWS,
	groupSignFrame,
} from "../src/render/groupSigns.js";
import { ARCH_VARIANTS } from "../src/systems/archVariant.js";

const sheet = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../../../assets/generated/placeholders/prop_group_signs_soft.webp",
);

describe("arch-group waymarker sheet", () => {
	it("has a frame for every variant, the plain arch's last, and they all fit the grid", () => {
		expect(ARCH_VARIANTS.map(groupSignFrame)).toEqual(
			ARCH_VARIANTS.map((_, i) => i),
		);
		expect(groupSignFrame("generic")).toBe(ARCH_VARIANTS.length);
		expect(GROUP_SIGN_SHEET_COLS * GROUP_SIGN_SHEET_ROWS).toBe(
			ARCH_VARIANTS.length + 1,
		);
	});

	it("serves a sheet that cuts into whole 3:4 frames", () => {
		const b = readFileSync(sheet);
		expect(b.toString("ascii", 12, 16)).toBe("VP8L");
		const bits = b.readUInt32LE(21);
		const width = (bits & 0x3fff) + 1;
		const height = ((bits >>> 14) & 0x3fff) + 1;
		expect(width % GROUP_SIGN_SHEET_COLS).toBe(0);
		expect(height % GROUP_SIGN_SHEET_ROWS).toBe(0);
		expect(
			width / GROUP_SIGN_SHEET_COLS / (height / GROUP_SIGN_SHEET_ROWS),
		).toBe(3 / 4);
	});
});
