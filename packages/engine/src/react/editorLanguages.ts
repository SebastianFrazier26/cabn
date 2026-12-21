import {
	type Language,
	LanguageSupport,
	StreamLanguage,
	type StreamParser,
} from "@codemirror/language";
import type { Extension } from "@codemirror/state";

// Keyed by @cabn/converter's classify.ts `language` vocabulary (PortalFile.language),
// not by file extension — one converter-side classification, one lookup here.
// Rust, Go, YAML, TOML and shell use @codemirror/legacy-modes (one package,
// one small file per mode) instead of a Lezer package each: TOML and shell
// have no Lezer grammar, and three lang-* packages would add six. Anything
// unmapped edits as plain text.
const LOADERS: Record<string, () => Promise<LanguageSupport>> = {
	javascript: async () =>
		(await import("@codemirror/lang-javascript")).javascript({ jsx: true }),
	typescript: async () =>
		(await import("@codemirror/lang-javascript")).javascript({
			jsx: true,
			typescript: true,
		}),
	python: async () => (await import("@codemirror/lang-python")).python(),
	markdown: async () => (await import("@codemirror/lang-markdown")).markdown(),
	json: async () => (await import("@codemirror/lang-json")).json(),
	css: async () => (await import("@codemirror/lang-css")).css(),
	html: async () => (await import("@codemirror/lang-html")).html(),
	rust: async () =>
		legacy((await import("@codemirror/legacy-modes/mode/rust")).rust),
	go: async () => legacy((await import("@codemirror/legacy-modes/mode/go")).go),
	yaml: async () =>
		legacy((await import("@codemirror/legacy-modes/mode/yaml")).yaml),
	toml: async () =>
		legacy((await import("@codemirror/legacy-modes/mode/toml")).toml),
	shell: async () =>
		legacy((await import("@codemirror/legacy-modes/mode/shell")).shell),
};

function legacy<S>(mode: StreamParser<S>): LanguageSupport {
	return new LanguageSupport(StreamLanguage.define(mode));
}

/** Lazily imports and instantiates the CodeMirror language extension for a PortalFile's `language`, or `null` for an unmapped/absent language (plain-text editing, no syntax highlighting beyond the theme's defaults). */
export async function loadLanguageExtension(
	language: string | undefined,
): Promise<Extension | null> {
	const loader = language ? LOADERS[language] : undefined;
	return loader ? loader() : null;
}

/** The bare Lezer-backed language for a PortalFile's `language` — the file view parses with it to colour its parchment page. */
export async function loadLanguage(
	language: string | undefined,
): Promise<Language | null> {
	const loader = language ? LOADERS[language] : undefined;
	return loader ? (await loader()).language : null;
}
