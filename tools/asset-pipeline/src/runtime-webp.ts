import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { type RawImage, shrinkArea } from "./downscale.js";
import { placeholdersDir, repoRoot } from "./paths.js";

// @cabn/cli's copy list is the runtime sprite set (its bundled-assets test
// walks the engine's assetPaths against it), so it decides what gets a WebP.
// Imported by a computed path: it is an untyped .mjs outside this rootDir.
export async function runtimeWebpNames(): Promise<string[]> {
	const listUrl = pathToFileURL(
		path.join(repoRoot, "packages/cli/scripts/copy-assets.mjs"),
	).href;
	const { PLACEHOLDERS } = (await import(listUrl)) as {
		PLACEHOLDERS: readonly string[];
	};
	return PLACEHOLDERS.filter((name) => name.endsWith(".webp"));
}

export function pngSourceName(webpName: string): string {
	return webpName.replace(/\.webp$/, ".png");
}

// The engine owns the scale policy (its scale constants depend on it).
// Imported by a computed path for the same reason as the copy list above.
export async function downscaleFor(webpName: string): Promise<number> {
	const policyUrl = pathToFileURL(
		path.join(repoRoot, "packages/engine/src/artDownscale.ts"),
	).href;
	const { runtimeDownscale } = (await import(policyUrl)) as {
		runtimeDownscale: (fileName: string) => number;
	};
	return runtimeDownscale(webpName);
}

async function rawImage(input: Buffer | string): Promise<RawImage> {
	const { data, info } = await sharp(input)
		.ensureAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	return { data, width: info.width, height: info.height };
}

/** The pixels a runtime sprite should decode to: its PNG source, shrunk by the engine's policy factor. */
export async function runtimePixels(
	png: Buffer | string,
	factor: number,
): Promise<RawImage> {
	const source = await rawImage(png);
	return factor === 1 ? source : shrinkArea(source, factor);
}

function toPng(image: RawImage): Promise<Buffer> {
	return sharp(image.data, {
		raw: { width: image.width, height: image.height, channels: 4 },
	})
		.png()
		.toBuffer();
}

/**
 * Lossless, and `exact` so the RGB under fully transparent pixels survives too:
 * the decoded WebP is byte-for-byte the PNG's RGBA, which is what lets the art
 * stay PNG at the source and the swap be checked by a plain buffer compare.
 */
export async function encodeLosslessWebp(png: Buffer): Promise<Buffer> {
	return sharp(png).webp({ lossless: true, exact: true, effort: 6 }).toBuffer();
}

/** True when the WebP decodes to exactly the PNG shrunk by `factor` (same size, same bytes). */
export async function matchesRuntimePixels(
	png: Buffer | string,
	webp: Buffer | string,
	factor: number,
): Promise<boolean> {
	const [want, got] = await Promise.all([
		runtimePixels(png, factor),
		rawImage(webp),
	]);
	return (
		want.width === got.width &&
		want.height === got.height &&
		want.data.equals(got.data)
	);
}

async function main(): Promise<void> {
	let written = 0;
	let pngBytes = 0;
	let webpBytes = 0;
	for (const name of await runtimeWebpNames()) {
		const pngPath = path.join(placeholdersDir, pngSourceName(name));
		const webpPath = path.join(placeholdersDir, name);
		const png = await readFile(pngPath);
		pngBytes += png.length;
		const factor = await downscaleFor(name);
		const existing = await readFile(webpPath).catch(() => null);
		if (existing && (await matchesRuntimePixels(png, existing, factor))) {
			webpBytes += existing.length;
			continue;
		}
		const shrunk =
			factor === 1 ? png : await toPng(await runtimePixels(png, factor));
		const webp = await encodeLosslessWebp(shrunk);
		if (!(await matchesRuntimePixels(png, webp, factor))) {
			throw new Error(`${name}: lossless WebP did not round-trip`);
		}
		await writeFile(webpPath, webp);
		webpBytes += webp.length;
		written++;
	}
	console.log(
		`runtime-webp: ${written} written; PNG ${pngBytes} B -> WebP ${webpBytes} B`,
	);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	await main();
}
