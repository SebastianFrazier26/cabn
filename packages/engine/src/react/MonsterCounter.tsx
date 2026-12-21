import type { StoreApi } from "zustand/vanilla";
import type { CabnStore } from "../bridge/store.js";
import { useCabnStore } from "./useCabnStore.js";

export interface MonsterCounterProps {
	store: StoreApi<CabnStore>;
}

/**
 * Reads as a game count, not a defect count: a stranger on a portfolio page
 * read "347 bugs remain in this world" as 347 real bugs (2026-12-21 site
 * audit). Monsters are the converter's static-check findings (mostly style
 * heuristics and unresolved links), and the title says so on hover.
 */
export function monsterCounterText(remaining: number): string {
	if (remaining === 0) return "Every monster here is defeated!";
	return `${remaining} monster${remaining === 1 ? "" : "s"} roam${remaining === 1 ? "s" : ""} this world`;
}

export const MONSTER_COUNTER_TITLE =
	"Monsters are spots cabn's code checks flagged in this world's files. Fix one and save to defeat it.";

/** Bottom-left HUD readout — hidden entirely for a world with no monsters at all (e.g. notes-vault, see the M6 CHANGELOG) rather than announcing "0 monsters" for a place that was never buggy. */
export function MonsterCounter({
	store,
}: MonsterCounterProps): React.ReactElement | null {
	const monsters = useCabnStore(store, (s) => s.monsters);
	const defeatedMonsterIds = useCabnStore(store, (s) => s.defeatedMonsterIds);
	const mode = useCabnStore(store, (s) => s.mode);

	if (monsters.length === 0) return null;
	if (mode === "editor" || mode === "encounter") return null;

	const remaining = monsters.filter(
		(m) => !defeatedMonsterIds.includes(m.id),
	).length;

	return (
		<div
			className="cabn-panel cabn-hud-pill"
			title={MONSTER_COUNTER_TITLE}
			style={{
				position: "absolute",
				bottom: 16,
				left: 16,
				zIndex: 5,
				fontSize: 12,
			}}
		>
			{monsterCounterText(remaining)}
		</div>
	);
}
