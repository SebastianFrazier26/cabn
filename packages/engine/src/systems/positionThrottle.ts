import type { Position } from "@cabn/world-schema";

/** About 10 store updates a second while walking: the minimap is the store's only per-move reader, and every update re-rendered it. */
export const PLAYER_POS_PUBLISH_MS = 100;

/**
 * Decides, once a frame, whether the player's position goes to the store.
 * While moving it passes at most one position per interval; the frame the
 * player stops always passes, so the store never holds a stale resting
 * place (e2e specs read it to tell when a walk has ended).
 */
export function createPositionThrottle(
	intervalMs = PLAYER_POS_PUBLISH_MS,
): (pos: Position, now: number) => boolean {
	let lastPublishedAt = Number.NEGATIVE_INFINITY;
	let previous: Position | null = null;
	return (pos, now) => {
		const stopped =
			previous !== null && previous.x === pos.x && previous.y === pos.y;
		previous = { x: pos.x, y: pos.y };
		if (stopped || now - lastPublishedAt >= intervalMs) {
			lastPublishedAt = now;
			return true;
		}
		return false;
	};
}
