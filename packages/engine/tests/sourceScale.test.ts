import { describe, expect, test } from "vitest";
import {
	GUIDE_NPC_FRAME_COUNT,
	GUIDE_NPC_FRAME_HEIGHT,
	GUIDE_NPC_FRAME_WIDTH,
	GUIDE_NPC_SCALE,
	PET_FRAME_COUNT,
	PET_FRAME_SIZE,
	PET_SCALE,
} from "../src/assetPaths.js";
import {
	BONFIRE_RAW_SIZE_PX,
	BONFIRE_SCALE,
	SHELF_CABIN_RAW_HEIGHT_PX,
	SHELF_CABIN_SCALE,
	WIZARD_TOWER_RAW_HEIGHT_PX,
	WIZARD_TOWER_SCALE,
} from "../src/render/scale.js";
import { scaleForSource, sliceStrip } from "../src/render/sourceScale.js";

/** [name, source height, scale at source] for every sprite sized by scaleForSource. */
const SOURCE_SIZED: [string, number, number][] = [
	["character", 512, 0.125],
	["guide", GUIDE_NPC_FRAME_HEIGHT, GUIDE_NPC_SCALE],
	["pet", PET_FRAME_SIZE, PET_SCALE],
	["wizard tower", WIZARD_TOWER_RAW_HEIGHT_PX, WIZARD_TOWER_SCALE],
	["shelf cabin", SHELF_CABIN_RAW_HEIGHT_PX, SHELF_CABIN_SCALE],
	["bonfire", BONFIRE_RAW_SIZE_PX, BONFIRE_SCALE],
];

function fakeStrip(width: number, height: number) {
	const frames = new Map<number, [number, number, number, number]>();
	return {
		frames,
		source: [{ width, height }],
		has: (name: string | number) => frames.has(Number(name)),
		add: (
			name: number,
			_s: number,
			x: number,
			y: number,
			w: number,
			h: number,
		) => frames.set(name, [x, y, w, h]),
	};
}

describe("sizing sprites from the served texture", () => {
	test.each(SOURCE_SIZED)(
		"%s draws the same size from a full-size or a shrunk texture",
		(_name, sourcePx, sourceScale) => {
			const onScreen = sourcePx * sourceScale;
			for (const factor of [1, 2, 4]) {
				const texturePx = sourcePx / factor;
				expect(
					texturePx * scaleForSource(texturePx, sourcePx, sourceScale),
				).toBeCloseTo(onScreen, 9);
			}
		},
	);

	test("a shrunk texture's scale is exactly the factor times the source scale", () => {
		for (const [, sourcePx, sourceScale] of SOURCE_SIZED) {
			for (const factor of [2, 4]) {
				expect(scaleForSource(sourcePx / factor, sourcePx, sourceScale)).toBe(
					sourceScale * factor,
				);
			}
		}
	});

	test.each([1, 4])(
		"the guide strip slices into 3 frames at 1/%i size",
		(factor) => {
			const strip = fakeStrip(
				(GUIDE_NPC_FRAME_WIDTH * GUIDE_NPC_FRAME_COUNT) / factor,
				GUIDE_NPC_FRAME_HEIGHT / factor,
			);
			sliceStrip(strip, GUIDE_NPC_FRAME_COUNT);
			expect([...strip.frames.values()]).toEqual(
				[0, 1, 2].map((i) => [
					(i * GUIDE_NPC_FRAME_WIDTH) / factor,
					0,
					GUIDE_NPC_FRAME_WIDTH / factor,
					GUIDE_NPC_FRAME_HEIGHT / factor,
				]),
			);
		},
	);

	test("slicing is idempotent and pet strips get square frames", () => {
		const strip = fakeStrip(PET_FRAME_SIZE, PET_FRAME_SIZE / 4);
		sliceStrip(strip, PET_FRAME_COUNT);
		const before = [...strip.frames.entries()];
		sliceStrip(strip, PET_FRAME_COUNT);
		expect([...strip.frames.entries()]).toEqual(before);
		expect(strip.frames.get(3)).toEqual([192, 0, 64, 64]);
	});

	test("a strip whose width doesn't divide gets whole-texel frames", () => {
		const strip = fakeStrip(102, 25);
		sliceStrip(strip, PET_FRAME_COUNT);
		expect([...strip.frames.values()]).toEqual([
			[0, 0, 25, 25],
			[25, 0, 25, 25],
			[50, 0, 25, 25],
			[75, 0, 25, 25],
		]);
	});
});
