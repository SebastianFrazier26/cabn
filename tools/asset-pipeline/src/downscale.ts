export interface RawImage {
	data: Buffer;
	width: number;
	height: number;
}

/**
 * Shrinks RGBA pixels by a whole factor, averaging each factor x factor block
 * with alpha weighting (so a half-transparent edge doesn't pull in the dark
 * RGB under transparent pixels). Picked over nearest neighbour and Lanczos-3
 * after comparing all three in the running game at phone (DPR 3) and desktop
 * (DPR 1 and 2) sizes (2026-12-21): it was closest to the unshrunk art in
 * every region measured and kept the soft art's grain within a few percent,
 * where nearest lost detail on the browser-drawn icons and Lanczos softened
 * the canvas sprites.
 */
export function shrinkArea(image: RawImage, factor: number): RawImage {
	if (!Number.isInteger(factor) || factor < 1) {
		throw new Error(`shrink factor must be a positive integer, got ${factor}`);
	}
	if (image.width % factor !== 0 || image.height % factor !== 0) {
		throw new Error(
			`${image.width}x${image.height} does not divide by ${factor}: frames would no longer line up`,
		);
	}
	const width = image.width / factor;
	const height = image.height / factor;
	const data = Buffer.alloc(width * height * 4);
	const src = image.data;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			let r = 0;
			let g = 0;
			let b = 0;
			let a = 0;
			for (let dy = 0; dy < factor; dy++) {
				let i = ((y * factor + dy) * image.width + x * factor) * 4;
				for (let dx = 0; dx < factor; dx++, i += 4) {
					const alpha = src[i + 3] as number;
					r += (src[i] as number) * alpha;
					g += (src[i + 1] as number) * alpha;
					b += (src[i + 2] as number) * alpha;
					a += alpha;
				}
			}
			const o = (y * width + x) * 4;
			if (a > 0) {
				data[o] = Math.round(r / a);
				data[o + 1] = Math.round(g / a);
				data[o + 2] = Math.round(b / a);
			}
			data[o + 3] = Math.round(a / (factor * factor));
		}
	}
	return { data, width, height };
}
