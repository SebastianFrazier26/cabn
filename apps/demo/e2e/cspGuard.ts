import { test as base, expect } from "@playwright/test";

// Specs import `test` from here instead of @playwright/test to fail on any
// Content-Security-Policy violation on the default page. The listener goes in
// through exposeBinding so it survives navigations; the console hook catches
// what a document listener can't see (workers report there).
export interface CspViolation {
	directive: string;
	blocked: string;
	source: string;
}

declare global {
	interface Window {
		__cabnCspViolation?: (v: CspViolation) => void;
	}
}

// Specs that read pixels or device-pixel geometry stay at full resolution.
// encounter-popup, file-view-bugs and ground-stream joined 2026-12-21: the
// first full local run with CABN_E2E_LOWRES=2 failed exactly those (clicks
// on a monster or glyph land off target, the stream check reads pixels) and
// they pass at full resolution.
const FULL_RES_SPECS = [
	"caret-geometry",
	"render-sanity",
	"art-polish",
	"a11y",
	"file-caret",
	"encounter-popup",
	"file-view-bugs",
	"ground-stream",
];

export const test = base.extend<{
	cspViolations: CspViolation[];
	lowRes: undefined;
	cpuThrottle: undefined;
}>({
	// E2E_CPU_THROTTLE=N slows the page's main thread N times (CDP), so a fast
	// machine renders the few frames a second the nightly runner does and its
	// timing failures reproduce locally. Unset: no change.
	cpuThrottle: [
		async ({ page }, use) => {
			const rate = Number(process.env.E2E_CPU_THROTTLE ?? 0);
			if (rate > 1) {
				const cdp = await page.context().newCDPSession(page);
				await cdp.send("Emulation.setCPUThrottlingRate", { rate });
			}
			await use(undefined);
		},
		{ auto: true },
	],
	// CABN_E2E_LOWRES=N renders the game's WebGL buffer N times smaller per
	// axis (see src/e2eLowRes.ts) to relieve CI's software-GL fill rate.
	lowRes: [
		async ({ page }, use, testInfo) => {
			const factor = Number(process.env.CABN_E2E_LOWRES ?? 0);
			const optedOut = FULL_RES_SPECS.some((n) => testInfo.file.includes(n));
			if (factor > 1 && !optedOut) {
				await page.addInitScript((f) => {
					(
						window as unknown as { __CABN_E2E_LOWRES: number }
					).__CABN_E2E_LOWRES = f;
				}, factor);
			}
			await use(undefined);
		},
		{ auto: true },
	],
	cspViolations: [
		async ({ page }, use) => {
			const violations: CspViolation[] = [];
			await page.exposeBinding(
				"__cabnCspViolation",
				(_source, v: CspViolation) => {
					violations.push(v);
				},
			);
			await page.addInitScript(() => {
				document.addEventListener("securitypolicyviolation", (e) => {
					window.__cabnCspViolation?.({
						directive: e.effectiveDirective,
						blocked: e.blockedURI,
						source: `${e.sourceFile}:${e.lineNumber}`,
					});
				});
			});
			page.on("console", (msg) => {
				const text = msg.text();
				if (/Content Security Policy/i.test(text)) {
					violations.push({ directive: "console", blocked: text, source: "" });
				}
			});
			await use(violations);
			expect(violations, "Content-Security-Policy violations").toEqual([]);
		},
		{ auto: true },
	],
});

export { expect };
