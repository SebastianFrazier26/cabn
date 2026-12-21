// Structural stand-ins: the demo doesn't depend on phaser directly.
interface LowResGame {
	canvas: HTMLCanvasElement;
	events: { on(event: string, fn: () => void): void };
	renderer: unknown;
}
interface LowResRenderer {
	gl?: WebGLRenderingContext;
	width: number;
	height: number;
}

/**
 * Test-only: shrinks the WebGL drawing buffer by `factor` while Phaser keeps
 * its full-size game coordinates, so every spec's world/screen/click math is
 * unchanged. Phaser 3.90 has no render resolution, so this narrows
 * gl.viewport instead: the projection still maps game coordinates to clip
 * space and the canvas is stretched back to its CSS size, nearest-sampled.
 * Only the default framebuffer is touched; render targets keep full size.
 * Reached solely through ?e2e=1 plus window.__CABN_E2E_LOWRES.
 */
export function applyE2eLowRes(game: LowResGame, factor: number): void {
	const renderer = game.renderer as LowResRenderer;
	const gl = renderer.gl;
	if (!gl || factor <= 1) return;
	const canvas = game.canvas;
	const realViewport = gl.viewport.bind(gl);
	// Phaser's scissor maths read gl.drawingBufferHeight live; report the
	// nominal size so render-target scissors aren't flipped against the
	// shrunken buffer.
	Object.defineProperty(gl, "drawingBufferWidth", {
		get: () => renderer.width,
	});
	Object.defineProperty(gl, "drawingBufferHeight", {
		get: () => renderer.height,
	});
	// Phaser sometimes calls viewport() before bindFramebuffer(), so the
	// target is only known at bind time: remember the last requested viewport
	// and apply it for render targets, canvas size for the default buffer.
	let bound: WebGLFramebuffer | null = null;
	let last: [number, number, number, number] = [0, 0, 1, 1];
	const apply = () => {
		if (bound) realViewport(...last);
		else realViewport(0, 0, canvas.width, canvas.height);
	};
	const realBind = gl.bindFramebuffer.bind(gl);
	gl.bindFramebuffer = (target: number, fb: WebGLFramebuffer | null) => {
		bound = fb;
		realBind(target, fb);
		apply();
	};
	gl.viewport = (x: number, y: number, w: number, h: number) => {
		last = [x, y, w, h];
		apply();
	};
	// Re-asserted every frame: Phaser rewrites canvas.width on its own resize
	// paths, and setting width/height clears the drawing buffer, so only touch
	// it when it has drifted. The CSS size is pinned so the canvas keeps
	// covering the same area at the smaller backing size.
	const enforce = () => {
		const w = Math.ceil(renderer.width / factor);
		const h = Math.ceil(renderer.height / factor);
		canvas.style.width = `${renderer.width}px`;
		canvas.style.height = `${renderer.height}px`;
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w;
			canvas.height = h;
		}
		if (!bound) realViewport(0, 0, w, h);
	};
	canvas.style.imageRendering = "pixelated";
	game.events.on("prerender", enforce);
	enforce();
}
