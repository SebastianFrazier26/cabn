import { z } from "zod";
import { PathKindSchema, PositionSchema } from "./shared.js";

/**
 * Towers: folder subtrees taken out of their parent's page into a space of
 * their own (docs/superpowers/specs/2026-12-22-cabn-towers.md). The converter
 * lays out every space and ships them here rather than in world.json, which
 * every engine ever shipped parses strictly. Written only when a world has at
 * least one tower: a flat world ships no towers.json.
 */
export const TOWERS_VERSION = 1;
export const TOWERS_FILENAME = "towers.json";

export const ROOT_SPACE_ID = "@root";
export const TOWER_ID_PREFIX = "@tower/";
export const LANDING_ID_PREFIX = "@landing/";

// Cluster ids are path slugs with "/" turned into "--", so they never contain
// "/"; every prefix above does, which keeps node ids clear of cluster ids.
export function towerId(path: string): string {
	return `${TOWER_ID_PREFIX}${path}`;
}

export function landingId(spaceId: string): string {
	return `${LANDING_ID_PREFIX}${spaceId}`;
}

const SpaceIdSchema = z
	.string()
	.refine((id) => id === ROOT_SPACE_ID || id.startsWith(TOWER_ID_PREFIX), {
		message: `must be "${ROOT_SPACE_ID}" or start with "${TOWER_ID_PREFIX}"`,
	});

export const SpaceClusterSchema = z.strictObject({
	id: z.string().min(1),
	pos: PositionSchema,
});

export const SpaceNodeKindSchema = z.enum(["landing", "tower"]);
export type SpaceNodeKind = z.infer<typeof SpaceNodeKindSchema>;

export const SpaceNodeSchema = z.strictObject({
	id: z.string().min(1),
	kind: SpaceNodeKindSchema,
	pos: PositionSchema,
});
export type SpaceNode = z.infer<typeof SpaceNodeSchema>;

export const SpacePathSchema = z.strictObject({
	from: z.string().min(1),
	to: z.string().min(1),
	kind: PathKindSchema,
});

export const SpaceSchema = z.strictObject({
	id: SpaceIdSchema,
	/** The folder whose contents this space shows ("." for the root); a merged chain's tail. */
	path: z.string().min(1),
	label: z.string().min(1),
	parent: SpaceIdSchema.nullable(),
	/** The cluster at the centre; null when the folder has no files of its own (its landing node is the centre then). */
	hub: z.string().min(1).nullable(),
	clusters: z.array(SpaceClusterSchema),
	nodes: z.array(SpaceNodeSchema),
	paths: z.array(SpacePathSchema),
});
export type Space = z.infer<typeof SpaceSchema>;

export const TowerSchema = z.strictObject({
	id: z.string().startsWith(TOWER_ID_PREFIX),
	/** Where the tower stands: a merged chain's head. */
	path: z.string().min(1),
	label: z.string().min(1),
	/** The space the tower's plot is in. */
	host: SpaceIdSchema,
	/** Files anywhere inside, nested towers included. */
	fileCount: z.number().int().nonnegative(),
});
export type Tower = z.infer<typeof TowerSchema>;

export const TowersFileSchema = z
	.strictObject({
		towersVersion: z.literal(TOWERS_VERSION),
		spaces: z.array(SpaceSchema).min(2),
		towers: z.array(TowerSchema).min(1),
	})
	.superRefine((file, ctx) => {
		const issue = (message: string) =>
			ctx.addIssue({ code: "custom", message });
		const [root] = file.spaces;
		if (root?.id !== ROOT_SPACE_ID || root.parent !== null)
			issue(`spaces[0] must be the root space "${ROOT_SPACE_ID}"`);
		const spaces = new Map<string, Space>();
		for (const space of file.spaces) {
			if (spaces.has(space.id)) issue(`duplicate space "${space.id}"`);
			spaces.set(space.id, space);
		}
		const clusterOwner = new Map<string, string>();
		for (const space of file.spaces) {
			if (space.id !== ROOT_SPACE_ID && !space.parent)
				issue(`space "${space.id}" has no parent`);
			if (space.parent && !spaces.has(space.parent))
				issue(`space "${space.id}" names a missing parent "${space.parent}"`);
			const ids = new Set<string>();
			for (const c of space.clusters) {
				if (ids.has(c.id)) issue(`"${c.id}" twice in space "${space.id}"`);
				ids.add(c.id);
				const owner = clusterOwner.get(c.id);
				if (owner !== undefined)
					issue(`cluster "${c.id}" is in both "${owner}" and "${space.id}"`);
				clusterOwner.set(c.id, space.id);
			}
			for (const n of space.nodes) {
				if (ids.has(n.id)) issue(`"${n.id}" twice in space "${space.id}"`);
				ids.add(n.id);
				if (n.kind === "landing" && n.id !== landingId(space.id))
					issue(`landing "${n.id}" does not belong to "${space.id}"`);
			}
			if (space.hub !== null && !space.clusters.some((c) => c.id === space.hub))
				issue(
					`space "${space.id}" hub "${space.hub}" is not one of its clusters`,
				);
			if (space.hub === null && !ids.has(landingId(space.id)))
				issue(`space "${space.id}" has neither a hub nor a landing`);
			for (const p of space.paths) {
				if (!ids.has(p.from) || !ids.has(p.to))
					issue(`path ${p.from} -> ${p.to} leaves space "${space.id}"`);
			}
		}
		const towerIds = new Set<string>();
		for (const tower of file.towers) {
			if (towerIds.has(tower.id)) issue(`duplicate tower "${tower.id}"`);
			towerIds.add(tower.id);
			const inside = spaces.get(tower.id);
			if (!inside) issue(`tower "${tower.id}" has no space`);
			else if (inside.parent !== tower.host)
				issue(
					`tower "${tower.id}" stands in "${tower.host}" but its space's parent is "${inside.parent}"`,
				);
			const host = spaces.get(tower.host);
			if (!host?.nodes.some((n) => n.id === tower.id && n.kind === "tower"))
				issue(`tower "${tower.id}" has no plot in "${tower.host}"`);
		}
		for (const space of file.spaces) {
			if (space.id !== ROOT_SPACE_ID && !towerIds.has(space.id))
				issue(`space "${space.id}" has no tower`);
			for (const n of space.nodes) {
				if (n.kind !== "tower") continue;
				if (!towerIds.has(n.id)) issue(`plot "${n.id}" names no tower`);
				else if (file.towers.find((t) => t.id === n.id)?.host !== space.id)
					issue(`plot "${n.id}" stands in "${space.id}", not its tower's host`);
			}
			const seen = new Set<string>();
			let at: Space | undefined = space;
			while (at && at.id !== ROOT_SPACE_ID) {
				if (seen.has(at.id)) break;
				seen.add(at.id);
				at = at.parent === null ? undefined : spaces.get(at.parent);
			}
			if (at?.id !== ROOT_SPACE_ID)
				issue(`space "${space.id}" does not lead back to "${ROOT_SPACE_ID}"`);
		}
	});
export type TowersFile = z.infer<typeof TowersFileSchema>;

/** Every world.json cluster in exactly one space, and no space naming a cluster the world doesn't have. */
export function towersMatchManifest(
	file: TowersFile,
	manifest: { readonly clusters: readonly { readonly id: string }[] },
): boolean {
	const placed = new Set<string>();
	for (const space of file.spaces)
		for (const c of space.clusters) placed.add(c.id);
	if (placed.size !== manifest.clusters.length) return false;
	return manifest.clusters.every((c) => placed.has(c.id));
}

/**
 * Engine-side reader, the optional-sidecar contract: never throws. Anything
 * wrong (missing, garbled, a future version, a cluster in no space) gives
 * null, which means the flat world. Strict rather than loose per field like
 * showcase.json: half a set of spaces would strand clusters.
 */
export function parseTowers(
	json: unknown,
	manifest: { readonly clusters: readonly { readonly id: string }[] },
): TowersFile | null {
	const parsed = TowersFileSchema.safeParse(json);
	if (!parsed.success) return null;
	return towersMatchManifest(parsed.data, manifest) ? parsed.data : null;
}
