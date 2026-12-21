import { createContext, useContext, useState } from "react";

/** Whether the markdown preview may load images; the host's `markdownImages` option, off by default. */
export const MarkdownImagesAllowed = createContext(false);

function ImageAlt({
	alt,
	src,
}: {
	alt: string;
	src: string;
}): React.ReactElement {
	return (
		<span
			title={src}
			data-testid="cabn-md-image-alt"
			style={{ color: "var(--cabn-text-secondary)" }}
		>
			[image: {alt || "untitled"}]
		</span>
	);
}

/**
 * Pictures come from hosts the repo's author chose, so the request carries
 * no referrer and, with `crossOrigin="anonymous"`, no cookies; a host that
 * does not answer CORS shows the alt text instead.
 */
export function MarkdownImage({
	alt,
	src,
	url,
}: {
	alt: string;
	src: string;
	url: string | null;
}): React.ReactElement {
	const allowed = useContext(MarkdownImagesAllowed);
	const [failed, setFailed] = useState(false);
	if (!allowed || !url || failed) return <ImageAlt alt={alt} src={src} />;
	return (
		<img
			src={url}
			alt={alt}
			title={alt || undefined}
			referrerPolicy="no-referrer"
			crossOrigin="anonymous"
			loading="lazy"
			decoding="async"
			data-testid="cabn-md-image"
			onError={() => setFailed(true)}
			style={{
				maxWidth: "100%",
				maxHeight: 360,
				height: "auto",
				verticalAlign: "middle",
			}}
		/>
	);
}
