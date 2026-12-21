import { describe, expect, test } from "vitest";
import { monsterCounterText } from "../src/react/MonsterCounter.js";

describe("monster counter wording", () => {
	test("counts monsters, never bugs", () => {
		expect(monsterCounterText(347)).toBe("347 monsters roam this world");
		expect(monsterCounterText(1)).toBe("1 monster roams this world");
		expect(monsterCounterText(0)).toBe("Every monster here is defeated!");
		for (const n of [0, 1, 2, 347]) {
			expect(monsterCounterText(n)).not.toMatch(/bug/i);
		}
	});
});
