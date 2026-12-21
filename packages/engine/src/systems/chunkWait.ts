export type ChunkWaitOutcome = "loaded" | "failed" | "cancelled";

export interface ChunkWaitOptions {
	/** Starts the chunk's fetch, or joins the one in flight; true once its files are in. */
	load: () => Promise<boolean>;
	/** False once the wait no longer matters: another file was opened, the world was left. */
	stillWanted: () => boolean;
	attempts?: number;
	retryDelayMs?: number;
	sleep?: (ms: number) => Promise<void>;
}

export const CHUNK_WAIT_ATTEMPTS = 3;
export const CHUNK_RETRY_DELAY_MS = 400;

const defaultSleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Opening a file whose folder's chunk has not arrived used to read "no
 * content" as a binary file. This waits for the chunk instead, retrying a
 * failed fetch with a doubling delay before giving up.
 */
export async function waitForChunk({
	load,
	stillWanted,
	attempts = CHUNK_WAIT_ATTEMPTS,
	retryDelayMs = CHUNK_RETRY_DELAY_MS,
	sleep = defaultSleep,
}: ChunkWaitOptions): Promise<ChunkWaitOutcome> {
	for (let attempt = 1; ; attempt++) {
		const loaded = await load().catch(() => false);
		if (!stillWanted()) return "cancelled";
		if (loaded) return "loaded";
		if (attempt >= attempts) return "failed";
		await sleep(retryDelayMs * 2 ** (attempt - 1));
		if (!stillWanted()) return "cancelled";
	}
}
