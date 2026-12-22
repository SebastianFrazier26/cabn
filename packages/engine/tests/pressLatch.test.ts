import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { consumeAll, PressLatch } from "../src/systems/pressLatch.js";

describe("PressLatch", () => {
	it("reports a press once, even when the key-up came before the read", () => {
		const key = new EventEmitter();
		const latch = new PressLatch(key as never);
		key.emit("down");
		key.emit("up");
		expect(latch.consume()).toBe(true);
		expect(latch.consume()).toBe(false);
	});

	it("is false with no press and counts separate presses separately", () => {
		const key = new EventEmitter();
		const latch = new PressLatch(key as never);
		expect(latch.consume()).toBe(false);
		key.emit("down");
		expect(latch.consume()).toBe(true);
		key.emit("down");
		expect(latch.consume()).toBe(true);
	});

	it("collapses two presses between reads into one", () => {
		const key = new EventEmitter();
		const latch = new PressLatch(key as never);
		key.emit("down");
		key.emit("down");
		expect(latch.consume()).toBe(true);
		expect(latch.consume()).toBe(false);
	});
});

describe("consumeAll", () => {
	it("reports each latch's press for this frame, tap or not", () => {
		const space = new EventEmitter();
		const esc = new EventEmitter();
		const latches = {
			space: new PressLatch(space as never),
			esc: new PressLatch(esc as never),
		};
		esc.emit("down");
		esc.emit("up");
		expect(consumeAll(latches)).toEqual({ space: false, esc: true });
	});

	it("drops a press that a frame read but didn't act on", () => {
		const esc = new EventEmitter();
		const latches = { esc: new PressLatch(esc as never) };
		esc.emit("down");
		consumeAll(latches);
		expect(consumeAll(latches)).toEqual({ esc: false });
	});
});
