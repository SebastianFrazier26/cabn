import { isAllowedEmbedOrigin, isHttpsUrl } from "@cabn/world-schema";

/**
 * The runtime gate PortalEmbed (react/PortalEmbed.tsx) renders behind —
 * standalone here (not inlined into the component) so it's unit-testable
 * without mounting React, and so it's the *one* place this decision gets
 * made, independent of whatever cabn.json validation already happened at
 * convert time: by render time, `url`/`allowedEmbedOrigins` are just fields
 * off a fetched world.json, same as any other untrusted input. `active`
 * folds in here too — an inert (not-yet-approached) portal never even
 * evaluates as embeddable.
 */
export function shouldMountEmbed(
	url: string,
	allowedEmbedOrigins: readonly string[],
	active: boolean,
	pageOrigin: string | undefined = currentPageOrigin(),
): boolean {
	return (
		active &&
		isAllowedEmbedOrigin(url, allowedEmbedOrigins) &&
		!mayBePageOrigin(url, pageOrigin)
	);
}

function currentPageOrigin(): string | undefined {
	return typeof window === "undefined" ? undefined : window.location.origin;
}

/**
 * The iframe's `allow-scripts allow-same-origin` is only a sandbox when the
 * framed page is another origin; framing the page's own origin lets it
 * script its way out (reach `parent`, drop the sandbox attribute). An
 * allowlist naming the host's own origin must not make that possible.
 *
 * Fail-closed (owner ruling 2026-12-20, "refuse when unsure"): with no page
 * origin to compare against, or a url that won't parse, there is no way to
 * confirm the frame is cross-origin, so it counts as same-origin and the
 * embed is refused. An opaque page origin ("null": a sandboxed or file://
 * host) is the one known answer: no real origin can equal it.
 */
function mayBePageOrigin(url: string, pageOrigin: string | undefined): boolean {
	if (pageOrigin === undefined || pageOrigin === "") return true;
	if (pageOrigin === "null") return false;
	try {
		return new URL(url).origin === pageOrigin;
	} catch {
		return true;
	}
}

/**
 * Whether a url preview may be opened in the player's browser (clicking the
 * in-arch mini-page, the canvas title card, or the dock's button). Same bar
 * as framing it — https and on the manifest's allowlist — rather than a
 * looser "any https link": world.json is untrusted input, and the allowlist
 * is the only thing that says the bundle's author vouched for this origin.
 */
export function canOpenPortalLink(
	url: string,
	allowedEmbedOrigins: readonly string[],
): boolean {
	return isAllowedEmbedOrigin(url, allowedEmbedOrigins);
}

export type WindowOpen = (
	url: string,
	target: string,
	features: string,
) => unknown;

/** Returns whether it opened. `open` is injectable for tests; noopener,noreferrer keeps the new tab from reaching back into (or learning the url of) the game page. */
export function openPortalLink(
	url: string,
	allowedEmbedOrigins: readonly string[],
	open: WindowOpen | undefined = typeof window === "undefined"
		? undefined
		: window.open.bind(window),
): boolean {
	if (!open || !canOpenPortalLink(url, allowedEmbedOrigins)) return false;
	open(url, "_blank", "noopener,noreferrer");
	return true;
}

/** A shelf showcase link (shelf.json `links`, `heroUrl`): https only, re-checked here because shelf.json is fetched, untrusted input. Same noopener,noreferrer tab as openPortalLink. */
export function openShowcaseLink(
	url: string,
	open: WindowOpen | undefined = typeof window === "undefined"
		? undefined
		: window.open.bind(window),
): boolean {
	if (!open || !isHttpsUrl(url)) return false;
	open(url, "_blank", "noopener,noreferrer");
	return true;
}
