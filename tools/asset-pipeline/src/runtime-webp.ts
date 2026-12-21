import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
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

async function rawRgba(input: Buffer | string): Promise<Buffer> {
	return sharp(input).ensureAlpha().raw().toBuffer();
}

/**
 * Lossless, and `exact` so the RGB under fully transparent pixels survives too:
 * the decoded WebP is byte-for-byte the PNG's RGBA, which is what lets the art
 * stay PNG at the source and the swap be checked by a plain buffer compare.
 */
export async function encodeLosslessWebp(png: Buffer): Promise<Buffer> {
	return sharp(png).webp({ lossless: true, exact: true, effort: 6 }).toBuffer();
}

export async function decodesIdentically(
	png: Buffer | string,
	webp: Buffer | string,
): Promise<boolean> {
	const [a, b] = await Promise.all([rawRgba(png), rawRgba(webp)]);
	return a.equals(b);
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
		const existing = await readFile(webpPath).catch(() => null);
		if (existing && (await decodesIdentically(png, existing))) {
			webpBytes += existing.length;
			continue;
		}
		const webp = await encodeLosslessWebp(png);
		if (!(await decodesIdentically(png, webp))) {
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
