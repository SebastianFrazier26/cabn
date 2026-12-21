import type { SyntaxNode } from "@lezer/common";
import { parser as baseParser, GFM } from "@lezer/markdown";
import { safeHref } from "./markdownLite.js";

/**
 * Markdown -> a plain data tree for the file view's preview. The React side
 * turns it into elements, never an HTML string, so a file from any repo can
 * carry raw HTML or script and it renders as inert text. Parsing is Lezer's
 * CommonMark + GFM parser, the one the spellbook already uses for markdown.
 */
export type MdInline =
	| { kind: "text"; text: string }
	| { kind: "strong"; children: MdInline[] }
	| { kind: "em"; children: MdInline[] }
	| { kind: "del"; children: MdInline[] }
	| { kind: "code"; text: string }
	/** `href` null: the target was not an absolute http(s) URL, so it renders as plain text. */
	| { kind: "link"; href: string | null; children: MdInline[] }
	/**
	 * `src` as written; `url` the address the preview may load, null when
	 * `safeImageUrl` refuses it. Loading is still off unless the host opts in
	 * (CabnGame's `markdownImages`); otherwise the alt text is shown.
	 */
	| { kind: "image"; alt: string; src: string; url: string | null }
	| { kind: "break" };

export type MdAlign = "left" | "center" | "right" | null;

export type MdBlock =
	| { kind: "heading"; level: number; inline: MdInline[] }
	| { kind: "paragraph"; inline: MdInline[] }
	| { kind: "list"; ordered: boolean; start: number; items: MdListItem[] }
	| { kind: "quote"; blocks: MdBlock[] }
	| { kind: "code"; lang: string; text: string }
	| { kind: "rule" }
	| {
			kind: "table";
			align: MdAlign[];
			head: MdInline[][];
			rows: MdInline[][][];
	  }
	/** Raw HTML, shown as source text. */
	| { kind: "html"; text: string };

export interface MdListItem {
	/** A GFM task item's box; undefined for an ordinary item. */
	checked?: boolean;
	blocks: MdBlock[];
}

/** Bounds the React tree for a huge file; the rest is cut with a note. */
export const MD_RENDER_MAX_BLOCKS = 2000;
const MAX_DEPTH = 12;

const parser = baseParser.configure(GFM);

export interface RenderedMarkdown {
	blocks: MdBlock[];
	truncated: boolean;
}

export function renderMarkdown(source: string): RenderedMarkdown {
	const tree = parser.parse(source);
	const ctx: Ctx = {
		source,
		refs: collectRefs(tree.topNode, source),
		count: 0,
	};
	const blocks = blockChildren(tree.topNode, ctx, 0);
	return { blocks, truncated: ctx.count > MD_RENDER_MAX_BLOCKS };
}

interface Ctx {
	source: string;
	refs: Map<string, string>;
	count: number;
}

const normLabel = (label: string) =>
	label
		.replace(/^\[|\]$/g, "")
		.trim()
		.replace(/\s+/g, " ")
		.toLowerCase();

function collectRefs(top: SyntaxNode, source: string): Map<string, string> {
	const refs = new Map<string, string>();
	for (let n = top.firstChild; n; n = n.nextSibling) {
		if (n.name !== "LinkReference") continue;
		const label = n.getChild("LinkLabel");
		const url = n.getChild("URL");
		if (!label || !url) continue;
		const key = normLabel(source.slice(label.from, label.to));
		if (!refs.has(key))
			refs.set(key, unbracket(source.slice(url.from, url.to)));
	}
	return refs;
}

const unbracket = (url: string) => url.replace(/^<|>$/g, "");

function children(node: SyntaxNode): SyntaxNode[] {
	const out: SyntaxNode[] = [];
	for (let n = node.firstChild; n; n = n.nextSibling) out.push(n);
	return out;
}

function blockChildren(node: SyntaxNode, ctx: Ctx, depth: number): MdBlock[] {
	const out: MdBlock[] = [];
	for (const child of children(node)) {
		if (ctx.count > MD_RENDER_MAX_BLOCKS) break;
		const block = toBlock(child, ctx, depth);
		if (block) {
			ctx.count++;
			out.push(block);
		}
	}
	return out;
}

function toBlock(node: SyntaxNode, ctx: Ctx, depth: number): MdBlock | null {
	const { source } = ctx;
	const name = node.name;
	const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name);
	if (heading) {
		return {
			kind: "heading",
			level: Number(heading[1]),
			inline: inlineOf(node, ctx, depth),
		};
	}
	switch (name) {
		case "Paragraph":
			return { kind: "paragraph", inline: inlineOf(node, ctx, depth) };
		case "BulletList":
		case "OrderedList": {
			if (depth >= MAX_DEPTH)
				return { kind: "html", text: source.slice(node.from, node.to) };
			const items: MdListItem[] = [];
			for (const item of children(node)) {
				if (item.name !== "ListItem") continue;
				if (ctx.count > MD_RENDER_MAX_BLOCKS) break;
				ctx.count++;
				items.push(listItem(item, ctx, depth + 1));
			}
			const firstMark = node.firstChild?.getChild("ListMark");
			const start = firstMark
				? Number.parseInt(source.slice(firstMark.from, firstMark.to), 10)
				: 1;
			return {
				kind: "list",
				ordered: name === "OrderedList",
				start: Number.isFinite(start) ? start : 1,
				items,
			};
		}
		case "Blockquote":
			if (depth >= MAX_DEPTH)
				return { kind: "html", text: source.slice(node.from, node.to) };
			return { kind: "quote", blocks: blockChildren(node, ctx, depth + 1) };
		case "FencedCode": {
			const info = node.getChild("CodeInfo");
			const text = node.getChild("CodeText");
			return {
				kind: "code",
				lang: info ? source.slice(info.from, info.to).trim() : "",
				text: text
					? stripIndent(source.slice(text.from, text.to), node, source)
					: "",
			};
		}
		case "CodeBlock":
			return { kind: "code", lang: "", text: indentedCode(node, source) };
		case "HorizontalRule":
			return { kind: "rule" };
		case "HTMLBlock":
			return { kind: "html", text: source.slice(node.from, node.to) };
		case "Table":
			return table(node, ctx, depth);
		default:
			// LinkReference definitions, comments and processing instructions draw nothing.
			return null;
	}
}

function listItem(item: SyntaxNode, ctx: Ctx, depth: number): MdListItem {
	const blocks: MdBlock[] = [];
	let checked: boolean | undefined;
	for (const child of children(item)) {
		if (child.name === "ListMark") continue;
		if (ctx.count > MD_RENDER_MAX_BLOCKS) break;
		if (child.name === "Task") {
			const marker = child.getChild("TaskMarker");
			checked = marker
				? /x/i.test(ctx.source.slice(marker.from, marker.to))
				: false;
			blocks.push({
				kind: "paragraph",
				inline: inlineOf(child, ctx, depth, ["TaskMarker"]),
			});
			continue;
		}
		const block = toBlock(child, ctx, depth);
		if (block) {
			ctx.count++;
			blocks.push(block);
		}
	}
	return checked === undefined ? { blocks } : { checked, blocks };
}

function table(node: SyntaxNode, ctx: Ctx, depth: number): MdBlock {
	const rows = children(node).filter(
		(n) => n.name === "TableHeader" || n.name === "TableRow",
	);
	const cells = (row: SyntaxNode) =>
		children(row)
			.filter((n) => n.name === "TableCell")
			.map((cell) => inlineOf(cell, ctx, depth));
	const delim = node.getChild("TableDelimiter");
	const align: MdAlign[] = delim
		? ctx.source
				.slice(delim.from, delim.to)
				.replace(/^\s*\||\|\s*$/g, "")
				.split("|")
				.map((spec) => {
					const s = spec.trim();
					if (s.startsWith(":") && s.endsWith(":")) return "center";
					if (s.endsWith(":")) return "right";
					if (s.startsWith(":")) return "left";
					return null;
				})
		: [];
	const [head, ...body] = rows;
	const kept: MdInline[][][] = [];
	for (const row of body) {
		if (ctx.count > MD_RENDER_MAX_BLOCKS) break;
		ctx.count++;
		kept.push(cells(row));
	}
	return {
		kind: "table",
		align,
		head: head ? cells(head) : [],
		rows: kept,
	};
}

/** A fence's content lines lose up to the fence's own indent, per CommonMark. */
function stripIndent(text: string, fence: SyntaxNode, source: string): string {
	const lineStart = source.lastIndexOf("\n", fence.from - 1) + 1;
	const indent = fence.from - lineStart;
	if (indent === 0) return text;
	const re = new RegExp(`^ {1,${indent}}`, "gm");
	return text.replace(re, "");
}

function indentedCode(node: SyntaxNode, source: string): string {
	const lineStart = source.lastIndexOf("\n", node.from - 1) + 1;
	return source
		.slice(lineStart, node.to)
		.split("\n")
		.map((line) => line.replace(/^(?: {4}|\t)/, ""))
		.join("\n");
}

const SKIP_MARKS = new Set([
	"HeaderMark",
	"EmphasisMark",
	"CodeMark",
	"LinkMark",
	"QuoteMark",
	"ListMark",
	"StrikethroughMark",
	"TableDelimiter",
]);

const ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	copy: "©",
	mdash: "—",
	ndash: "–",
	hellip: "…",
};

function decodeEntity(raw: string): string {
	const body = raw.slice(1, -1);
	if (body.startsWith("#")) {
		const code =
			body[1] === "x" || body[1] === "X"
				? Number.parseInt(body.slice(2), 16)
				: Number.parseInt(body.slice(1), 10);
		return Number.isFinite(code) && code > 0 && code <= 0x10ffff
			? String.fromCodePoint(code)
			: "�";
	}
	return ENTITIES[body] ?? raw;
}

function inlineOf(
	node: SyntaxNode,
	ctx: Ctx,
	depth: number,
	skip: string[] = [],
): MdInline[] {
	const out: MdInline[] = [];
	const { source } = ctx;
	const pushText = (text: string) => {
		if (!text) return;
		const last = out[out.length - 1];
		if (last?.kind === "text") last.text += text;
		else out.push({ kind: "text", text });
	};
	// Inline content starts after a block's own marks (`# `, `> `), not at the node start.
	let pos = node.from;
	for (const child of children(node)) {
		if (child.from > pos) pushText(softText(source.slice(pos, child.from)));
		pos = child.to;
		if (SKIP_MARKS.has(child.name) || skip.includes(child.name)) {
			if (
				child.name === "HeaderMark" ||
				child.name === "QuoteMark" ||
				child.name === "ListMark"
			) {
				pos = skipSpace(source, pos);
			}
			continue;
		}
		const inline = toInline(child, ctx, depth + 1);
		if (inline === null) continue;
		if (inline.kind === "text") pushText(inline.text);
		else out.push(inline);
	}
	if (pos < node.to) pushText(softText(source.slice(pos, node.to)));
	trimEdges(out);
	return out;
}

const skipSpace = (source: string, pos: number) => {
	let p = pos;
	while (source[p] === " " || source[p] === "\t") p++;
	return p;
};

/** A soft line break and its indentation read as one space. */
const softText = (text: string) => text.replace(/[ \t]*\n[ \t]*/g, " ");

function trimEdges(out: MdInline[]): void {
	const first = out[0];
	if (first?.kind === "text") first.text = first.text.replace(/^\s+/, "");
	const last = out[out.length - 1];
	if (last?.kind === "text") last.text = last.text.replace(/\s+$/, "");
	if (first?.kind === "text" && first.text === "") out.shift();
	const tail = out[out.length - 1];
	if (tail?.kind === "text" && tail.text === "") out.pop();
}

function toInline(node: SyntaxNode, ctx: Ctx, depth: number): MdInline | null {
	const { source } = ctx;
	const raw = () => source.slice(node.from, node.to);
	if (depth > MAX_DEPTH) return { kind: "text", text: raw() };
	switch (node.name) {
		case "Emphasis":
			return { kind: "em", children: inlineOf(node, ctx, depth) };
		case "StrongEmphasis":
			return { kind: "strong", children: inlineOf(node, ctx, depth) };
		case "Strikethrough":
			return { kind: "del", children: inlineOf(node, ctx, depth) };
		case "InlineCode":
			return { kind: "code", text: inlineCodeText(raw()) };
		case "HardBreak":
			return { kind: "break" };
		case "Escape":
			return { kind: "text", text: raw().slice(1) };
		case "Entity":
			return { kind: "text", text: decodeEntity(raw()) };
		case "Autolink": {
			const url = node.getChild("URL");
			const href = url ? source.slice(url.from, url.to) : "";
			return {
				kind: "link",
				href: safeHref(href),
				children: [{ kind: "text", text: href }],
			};
		}
		case "URL":
			// A bare GFM autolink (www.example.com / https://...).
			return {
				kind: "link",
				href: safeHref(/^www\./i.test(raw()) ? `https://${raw()}` : raw()),
				children: [{ kind: "text", text: raw() }],
			};
		case "Link":
			return link(node, ctx, depth);
		case "Image": {
			const { text, href } = linkParts(node, ctx);
			const src = href ?? "";
			return { kind: "image", alt: text, src, url: safeImageUrl(src) };
		}
		case "HTMLTag":
		case "Comment":
		case "ProcessingInstruction":
			return { kind: "text", text: raw() };
		default:
			return { kind: "text", text: raw() };
	}
}

function inlineCodeText(raw: string): string {
	const fence = /^`+/.exec(raw)?.[0].length ?? 1;
	let text = raw.slice(fence, raw.length - fence).replace(/\n/g, " ");
	if (/^ .*[^ ].* $/.test(text)) text = text.slice(1, -1);
	return text;
}

/**
 * An image address a viewer's browser may fetch: absolute `https:` only, so
 * no `http:`, `data:`, `blob:`, relative or protocol-relative (`//host`)
 * address, which `new URL` without a base rejects. Refuses embedded
 * credentials, and literal `localhost`/IP-address hosts. That is not a
 * network boundary: local names (`https://router/`, `*.local`), public names
 * that resolve to private addresses, and redirects still get through, and
 * nothing in the page can stop them.
 */
export function safeImageUrl(raw: string): string | null {
	const trimmed = raw.trim();
	if (!/^https:/i.test(trimmed)) return null;
	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		return null;
	}
	if (url.protocol !== "https:" || url.username || url.password) return null;
	// "localhost." (or "localhost%2e") is the same host in DNS.
	const host = url.hostname.toLowerCase().replace(/\.+$/, "");
	if (
		host === "localhost" ||
		host.endsWith(".localhost") ||
		host.startsWith("[") ||
		/^[\d.]+$/.test(host)
	)
		return null;
	return url.href;
}

/** The URL a link or image points at: inline `(url)`, or a `[label]`/`[text][label]` reference. */
function linkParts(
	node: SyntaxNode,
	ctx: Ctx,
): { text: string; href: string | null } {
	const { source } = ctx;
	const marks = node.getChildren("LinkMark");
	const open = marks[0];
	const close = marks.find((m) => source.slice(m.from, m.to) === "]");
	const text = open && close ? source.slice(open.to, close.from) : "";
	const url = node.getChild("URL");
	if (url) return { text, href: unbracket(source.slice(url.from, url.to)) };
	const label = node.getChild("LinkLabel");
	const key = normLabel(label ? source.slice(label.from, label.to) : text);
	return { text, href: ctx.refs.get(key) ?? null };
}

function link(node: SyntaxNode, ctx: Ctx, depth: number): MdInline {
	const { href } = linkParts(node, ctx);
	const marks = node.getChildren("LinkMark");
	const open = marks[0];
	const close = marks.find((m) => ctx.source.slice(m.from, m.to) === "]");
	const kids: MdInline[] = [];
	if (open && close) {
		// Only the bracketed text is the link's label; the (url "title") part is not shown.
		for (const inline of inlineBetween(node, ctx, depth, open.to, close.from))
			kids.push(inline);
	}
	return {
		kind: "link",
		href: href === null ? null : safeHref(href),
		children: kids,
	};
}

function inlineBetween(
	node: SyntaxNode,
	ctx: Ctx,
	depth: number,
	from: number,
	to: number,
): MdInline[] {
	const out: MdInline[] = [];
	let pos = from;
	const push = (inline: MdInline) => {
		const last = out[out.length - 1];
		if (inline.kind === "text" && last?.kind === "text")
			last.text += inline.text;
		else out.push(inline);
	};
	for (const child of children(node)) {
		if (child.from < from || child.to > to) continue;
		if (child.from > pos)
			push({ kind: "text", text: softText(ctx.source.slice(pos, child.from)) });
		pos = child.to;
		if (SKIP_MARKS.has(child.name)) continue;
		const inline = toInline(child, ctx, depth + 1);
		if (inline) push(inline);
	}
	if (pos < to)
		push({ kind: "text", text: softText(ctx.source.slice(pos, to)) });
	return out;
}
