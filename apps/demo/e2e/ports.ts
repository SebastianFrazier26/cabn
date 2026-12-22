/**
 * The `cabn serve` port for this worker. A serve spec spawns its server in
 * beforeAll, once per worker, so a fixed port collides (EADDRINUSE) as soon
 * as two workers run the same spec, e.g. under --repeat-each. Each parallel
 * slot gets its own block of 100: the specs' bases (5042-5049, 5539) stay
 * distinct within a block. TEST_PARALLEL_INDEX (0..workers-1, set by
 * Playwright in every worker) rather than TEST_WORKER_INDEX, which grows each
 * time a worker is replaced after a failure.
 */
export function workerPort(base: number): number {
	const slot = Number(process.env.TEST_PARALLEL_INDEX ?? 0);
	return base + 100 * (Number.isInteger(slot) && slot >= 0 ? slot : 0);
}
