import { readFile } from "node:fs/promises";
import path from "node:path";
import type { RGB } from "./color.js";
import {
	composeSheet,
	type RawImage,
	upscaleNearest,
	writeRawRgbaPng,
} from "./image-io.js";
import { paletteJsonPath, placeholdersDir } from "./paths.js";
import { renderPixelMap } from "./pixelmap.js";
import { GROUP_SIGN_IDS, groupSignMap } from "./pixelmaps/group-sign.js";
import { SIGNPOST_SOFTEN } from "./signpost.js";
import { soften } from "./soften.js";

/** Columns of the sheet; the engine slices it by this (render/groupSigns.ts GROUP_SIGN_SHEET_COLS). */
export const GROUP_SIGN_SHEET_COLS = 7;

export interface GroupSignImages {
	crisp: RawImage;
	soft: RawImage;
}

/** Pure (no file IO) so the test can assert determinism on the exact bytes the script writes. Each frame is softened alone so no frame bleeds into its neighbour. */
export function renderGroupSigns(palette: readonly RGB[]): GroupSignImages {
	const crisp = GROUP_SIGN_IDS.map((id) =>
		renderPixelMap(groupSignMap(id), palette),
	);
	return {
		crisp: composeSheet(crisp, GROUP_SIGN_SHEET_COLS),
		soft: composeSheet(
			crisp.map((frame) => soften(frame, SIGNPOST_SOFTEN)),
			GROUP_SIGN_SHEET_COLS,
		),
	};
}

async function main() {
	const palette: RGB[] = JSON.parse(
		await readFile(paletteJsonPath, "utf8"),
	).colors.map((c: { rgb: RGB }) => c.rgb);
	const images = renderGroupSigns(palette);
	const out = (name: string) => path.join(placeholdersDir, name);
	await writeRawRgbaPng(images.crisp, out("prop_group_signs.png"));
	await writeRawRgbaPng(
		await upscaleNearest(images.crisp, 8),
		out("prop_group_signs@8x.png"),
	);
	await writeRawRgbaPng(images.soft, out("prop_group_signs_soft.png"));
	console.log(
		`group signs: ${GROUP_SIGN_IDS.length} frames, ${images.soft.width}x${images.soft.height} -> ${placeholdersDir}`,
	);
}

if (import.meta.url === `file://${process.argv[1]}`) {
	main().catch((err) => {
		console.error(err);
		process.exitCode = 1;
	});
}
