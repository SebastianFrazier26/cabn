import { findClusterBreak, type Text } from "@codemirror/state";
import {
	type ChangedRange,
	type Parser,
	type Tree,
	TreeFragment,
} from "@lezer/common";
import { highlightTree, tags as t, tagHighlighter } from "@lezer/highlight";

export type SyntaxRole =
	| "comment"
	| "keyword"
	| "string"
	| "number"
	| "function"
	| "type"
	| "attribute"
	| "tag"
	| "meta";

/**
 * Tags to roles for the file view's parchment page. Mirrors the spellbook's
 * pixelHighlightStyle (react/editorTheme.ts) role for role, so a file reads
 * the same in both views; tags the spellbook leaves unstyled stay ink here too.
 */
const roleHighlighter = tagHighlighter([
	{
		tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
		class: "comment",
	},
	{
		tag: [
			t.keyword,
			t.controlKeyword,
			t.operatorKeyword,
			t.definitionKeyword,
			t.moduleKeyword,
			t.modifier,
			t.self,
		],
		class: "keyword",
	},
	{ tag: [t.string, t.special(t.string), t.regexp, t.escape], class: "string" },
	{ tag: [t.number, t.bool, t.null, t.atom, t.unit], class: "number" },
	{
		tag: [
			t.function(t.variableName),
			t.function(t.propertyName),
			t.propertyName,
		],
		class: "function",
	},
	{ tag: [t.typeName, t.className, t.namespace], class: "type" },
	{ tag: [t.attributeName], class: "attribute" },
	{ tag: [t.tagName, t.heading], class: "tag" },
	{ tag: [t.meta, t.processingInstruction], class: "meta" },
]);

/** A run of one line, columns in UTF-16 units of that line's text. `role` null = plain ink. */
export interface SyntaxRun {
	from: number;
	to: number;
	role: SyntaxRole | null;
}

/**
 * Past this the file view stops highlighting and draws plain ink: a full
 * parse is synchronous, and the converter can ship text files of several
 * hundred KB.
 */
export const HIGHLIGHT_MAX_CHARS = 400_000;

/**
 * Lines longer than this stay plain ink: a minified bundle is one huge line,
 * redrawn on every edit to it, and colour does not help read it anyway. Same
 * bound as the converter's generic secret scan (MAX_GENERIC_LINE_CHARS).
 */
export const HIGHLIGHT_MAX_LINE_CHARS = 2_000;

/** The span two documents differ in: common prefix and suffix trimmed, so an edit reparses only around itself. */
export function changedRange(a: string, b: string): ChangedRange | null {
	if (a === b) return null;
	const max = Math.min(a.length, b.length);
	let start = 0;
	while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++;
	let endA = a.length;
	let endB = b.length;
	while (
		endA > start &&
		endB > start &&
		a.charCodeAt(endA - 1) === b.charCodeAt(endB - 1)
	) {
		endA--;
		endB--;
	}
	return { fromA: start, toA: endA, fromB: start, toB: endB };
}

/**
 * Keeps one parse tree for the open file and answers per-line colour runs
 * from it. Edits reparse incrementally: the old tree is handed back as
 * fragments so only the edited region is parsed again.
 */
export class CodeHighlighter {
	private tree: Tree | null = null;
	private source = "";
	/** Per-line runs for the current tree; the file view asks again on every caret move. */
	private runCache = new Map<number, SyntaxRun[] | null>();

	constructor(private readonly parser: Parser) {}

	/** Returns whether the tree changed. */
	update(doc: Text): boolean {
		const text = doc.length > HIGHLIGHT_MAX_CHARS ? "" : doc.toString();
		if (this.tree && text === this.source) return false;
		let fragments: readonly TreeFragment[] | undefined;
		if (this.tree) {
			const range = changedRange(this.source, text);
			fragments = range
				? TreeFragment.applyChanges(TreeFragment.addTree(this.tree), [range])
				: TreeFragment.addTree(this.tree);
		}
		this.source = text;
		this.tree = text === "" ? null : this.parser.parse(text, fragments);
		this.runCache.clear();
		return true;
	}

	/** Colour runs covering line `index` (0-based) end to end, or null when there is nothing to colour. */
	lineRuns(doc: Text, index: number): SyntaxRun[] | null {
		if (!this.tree || index < 0 || index >= doc.lines) return null;
		const cached = this.runCache.get(index);
		if (cached !== undefined) return cached;
		const line = doc.line(index + 1);
		const runs =
			line.length > HIGHLIGHT_MAX_LINE_CHARS
				? null
				: lineRunsFromTree(this.tree, line.from, line.text);
		this.runCache.set(index, runs);
		return runs;
	}
}

export function lineRunsFromTree(
	tree: Tree,
	lineFrom: number,
	lineText: string,
): SyntaxRun[] | null {
	const lineTo = lineFrom + lineText.length;
	const roles: (SyntaxRole | null)[] = new Array(lineText.length).fill(null);
	let any = false;
	highlightTree(
		tree,
		roleHighlighter,
		(from, to, classes) => {
			const role = lastRole(classes);
			if (!role) return;
			const a = Math.max(from, lineFrom) - lineFrom;
			const b = Math.min(to, lineTo) - lineFrom;
			for (let i = a; i < b; i++) roles[i] = role;
			any = true;
		},
		lineFrom,
		lineTo,
	);
	if (!any) return null;
	const runs: SyntaxRun[] = [];
	for (let i = 0; i < roles.length; i++) {
		const role = roles[i] ?? null;
		const prev = runs[runs.length - 1];
		if (prev && prev.role === role) prev.to = i + 1;
		else runs.push({ from: i, to: i + 1, role });
	}
	return runs;
}

/** highlightTree joins every matching rule's class; the innermost node's comes last. */
function lastRole(classes: string): SyntaxRole | null {
	const parts = classes.split(" ");
	return (parts[parts.length - 1] as SyntaxRole | undefined) ?? null;
}

/**
 * Per-role colours for the parchment page (`PALETTE.parchment`, 0xefe0b3):
 * the spellbook's day syntax hues (pixelThemeTokens.ts DAY_TOKENS), each
 * darkened in lightness only until it clears WCAG AA 4.5:1 on parchment,
 * where the originals measure ~3.8:1. tests/codeHighlight.test.ts pins it.
 */
export const PARCHMENT_SYNTAX: Readonly<Record<SyntaxRole, number>> = {
	comment: 0x6a5e4c,
	keyword: 0xa54500,
	string: 0x286f30,
	number: 0x6b48cf,
	function: 0x176d72,
	type: 0xc00e5e,
	attribute: 0x795d00,
	tag: 0x286f30,
	meta: 0x795d00,
};

/** One colour's share of a line: its own characters in place, every other cell a space. */
export interface SyntaxLayer {
	role: SyntaxRole | null;
	text: string;
}

const TAB_CELLS = 4;

/**
 * Splits a line into one string per colour, each the full line's width in
 * cells, so every layer is drawn at the same x and stays on the monospace
 * grid the caret uses (caretMotion.ts displayColumn: one cell per grapheme
 * cluster, four per tab). One text object per colour, not per token, keeps a
 * line to a handful of canvases.
 */
export function syntaxLayers(
	text: string,
	runs: readonly SyntaxRun[],
): SyntaxLayer[] {
	// Runs are sorted and disjoint, and i only grows, so one pointer finds
	// each character's run: linear in the line, not characters x runs.
	let runIndex = 0;
	const roleAt = (i: number): SyntaxRole | null => {
		while (runIndex < runs.length && (runs[runIndex]?.to ?? 0) <= i) runIndex++;
		const run = runs[runIndex];
		return run && i >= run.from ? run.role : null;
	};
	const layers = new Map<SyntaxRole | null, string[]>();
	const order: (SyntaxRole | null)[] = [];
	for (const run of runs) {
		if (!layers.has(run.role)) {
			layers.set(run.role, []);
			order.push(run.role);
		}
	}
	let i = 0;
	while (i < text.length) {
		const next = findClusterBreak(text, i, true);
		const isTab = text[i] === "\t";
		const cells = isTab ? TAB_CELLS : 1;
		const glyph = isTab ? " ".repeat(TAB_CELLS) : text.slice(i, next);
		const role = roleAt(i);
		for (const [layerRole, parts] of layers) {
			parts.push(layerRole === role ? glyph : " ".repeat(cells));
		}
		i = next;
	}
	return order
		.map((role) => ({
			role,
			text: (layers.get(role) ?? []).join("").trimEnd(),
		}))
		.filter((layer) => layer.text !== "");
}
