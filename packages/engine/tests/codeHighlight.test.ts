import { readFileSync } from "node:fs";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { Text } from "@codemirror/state";
import { describe, expect, test } from "vitest";
import { PALETTE } from "../src/palette.js";
import { loadLanguage } from "../src/react/editorLanguages.js";
import {
	CodeHighlighter,
	changedRange,
	HIGHLIGHT_MAX_CHARS,
	HIGHLIGHT_MAX_LINE_CHARS,
	PARCHMENT_SYNTAX,
	type SyntaxRun,
	syntaxLayers,
} from "../src/systems/codeHighlight.js";

function contrastRatio(a: number, b: number): number {
	const lum = (hex: number) => {
		const lin = (c: number) => {
			const v = c / 255;
			return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
		};
		return (
			0.2126 * lin((hex >> 16) & 0xff) +
			0.7152 * lin((hex >> 8) & 0xff) +
			0.0722 * lin(hex & 0xff)
		);
	};
	const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
	return (hi + 0.05) / (lo + 0.05);
}

const ts = javascript({ typescript: true }).language.parser;
const doc = (s: string) => Text.of(s.split("\n"));
const roleOf = (runs: SyntaxRun[] | null, line: string, needle: string) => {
	const at = line.indexOf(needle);
	return runs?.find((r) => at >= r.from && at < r.to)?.role ?? null;
};

describe("parchment syntax colours", () => {
	test.each(Object.entries(PARCHMENT_SYNTAX))(
		"%s clears WCAG AA on parchment",
		(_role, colour) => {
			expect(contrastRatio(colour, PALETTE.parchment)).toBeGreaterThanOrEqual(
				4.5,
			);
		},
	);

	test("keywords, strings, numbers and comments get different colours", () => {
		const { keyword, string, number, comment } = PARCHMENT_SYNTAX;
		expect(new Set([keyword, string, number, comment]).size).toBe(4);
	});
});

describe("CodeHighlighter", () => {
	const source = [
		'import { a } from "./a.js";',
		"// counts things",
		"export function count(xs: number[]): number {",
		"\treturn xs.length + 42;",
		"}",
	].join("\n");

	test("colours a TypeScript file by role", () => {
		const d = doc(source);
		const h = new CodeHighlighter(ts);
		h.update(d);
		const line = (i: number) => d.line(i + 1).text;
		expect(roleOf(h.lineRuns(d, 0), line(0), "import")).toBe("keyword");
		expect(roleOf(h.lineRuns(d, 0), line(0), '"./a.js"')).toBe("string");
		expect(roleOf(h.lineRuns(d, 1), line(1), "counts")).toBe("comment");
		expect(roleOf(h.lineRuns(d, 2), line(2), "number")).toBe("type");
		expect(roleOf(h.lineRuns(d, 3), line(3), "42")).toBe("number");
	});

	test("runs cover the whole line with no gaps", () => {
		const d = doc(source);
		const h = new CodeHighlighter(ts);
		h.update(d);
		const runs = h.lineRuns(d, 2) ?? [];
		expect(runs[0]?.from).toBe(0);
		expect(runs[runs.length - 1]?.to).toBe(d.line(3).text.length);
		for (let i = 1; i < runs.length; i++)
			expect(runs[i]?.from).toBe(runs[i - 1]?.to);
	});

	test("an incremental reparse after an edit matches a fresh parse", () => {
		const before = doc(source);
		const after = doc(
			source.replace("// counts things", '/* opened\n"still comment"'),
		);
		const incremental = new CodeHighlighter(ts);
		incremental.update(before);
		expect(incremental.update(after)).toBe(true);
		const fresh = new CodeHighlighter(ts);
		fresh.update(after);
		for (let i = 0; i < after.lines; i++)
			expect(incremental.lineRuns(after, i)).toEqual(fresh.lineRuns(after, i));
		expect(
			roleOf(incremental.lineRuns(after, 2), after.line(3).text, "still"),
		).toBe("comment");
	});

	test("an unchanged document is not reparsed", () => {
		const h = new CodeHighlighter(ts);
		h.update(doc(source));
		expect(h.update(doc(source))).toBe(false);
	});

	test("python works through the same path", () => {
		const d = doc("def f(x):\n    return 'hi'  # note");
		const h = new CodeHighlighter(python().language.parser);
		h.update(d);
		const l = d.line(2).text;
		expect(roleOf(h.lineRuns(d, 1), l, "return")).toBe("keyword");
		expect(roleOf(h.lineRuns(d, 1), l, "'hi'")).toBe("string");
		expect(roleOf(h.lineRuns(d, 1), l, "# note")).toBe("comment");
	});

	test.each([
		{
			language: "rust",
			source: 'fn main() {\n    let n = 42; // count\n    println!("hi");\n}',
			expect: [
				[0, "fn", "keyword"],
				[1, "let", "keyword"],
				[1, "42", "number"],
				[1, "// count", "comment"],
				[2, '"hi"', "string"],
			],
		},
		{
			language: "go",
			source:
				'package main\n\nfunc f() int {\n\treturn 7 // seven\n}\nvar s = "x"',
			expect: [
				[0, "package", "keyword"],
				[2, "func", "keyword"],
				[3, "return", "keyword"],
				[3, "7", "number"],
				[3, "// seven", "comment"],
				[5, '"x"', "string"],
			],
		},
		{
			language: "yaml",
			source: "# settings\nname: cabn\nport: 8080\nquoted: 'yes'",
			expect: [
				[0, "# settings", "comment"],
				[2, "8080", "number"],
				[3, "'yes'", "string"],
			],
		},
		{
			language: "toml",
			source: '# build\n[package]\nname = "cabn"\nworkers = 4\nfast = true',
			expect: [
				[0, "# build", "comment"],
				[2, '"cabn"', "string"],
				[3, "4", "number"],
				[4, "true", "number"],
			],
		},
		{
			language: "shell",
			source: 'if [ -f x ]; then\n  echo "hi" # greet\nfi',
			expect: [
				[0, "if", "keyword"],
				[1, '"hi"', "string"],
				[1, "# greet", "comment"],
				[2, "fi", "keyword"],
			],
		},
	] as const)(
		"$language is coloured through its lazily loaded mode",
		async ({ language, source, expect: expected }) => {
			const lang = await loadLanguage(language);
			if (!lang) throw new Error(`no language for ${language}`);
			const d = doc(source);
			const h = new CodeHighlighter(lang.parser);
			h.update(d);
			for (const [line, needle, role] of expected) {
				const text = d.line(line + 1).text;
				expect(roleOf(h.lineRuns(d, line), text, needle), needle).toBe(role);
			}
		},
	);

	test("the legacy modes are only ever imported dynamically", () => {
		const src = readFileSync(
			new URL("../src/react/editorLanguages.ts", import.meta.url),
			"utf8",
		);
		expect(src).not.toMatch(/from\s+["']@codemirror\/legacy-modes/);
		expect(src).toMatch(/import\("@codemirror\/legacy-modes\/mode\/rust"\)/);
	});

	test("a line over the per-line cap stays plain; one under it is coloured", () => {
		const long = `const s = "${"a".repeat(HIGHLIGHT_MAX_LINE_CHARS)}";`;
		const short = `const s = "${"a".repeat(HIGHLIGHT_MAX_LINE_CHARS - 20)}";`;
		const d = doc(`${long}\n${short}`);
		const h = new CodeHighlighter(ts);
		h.update(d);
		expect(h.lineRuns(d, 0)).toBeNull();
		expect(roleOf(h.lineRuns(d, 1), short, "const")).toBe("keyword");
	});

	test("a line's runs are computed once per parse, not on every redraw", () => {
		const d = doc(source);
		const h = new CodeHighlighter(ts);
		h.update(d);
		const first = h.lineRuns(d, 2);
		expect(h.lineRuns(d, 2)).toBe(first);
		const edited = doc(source.replace("42", "43"));
		h.update(edited);
		expect(h.lineRuns(edited, 2)).not.toBe(first);
	});

	test("an oversized file stays plain", () => {
		const d = doc(`const x = 1;\n${"a".repeat(HIGHLIGHT_MAX_CHARS)}`);
		const h = new CodeHighlighter(ts);
		h.update(d);
		expect(h.lineRuns(d, 0)).toBeNull();
	});
});

describe("changedRange", () => {
	test("trims the common prefix and suffix", () => {
		expect(changedRange("abcXdef", "abcYYdef")).toEqual({
			fromA: 3,
			toA: 4,
			fromB: 3,
			toB: 5,
		});
		expect(changedRange("same", "same")).toBeNull();
	});
});

describe("syntaxLayers", () => {
	test("every layer keeps each character in its own cell", () => {
		const text = "\tif (é) 😀 x";
		const runs: SyntaxRun[] = [
			{ from: 0, to: 1, role: null },
			{ from: 1, to: 3, role: "keyword" },
			{ from: 3, to: text.length, role: null },
		];
		const layers = syntaxLayers(text, runs);
		const kw = layers.find((l) => l.role === "keyword")?.text;
		expect(kw).toBe("    if");
		const ink = layers.find((l) => l.role === null)?.text ?? "";
		expect(ink.startsWith("       (é)")).toBe(true);
		// The emoji is one grapheme cluster, so one cell: "x" sits at cell 13.
		expect([...ink.replace("😀", "E")].indexOf("x")).toBe(13);
	});

	test("a very long line with many runs is split in linear time", () => {
		// The old per-character scan over every run took ~27s on a 399k-character
		// minified line. Linear work here is well under 100ms; the bound leaves
		// room for a slow CI machine while the quadratic version takes minutes.
		const text = "ab;".repeat(70_000);
		const runs: SyntaxRun[] = [];
		for (let i = 0; i < text.length; i += 3) {
			runs.push({ from: i, to: i + 2, role: "keyword" });
			runs.push({ from: i + 2, to: i + 3, role: null });
		}
		const started = performance.now();
		const layers = syntaxLayers(text, runs);
		expect(performance.now() - started).toBeLessThan(3000);
		expect(layers.find((l) => l.role === null)?.text.length).toBe(text.length);
		expect(layers.find((l) => l.role === "keyword")?.text.slice(0, 6)).toBe(
			"ab ab ",
		);
	});

	test("drops layers that are only blanks", () => {
		expect(syntaxLayers("ab", [{ from: 0, to: 2, role: "string" }])).toEqual([
			{ role: "string", text: "ab" },
		]);
	});
});
