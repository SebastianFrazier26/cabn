export type RunKey = "space" | "n" | "one" | "two" | "four";

/** The store fields that mean a panel is in front of a run. */
export interface RunOverlayFlags {
	mapOpen: boolean;
	searchOpen: boolean;
	spyglassOpen: boolean;
	bagOpen: boolean;
	guideOpen: boolean;
	petPanelOpen: boolean;
	petChatOpen: boolean;
	pensievePortalId: string | null;
}

/** True while a panel owns the keyboard, so the run's keys (Space, N, 1/2/4, Esc) are dropped rather than acted on. */
export function runKeysBlocked(s: RunOverlayFlags): boolean {
	return (
		s.mapOpen ||
		s.searchOpen ||
		s.spyglassOpen ||
		s.bagOpen ||
		s.guideOpen ||
		s.petPanelOpen ||
		s.petChatOpen ||
		s.pensievePortalId !== null
	);
}
