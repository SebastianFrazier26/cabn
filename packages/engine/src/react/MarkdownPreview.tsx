import { useEffect, useMemo, useRef } from "react";
import type { StoreApi } from "zustand/vanilla";
import type { CabnStore } from "../bridge/store.js";
import {
	type MdAlign,
	type MdBlock,
	type MdInline,
	renderMarkdown,
} from "../systems/markdownRender.js";
import { detectMac } from "../systems/spellbookTools.js";
import { KEYBOARD_OWNER_ATTR } from "../systems/uiFocus.js";
import { MarkdownImage, MarkdownImagesAllowed } from "./MarkdownImage.js";
import { useCabnStore } from "./useCabnStore.js";

export interface MarkdownPreviewProps {
	store: StoreApi<CabnStore>;
	/** Load `https:` images (CabnGame's `markdownImages`). Off: images show as their alt text. */
	images?: boolean;
}

/**
 * A markdown file's rendered preview over the file view, toggled with the
 * corner button or Alt+P, and back to the source page with the button or Esc.
 * Renders the buffer as it is now, unsaved edits included.
 */
export function MarkdownPreview({
	store,
	images = false,
}: MarkdownPreviewProps): React.ReactElement | null {
	const mode = useCabnStore(store, (s) => s.mode);
	const open = useCabnStore(store, (s) => s.markdownPreview);
	const buffer = useCabnStore(store, (s) => s.activeFileState);
	const prompt = useCabnStore(store, (s) => s.fileLeavePrompt);
	const markdown = useCabnStore(
		store,
		(s) =>
			s.portals.find((p) => p.id === s.activePortalId)?.kind === "markdown",
	);
	const isMac = useMemo(
		() => detectMac(typeof navigator === "undefined" ? "" : navigator.platform),
		[],
	);
	const panelRef = useRef<HTMLDivElement>(null);
	const doc = buffer?.doc;
	const rendered = useMemo(
		() => (open && doc ? renderMarkdown(doc.toString()) : null),
		[open, doc],
	);
	const visible = mode === "file" && markdown && buffer !== null;

	useEffect(() => {
		if (!(visible && open)) return;
		const previous = document.activeElement as HTMLElement | null;
		panelRef.current?.focus({ preventScroll: true });
		const onKeyDown = (event: KeyboardEvent) => {
			const toggle =
				event.code === "KeyP" &&
				event.altKey &&
				!event.ctrlKey &&
				!event.metaKey;
			if (event.key !== "Escape" && !toggle) return;
			// Capture + preventDefault, as SpyglassPanel's Esc: the file view would otherwise leave the file.
			event.preventDefault();
			event.stopPropagation();
			store.getState().setMarkdownPreview(false);
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => {
			window.removeEventListener("keydown", onKeyDown, true);
			previous?.focus?.({ preventScroll: true });
		};
	}, [visible, open, store]);

	if (!visible || prompt) return null;
	const alt = isMac ? "⌥" : "Alt+";

	if (!open) {
		return (
			<button
				type="button"
				className="cabn-btn neutral"
				data-testid="cabn-md-preview-toggle"
				onClick={() => store.getState().setMarkdownPreview(true)}
				style={{
					position: "absolute",
					top: 16,
					right: 16,
					zIndex: 6,
					padding: "6px 12px",
					pointerEvents: "auto",
				}}
			>
				Preview ({alt}P)
			</button>
		);
	}

	return (
		<div
			style={{
				position: "absolute",
				inset: 0,
				zIndex: 6,
				display: "flex",
				justifyContent: "center",
				alignItems: "stretch",
				padding: "16px 16px 104px",
				background: "rgba(20, 16, 40, 0.45)",
				pointerEvents: "auto",
			}}
		>
			<div
				ref={panelRef}
				className="cabn-panel"
				role="dialog"
				aria-label="Markdown preview"
				data-testid="cabn-md-preview"
				tabIndex={-1}
				{...{ [KEYBOARD_OWNER_ATTR]: "" }}
				style={{
					width: "min(820px, 94vw)",
					display: "flex",
					flexDirection: "column",
					outline: "none",
				}}
			>
				<div
					style={{
						display: "flex",
						alignItems: "center",
						justifyContent: "space-between",
						gap: 12,
						paddingBottom: 8,
						borderBottom: "2px solid var(--cabn-border-outer)",
					}}
				>
					<strong style={{ fontFamily: "var(--cabn-font-display)" }}>
						Preview
					</strong>
					<button
						type="button"
						className="cabn-btn neutral"
						data-testid="cabn-md-source-toggle"
						onClick={() => store.getState().setMarkdownPreview(false)}
						style={{ padding: "4px 10px" }}
					>
						Source (Esc)
					</button>
				</div>
				<div
					className="cabn-md-preview"
					style={{
						overflowY: "auto",
						padding: "8px 4px 12px",
						fontSize: 15,
						lineHeight: 1.55,
						color: "var(--cabn-text)",
					}}
				>
					<MarkdownImagesAllowed.Provider value={images}>
						{rendered?.blocks.map((block, i) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: one render of a parsed document, never reordered.
							<Block key={i} block={block} />
						))}
					</MarkdownImagesAllowed.Provider>
					{rendered?.truncated && (
						<p style={{ color: "var(--cabn-text-secondary)" }}>
							(The rest of this file is too long to preview. Switch to the
							source page to read it.)
						</p>
					)}
				</div>
			</div>
		</div>
	);
}

const SR_ONLY: React.CSSProperties = {
	position: "absolute",
	width: 1,
	height: 1,
	overflow: "hidden",
	clip: "rect(0 0 0 0)",
	whiteSpace: "nowrap",
};

const HEADING_SIZES = [26, 22, 19, 17, 15, 15];

function Block({ block }: { block: MdBlock }): React.ReactElement {
	switch (block.kind) {
		case "heading": {
			const Tag = `h${Math.min(Math.max(block.level, 1), 6)}` as "h1";
			return (
				<Tag
					style={{
						fontFamily: "var(--cabn-font-display)",
						fontSize: HEADING_SIZES[block.level - 1] ?? 15,
						margin: "16px 0 6px",
						lineHeight: 1.25,
					}}
				>
					<Inline nodes={block.inline} />
				</Tag>
			);
		}
		case "paragraph":
			return (
				<p style={{ margin: "8px 0" }}>
					<Inline nodes={block.inline} />
				</p>
			);
		case "list": {
			const items = block.items.map((item, j) => (
				<li
					// biome-ignore lint/suspicious/noArrayIndexKey: static parsed list.
					key={j}
					style={{ listStyle: item.checked === undefined ? undefined : "none" }}
				>
					{item.checked !== undefined && (
						<span style={{ marginRight: 6 }}>
							<span aria-hidden="true">{item.checked ? "☑" : "☐"}</span>
							<span className="cabn-sr-only" style={SR_ONLY}>
								{item.checked ? "done: " : "not done: "}
							</span>
						</span>
					)}
					{item.blocks.map((b, k) =>
						b.kind === "paragraph" ? (
							// biome-ignore lint/suspicious/noArrayIndexKey: static parsed list.
							<Inline key={k} nodes={b.inline} />
						) : (
							// biome-ignore lint/suspicious/noArrayIndexKey: static parsed list.
							<Block key={k} block={b} />
						),
					)}
				</li>
			));
			const style = { margin: "6px 0", paddingLeft: 24 };
			return block.ordered ? (
				<ol start={block.start} style={style}>
					{items}
				</ol>
			) : (
				<ul style={style}>{items}</ul>
			);
		}
		case "quote":
			return (
				<blockquote
					style={{
						margin: "8px 0",
						padding: "2px 12px",
						borderLeft: "4px solid var(--cabn-accent-violet)",
						background: "var(--cabn-inset-tint)",
					}}
				>
					{block.blocks.map((b, k) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: static parsed quote.
						<Block key={k} block={b} />
					))}
				</blockquote>
			);
		case "code":
		case "html":
			return (
				<pre
					data-lang={block.kind === "code" ? block.lang || undefined : "html"}
					style={{
						fontFamily: "var(--cabn-font-mono)",
						fontSize: 13,
						background: "var(--cabn-inset-tint)",
						border: "2px solid var(--cabn-border-outer)",
						padding: "8px 10px",
						margin: "8px 0",
						overflowX: "auto",
						whiteSpace: "pre",
					}}
				>
					{block.text}
				</pre>
			);
		case "rule":
			return (
				<hr
					style={{
						border: "none",
						borderTop: "2px solid var(--cabn-border-outer)",
						margin: "14px 0",
					}}
				/>
			);
		case "table":
			return (
				<div style={{ overflowX: "auto", margin: "8px 0" }}>
					<table style={{ borderCollapse: "collapse" }}>
						<thead>
							<tr>
								{block.head.map((cell, c) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: static parsed table.
									<th key={c} style={cellStyle(block.align[c], true)}>
										<Inline nodes={cell} />
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{block.rows.map((row, r) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: static parsed table.
								<tr key={r}>
									{row.map((cell, c) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: static parsed table.
										<td key={c} style={cellStyle(block.align[c], false)}>
											<Inline nodes={cell} />
										</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			);
	}
}

function cellStyle(
	align: MdAlign | undefined,
	head: boolean,
): React.CSSProperties {
	return {
		border: "2px solid var(--cabn-border-outer)",
		padding: "4px 8px",
		textAlign: align ?? "left",
		background: head ? "var(--cabn-panel-body-alt)" : undefined,
	};
}

function Inline({ nodes }: { nodes: MdInline[] }): React.ReactElement {
	return (
		<>
			{nodes.map((node, i) => {
				const key = `${node.kind}-${i}`;
				switch (node.kind) {
					case "text":
						return <span key={key}>{node.text}</span>;
					case "break":
						return <br key={key} />;
					case "code":
						return (
							<code
								key={key}
								style={{
									fontFamily: "var(--cabn-font-mono)",
									fontSize: "0.9em",
									background: "var(--cabn-inset-tint)",
									padding: "0 4px",
								}}
							>
								{node.text}
							</code>
						);
					case "strong":
						return (
							// On the pixel UI font <strong> alone was indistinguishable from body text (screenshot, 2026-12-21); a 1px shadow is the usual pixel-font faux bold.
							<strong key={key} style={{ textShadow: "1px 0 0 currentColor" }}>
								<Inline nodes={node.children} />
							</strong>
						);
					case "em":
						return (
							<em key={key}>
								<Inline nodes={node.children} />
							</em>
						);
					case "del":
						return (
							<del key={key}>
								<Inline nodes={node.children} />
							</del>
						);
					case "image":
						return (
							<MarkdownImage
								key={key}
								alt={node.alt}
								src={node.src}
								url={node.url}
							/>
						);
					case "link":
						return node.href ? (
							<a
								key={key}
								href={node.href}
								target="_blank"
								rel="noopener noreferrer"
								referrerPolicy="no-referrer"
								style={{ color: "var(--cabn-syntax-function)" }}
							>
								<Inline nodes={node.children} />
							</a>
						) : (
							<span key={key} style={{ textDecoration: "underline dotted" }}>
								<Inline nodes={node.children} />
							</span>
						);
				}
				return null;
			})}
		</>
	);
}
