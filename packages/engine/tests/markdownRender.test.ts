import { describe, expect, test } from "vitest";
import {
	MD_RENDER_MAX_BLOCKS,
	type MdBlock,
	type MdInline,
	renderMarkdown,
	safeImageUrl,
} from "../src/systems/markdownRender.js";

const blocks = (src: string) => renderMarkdown(src).blocks;
const first = (src: string) => blocks(src)[0] as MdBlock;
const inline = (src: string): MdInline[] => {
	const b = first(src);
	if (b.kind !== "paragraph")
		throw new Error(`expected a paragraph, got ${b.kind}`);
	return b.inline;
};

describe("renderMarkdown: structure", () => {
	test("headings, both styles", () => {
		expect(first("## Two words")).toEqual({
			kind: "heading",
			level: 2,
			inline: [{ kind: "text", text: "Two words" }],
		});
		expect(first("Title\n=====")).toMatchObject({ kind: "heading", level: 1 });
	});

	test("paragraph soft breaks read as spaces; emphasis, strong, strike, code", () => {
		expect(inline("a *b* **c**\n~~d~~ `e`")).toEqual([
			{ kind: "text", text: "a " },
			{ kind: "em", children: [{ kind: "text", text: "b" }] },
			{ kind: "text", text: " " },
			{ kind: "strong", children: [{ kind: "text", text: "c" }] },
			{ kind: "text", text: " " },
			{ kind: "del", children: [{ kind: "text", text: "d" }] },
			{ kind: "text", text: " " },
			{ kind: "code", text: "e" },
		]);
	});

	test("nested lists, ordered start, task items", () => {
		const list = first("3. one\n4. two\n   - nested\n");
		expect(list).toMatchObject({ kind: "list", ordered: true, start: 3 });
		if (list.kind !== "list") throw new Error();
		expect(list.items[1]?.blocks[1]).toMatchObject({
			kind: "list",
			ordered: false,
		});
		const tasks = first("- [x] done\n- [ ] todo\n");
		if (tasks.kind !== "list") throw new Error();
		expect(tasks.items.map((i) => i.checked)).toEqual([true, false]);
		expect(tasks.items[0]?.blocks[0]).toEqual({
			kind: "paragraph",
			inline: [{ kind: "text", text: "done" }],
		});
	});

	test("fenced code keeps its text and language", () => {
		expect(first("```ts\nconst x = 1;\n  y();\n```")).toEqual({
			kind: "code",
			lang: "ts",
			text: "const x = 1;\n  y();",
		});
	});

	test("blockquote, rule, table with alignment", () => {
		expect(first("> quoted\n> more")).toEqual({
			kind: "quote",
			blocks: [
				{ kind: "paragraph", inline: [{ kind: "text", text: "quoted more" }] },
			],
		});
		expect(first("---")).toEqual({ kind: "rule" });
		const t = first("| a | b |\n|:--|--:|\n| 1 | *2* |");
		expect(t).toMatchObject({ kind: "table", align: ["left", "right"] });
		if (t.kind !== "table") throw new Error();
		expect(t.head).toEqual([
			[{ kind: "text", text: "a" }],
			[{ kind: "text", text: "b" }],
		]);
		expect(t.rows[0]?.[1]).toEqual([
			{ kind: "em", children: [{ kind: "text", text: "2" }] },
		]);
	});

	test("escapes and entities", () => {
		expect(inline("\\*not em\\* &amp; &#65;")).toEqual([
			{ kind: "text", text: "*not em* & A" },
		]);
	});
});

describe("renderMarkdown: untrusted input stays inert", () => {
	test("raw HTML blocks and inline tags come back as text, never markup", () => {
		expect(first('<script>alert("x")</script>')).toEqual({
			kind: "html",
			text: '<script>alert("x")</script>',
		});
		expect(inline('hi <img src=x onerror="alert(1)"> there')).toEqual([
			{ kind: "text", text: 'hi <img src=x onerror="alert(1)"> there' },
		]);
	});

	test("only absolute http(s) links get an href", () => {
		const links = inline(
			"[a](https://ok.example/x) [b](javascript:alert(1)) [c](data:text/html,x) [d](./rel.md) [e](//evil.example)",
		).filter((n) => n.kind === "link");
		expect(links.map((l) => (l.kind === "link" ? l.href : "?"))).toEqual([
			"https://ok.example/x",
			null,
			null,
			null,
			null,
		]);
		expect(links[1]).toEqual({
			kind: "link",
			href: null,
			children: [{ kind: "text", text: "b" }],
		});
	});

	test("reference links resolve; autolinks are checked the same way", () => {
		expect(
			inline("[x][r]\n\n[r]: https://ref.example").find(
				(n) => n.kind === "link",
			),
		).toEqual({
			kind: "link",
			href: "https://ref.example/",
			children: [{ kind: "text", text: "x" }],
		});
		expect(inline("<https://auto.example>")[0]).toMatchObject({
			kind: "link",
			href: "https://auto.example/",
		});
		expect(inline("<javascript:alert(1)>")[0]).toMatchObject({
			kind: "link",
			href: null,
		});
	});

	test("images are described, not loaded as links", () => {
		expect(inline("![a logo](https://x.example/l.png)")).toEqual([
			{
				kind: "image",
				alt: "a logo",
				src: "https://x.example/l.png",
				url: "https://x.example/l.png",
			},
		]);
	});

	test("an image with a refused address keeps its source but no url", () => {
		expect(inline("![pic](./pic.png)")).toEqual([
			{ kind: "image", alt: "pic", src: "./pic.png", url: null },
		]);
	});

	test("a reference-style image goes through the same check", () => {
		const src =
			"![a][r] ![b][s]\n\n[r]: https://x.example/a.png\n[s]: http://x.example/b.png";
		const images = inline(src).filter((n) => n.kind === "image");
		expect(images.map((n) => n.kind === "image" && n.url)).toEqual([
			"https://x.example/a.png",
			null,
		]);
	});

	test("list items count against the block cap", () => {
		const r = renderMarkdown("- item\n".repeat(50_000));
		expect(r.truncated).toBe(true);
		const list = r.blocks[0];
		if (list?.kind !== "list") throw new Error("expected a list");
		expect(list.items.length).toBeLessThanOrEqual(MD_RENDER_MAX_BLOCKS + 1);
	});

	test("table rows count against the block cap", () => {
		const r = renderMarkdown(
			`| a | b |\n|---|---|\n${"| 1 | 2 |\n".repeat(50_000)}`,
		);
		expect(r.truncated).toBe(true);
		const t = r.blocks[0];
		if (t?.kind !== "table") throw new Error("expected a table");
		expect(t.rows.length).toBeLessThanOrEqual(MD_RENDER_MAX_BLOCKS + 1);
	});

	test("a short list and table are not truncated", () => {
		expect(renderMarkdown("- a\n- b\n\n| a |\n|---|\n| 1 |\n").truncated).toBe(
			false,
		);
	});

	test("a link carrying a user name or password renders as plain text", () => {
		for (const url of [
			"https://user:pw@x.example/",
			"https://user@x.example/",
		]) {
			const [node] = inline(`[login](${url})`);
			expect(node).toMatchObject({ kind: "link", href: null });
		}
		expect(inline("<https://user:pw@x.example/>")[0]).toMatchObject({
			kind: "link",
			href: null,
		});
	});

	test("a huge document is truncated rather than rendered whole", () => {
		const r = renderMarkdown("para\n\n".repeat(5000));
		expect(r.truncated).toBe(true);
		expect(r.blocks.length).toBeLessThanOrEqual(2001);
	});

	test("deep nesting does not recurse without bound", () => {
		expect(() => renderMarkdown(`${"> ".repeat(500)}deep`)).not.toThrow();
		expect(() =>
			renderMarkdown(`${"*".repeat(3000)}x${"*".repeat(3000)}`),
		).not.toThrow();
	});
});

describe("safeImageUrl", () => {
	test.each([
		"https://x.example/l.png",
		"https://img.shields.io/badge/ci-passing-green.svg",
		"HTTPS://X.example/a.png",
		"  https://x.example/padded.png  ",
	])("accepts %s", (raw) => {
		expect(safeImageUrl(raw)).toBe(new URL(raw.trim()).href);
	});

	test.each([
		["http", "http://x.example/l.png"],
		["data", "data:image/png;base64,iVBORw0KGgo="],
		["data svg", "data:image/svg+xml,<svg onload=alert(1)>"],
		["blob", "blob:https://x.example/0b2c"],
		["javascript", "javascript:alert(1)"],
		["relative", "img/l.png"],
		["root-relative", "/img/l.png"],
		["dot-relative", "./l.png"],
		["protocol-relative", "//x.example/l.png"],
		["backslash protocol-relative", "\\\\x.example/l.png"],
		["file", "file:///etc/passwd"],
		["credentials", "https://user:pass@x.example/l.png"],
		["username only", "https://user@x.example/l.png"],
		["localhost", "https://localhost/l.png"],
		["localhost subdomain", "https://a.localhost/l.png"],
		["localhost with a trailing dot", "https://localhost./l.png"],
		["localhost with an encoded trailing dot", "https://localhost%2e/l.png"],
		["localhost with two trailing dots", "https://LOCALHOST../l.png"],
		["localhost subdomain with a trailing dot", "https://a.localhost./l.png"],
		["ipv4 with a trailing dot", "https://127.0.0.1./l.png"],
		["ipv4", "https://192.168.1.1/l.png"],
		["ipv4 shorthand", "https://0x7f.1/l.png"],
		["ipv6", "https://[::1]/l.png"],
		["empty", ""],
		["https without host", "https:"],
	])("refuses %s", (_name, raw) => {
		expect(safeImageUrl(raw)).toBeNull();
	});
});
