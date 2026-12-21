import { describe, expect, it } from "vitest";
import { createCabnStore } from "../src/bridge/store.js";

describe("setPlayerPos", () => {
	it("notifies only when the position actually moves", () => {
		const store = createCabnStore();
		let notified = 0;
		store.subscribe(() => {
			notified++;
		});
		store.getState().setPlayerPos({ x: 10, y: 20 });
		store.getState().setPlayerPos({ x: 10, y: 20 });
		store.getState().setPlayerPos({ x: 10, y: 20 });
		expect(notified).toBe(1);
		store.getState().setPlayerPos({ x: 11, y: 20 });
		expect(notified).toBe(2);
		expect(store.getState().playerPos).toEqual({ x: 11, y: 20 });
	});
});
