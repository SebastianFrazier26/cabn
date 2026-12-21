/**
 * The scale that draws a texture as large as its source art drawn at
 * `sourceScale`, whatever size the served copy is. The runtime sprite set
 * ships some textures shrunk by a whole factor (artDownscale.ts), but a host
 * may still serve an older full-size set; sizing from the texture's real
 * height draws both the same. With a shrunk texture `sourcePx / texturePx` is
 * the exact integer factor, so the result equals the hand-multiplied scale.
 */
export function scaleForSource(
	texturePx: number,
	sourcePx: number,
	sourceScale: number,
): number {
	return sourceScale * (sourcePx / Math.max(texturePx, 1));
}

interface StripTexture {
	has(name: string | number): boolean;
	add(
		name: number,
		sourceIndex: number,
		x: number,
		y: number,
		width: number,
		height: number,
	): unknown;
	source: readonly { width: number; height: number }[];
}

/**
 * Cuts a horizontal strip loaded as a plain image into `count` equal frames
 * named 0..count-1 (what a spritesheet would have made). Loading it as an
 * image rather than a spritesheet means the frame size comes from the served
 * texture, not from a constant that only fits one sprite set. Idempotent.
 */
export function sliceStrip(texture: StripTexture, count: number): void {
	if (texture.has(count - 1)) return;
	const source = texture.source[0];
	if (!source) return;
	// Whole texels: a strip whose width isn't a multiple of `count` would
	// otherwise get fractional frame edges that bleed a column of the
	// neighbouring frame in. Any spare columns are left off the right end.
	const width = Math.floor(source.width / count);
	for (let i = 0; i < count; i++) {
		texture.add(i, 0, i * width, 0, width, source.height);
	}
}
