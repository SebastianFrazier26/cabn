import { describe, expect, test } from "vitest";
import {
	createPositionThrottle,
	PLAYER_POS_PUBLISH_MS,
} from "../src/systems/positionThrottle.js";

describe("player position throttle", () => {
	test("passes about ten positions a second while walking at 60fps", () => {
		const publish = createPositionThrottle();
		let passed = 0;
		for (let frame = 0; frame < 60; frame++) {
			if (publish({ x: frame * 4, y: 0 }, frame * (1000 / 60))) passed++;
		}
		expect(passed).toBeGreaterThanOrEqual(9);
		expect(passed).toBeLessThanOrEqual(11);
	});

	test("the frame after the player stops always passes the resting place", () => {
		const publish = createPositionThrottle();
		expect(publish({ x: 0, y: 0 }, 0)).toBe(true);
		expect(publish({ x: 4, y: 0 }, 16)).toBe(false);
		expect(publish({ x: 4, y: 0 }, 33)).toBe(true);
	});

	test("a slow frame rate passes every frame", () => {
		const publish = createPositionThrottle();
		const results = [0, 1, 2, 3].map((i) =>
			publish({ x: i, y: 0 }, i * (PLAYER_POS_PUBLISH_MS + 100)),
		);
		expect(results).toEqual([true, true, true, true]);
	});
});
