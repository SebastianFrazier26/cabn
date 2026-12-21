import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import {
	MarkdownImage,
	MarkdownImagesAllowed,
} from "../src/react/MarkdownImage.js";

const render = (allowed: boolean | undefined, url: string | null) => {
	const image = createElement(MarkdownImage, {
		alt: "a logo",
		src: url ?? "./logo.png",
		url,
	});
	return renderToStaticMarkup(
		allowed === undefined
			? image
			: createElement(
					MarkdownImagesAllowed.Provider,
					{ value: allowed },
					image,
				),
	);
};

describe("MarkdownImage", () => {
	test("off by default: shows the alt text and loads nothing", () => {
		const html = render(undefined, "https://x.example/l.png");
		expect(html).not.toContain("<img");
		expect(html).toContain("[image: a logo]");
	});

	test("host opted out: alt text only", () => {
		expect(render(false, "https://x.example/l.png")).not.toContain("<img");
	});

	test("host opted in: a lazy, referrer-free, credential-free, size-capped image", () => {
		const html = render(true, "https://x.example/l.png");
		expect(html).toContain('src="https://x.example/l.png"');
		expect(html).toContain('alt="a logo"');
		expect(html).toContain('referrerPolicy="no-referrer"');
		expect(html).toContain('crossorigin="anonymous"');
		expect(html).toContain('loading="lazy"');
		expect(html).toContain("max-width:100%");
		expect(html).toContain("max-height:360px");
	});

	test("opted in but the address was refused: alt text, no request", () => {
		const html = render(true, null);
		expect(html).not.toContain("<img");
		expect(html).toContain("[image: a logo]");
	});
});
