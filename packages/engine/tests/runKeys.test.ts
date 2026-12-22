import { describe, expect, it } from "vitest";
import {
	type RunOverlayFlags,
	runKeysBlocked,
} from "../src/systems/runKeys.js";

const clear: RunOverlayFlags = {
	mapOpen: false,
	searchOpen: false,
	spyglassOpen: false,
	bagOpen: false,
	guideOpen: false,
	petPanelOpen: false,
	petChatOpen: false,
	pensievePortalId: null,
};

describe("runKeysBlocked", () => {
	it("lets the run's keys through with nothing in front", () => {
		expect(runKeysBlocked(clear)).toBe(false);
	});

	it.each([
		["mapOpen", true],
		["searchOpen", true],
		["spyglassOpen", true],
		["bagOpen", true],
		["guideOpen", true],
		["petPanelOpen", true],
		["petChatOpen", true],
		["pensievePortalId", "lib/utils.py"],
	] as const)("drops them while %s", (field, value) => {
		expect(runKeysBlocked({ ...clear, [field]: value })).toBe(true);
	});
});
