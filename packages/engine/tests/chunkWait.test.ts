import { describe, expect, test } from "vitest";
import { waitForChunk } from "../src/systems/chunkWait.js";

const noSleep = async () => {};

describe("waitForChunk", () => {
	test("a chunk still in flight is waited for, not read as a binary file", async () => {
		let resolve: (ok: boolean) => void = () => {};
		const inFlight = new Promise<boolean>((r) => {
			resolve = r;
		});
		const outcome = waitForChunk({
			load: () => inFlight,
			stillWanted: () => true,
			sleep: noSleep,
		});
		resolve(true);
		expect(await outcome).toBe("loaded");
	});

	test("a failed fetch is retried with a doubling delay", async () => {
		const results = [false, false, true];
		const delays: number[] = [];
		let calls = 0;
		const outcome = await waitForChunk({
			load: async () => results[calls++] ?? false,
			stillWanted: () => true,
			retryDelayMs: 100,
			sleep: async (ms) => {
				delays.push(ms);
			},
		});
		expect(outcome).toBe("loaded");
		expect(calls).toBe(3);
		expect(delays).toEqual([100, 200]);
	});

	test("a thrown fetch counts as a failure, and it gives up after the last attempt", async () => {
		let calls = 0;
		const outcome = await waitForChunk({
			load: async () => {
				calls++;
				throw new Error("network");
			},
			stillWanted: () => true,
			attempts: 3,
			sleep: noSleep,
		});
		expect(outcome).toBe("failed");
		expect(calls).toBe(3);
	});

	test("stops when the player has moved on, even if the chunk then arrives", async () => {
		let wanted = true;
		const outcome = await waitForChunk({
			load: async () => {
				wanted = false;
				return true;
			},
			stillWanted: () => wanted,
			sleep: noSleep,
		});
		expect(outcome).toBe("cancelled");
	});

	test("no retry once the player has moved on during the back-off", async () => {
		let wanted = true;
		let calls = 0;
		const outcome = await waitForChunk({
			load: async () => {
				calls++;
				return false;
			},
			stillWanted: () => wanted,
			sleep: async () => {
				wanted = false;
			},
		});
		expect(outcome).toBe("cancelled");
		expect(calls).toBe(1);
	});
});
