import {
	DEFAULT_TOWER_MIN_FILES,
	landingId,
	ROOT_SPACE_ID,
	type Space,
	TOWERS_VERSION,
	type TowersConfig,
	type TowersFile,
	TowersFileSchema,
	towerId,
	type WorldPath,
} from "@cabn/world-schema";
import { CabnConfigError } from "./cabnConfig.js";
import type { ShardGroup } from "./cluster.js";
import { computeLayout, type LayoutTreeNode } from "./layout.js";
import type { DirNode } from "./tree.js";

export interface TowerPlanOptions extends TowersConfig {
	onWarning?: (message: string) => void;
}

export interface PlannedTower {
	id: string;
	/** Where it stands: the merged chain's head. */
	path: string;
	/** Whose contents its space shows: the chain's tail. */
	contentPath: string;
	label: string;
	/** Space id the plot is in. */
	host: string;
	fileCount: number;
}

function baseName(path: string): string {
	return path.split("/").pop() ?? path;
}

/** A folder with no files of its own and one subfolder is the same node as that subfolder. */
function chainOf(node: DirNode): DirNode[] {
	const chain = [node];
	let tail = node;
	while (tail.files.length === 0 && tail.children.length === 1) {
		const [only] = tail.children;
		if (!only) break;
		tail = only;
		chain.push(tail);
	}
	return chain;
}

function subtreeSizes(root: DirNode): Map<DirNode, number> {
	const sizes = new Map<DirNode, number>();
	const visit = (node: DirNode): number => {
		let n = node.files.length;
		for (const child of node.children) n += visit(child);
		sizes.set(node, n);
		return n;
	};
	visit(root);
	return sizes;
}

/**
 * How the owner's "every folder with subfolders and at least 30 files" is
 * read; their confirmation is pending (2026-12-22). true: "has a subfolder"
 * is asked of a merged chain's tail, and a chain hanging off the root is the
 * root. false: the literal reading, asked of the folder itself, with only
 * the root exempt (a pass-through `docs` over one leaf `docs/specs` of 60
 * files then becomes a tower holding a single clearing).
 */
export const TOWER_RULE_ON_MERGED_CHAIN = true;

/**
 * The owner's rule (2026-12-22, spec Q3/Q8): after merging single-child
 * chains, a folder is a tower when its chain's tail has a subfolder and its
 * subtree holds at least `minFiles` files. The root (and a chain hanging
 * straight off it) never is. `always` forces, `never` blocks, `auto: false`
 * leaves only `always`. Pre-order, children in walk order: deterministic.
 */
export function planTowers(
	root: DirNode,
	opts: TowerPlanOptions = {},
): PlannedTower[] {
	const auto = opts.auto ?? true;
	const minFiles = opts.minFiles ?? DEFAULT_TOWER_MIN_FILES;
	const always = new Set(opts.always ?? []);
	const never = new Set(opts.never ?? []);
	const matched = new Set<string>();
	const sizes = subtreeSizes(root);
	const towers: PlannedTower[] = [];

	const visit = (node: DirNode, host: string): void => {
		const chain = chainOf(node);
		const tail = chain[chain.length - 1] ?? node;
		const chainPaths = chain.map((n) => n.path);
		for (const p of chainPaths) matched.add(p);
		const forced = chainPaths.find((p) => always.has(p));
		const blocked = chainPaths.find((p) => never.has(p));
		// Two paths along one merged chain name the same node, so this is the
		// same clash as one path in both lists (a config error there too).
		if (forced !== undefined && blocked !== undefined)
			throw new CabnConfigError(
				`towers.always "${forced}" and towers.never "${blocked}" name the same folder`,
			);
		const fileCount = sizes.get(node) ?? 0;
		const asked = TOWER_RULE_ON_MERGED_CHAIN ? tail : node;
		const qualifies =
			forced !== undefined ||
			(auto &&
				blocked === undefined &&
				asked.children.length > 0 &&
				fileCount >= minFiles);
		let inner = host;
		if (qualifies) {
			const id = towerId(node.path);
			towers.push({
				id,
				path: node.path,
				contentPath: tail.path,
				label: chain.map((n) => baseName(n.path)).join(" / "),
				host,
				fileCount,
			});
			inner = id;
		}
		for (const child of tail.children) visit(child, inner);
	};

	const rootChain = TOWER_RULE_ON_MERGED_CHAIN ? chainOf(root) : [root];
	const rootTail = rootChain[rootChain.length - 1] ?? root;
	for (const n of rootChain) {
		if (n.path !== "" && always.has(n.path))
			opts.onWarning?.(
				`cabn.json towers.always: "${n.path}" holds the whole world, so it stays the root`,
			);
		matched.add(n.path);
	}
	for (const child of rootTail.children) visit(child, ROOT_SPACE_ID);

	for (const p of [...always, ...never]) {
		if (!matched.has(p))
			opts.onWarning?.(
				`cabn.json towers: "${p}" is not a folder in this source`,
			);
	}
	return towers;
}

function within(path: string, folder: string): boolean {
	return path === folder || path.startsWith(`${folder}/`);
}

export interface LayoutSpacesOptions {
	/** The root space's label (the world's name). */
	rootLabel?: string;
	/** Same meaning as ClusterBuildOptions: they size the root clearing in every layout of it. */
	extraRootPortals?: number;
	rootMinRingRadius?: number;
}

interface SpaceLayout {
	root: LayoutTreeNode;
	edges: WorldPath[];
	clusterIds: string[];
	towerIds: string[];
	hub: string | null;
}

/**
 * Lays out the root space and every tower's space with the shared radial
 * layout. A space holds the clusters whose innermost tower it is (annexes go
 * with their main clearing); a sub-tower becomes one weight-0 plot at the end
 * of the road that led into it. With no towers the root space's tree and
 * edges are exactly buildClusters', so its positions are world.json's.
 */
export function spaceLayouts(
	towers: readonly PlannedTower[],
	rootGroup: ShardGroup,
	opts: LayoutSpacesOptions = {},
): Space[] {
	const towerByPath = new Map(towers.map((t) => [t.path, t]));
	const towerById = new Map(towers.map((t) => [t.id, t]));

	const spaceOfPath = (path: string): string => {
		if (path === "") return ROOT_SPACE_ID;
		const segments = path.split("/");
		for (let n = segments.length; n > 0; n--) {
			const t = towerByPath.get(segments.slice(0, n).join("/"));
			if (t) return t.id;
		}
		return ROOT_SPACE_ID;
	};
	// The tower standing in `space` that holds `inner` (itself, or an ancestor).
	const doorIn = (space: string, inner: string): string => {
		let id = inner;
		for (;;) {
			const t = towerById.get(id);
			if (!t)
				throw new Error(`layoutSpaces: no door into ${inner} from ${space}`);
			if (t.host === space) return t.id;
			id = t.host;
		}
	};

	const parentOf = new Map<ShardGroup, ShardGroup>();
	const allGroups: ShardGroup[] = [];
	const collect = (g: ShardGroup): void => {
		allGroups.push(g);
		for (const c of g.childGroups) {
			parentOf.set(c, g);
			collect(c);
		}
	};
	collect(rootGroup);

	const build = (space: string, folder: string | null): SpaceLayout => {
		const edges: WorldPath[] = [];
		const clusterIds: string[] = [];
		const towerIds: string[] = [];

		const plot = (fromId: string, inner: string, seen: Set<string>) => {
			const door = doorIn(space, inner);
			if (seen.has(door)) return [];
			seen.add(door);
			towerIds.push(door);
			edges.push({ from: fromId, to: door, kind: "vine" });
			return [{ id: door, weight: 0, children: [] } satisfies LayoutTreeNode];
		};

		// Edge order mirrors cluster.ts's flattenShards (trails, then each
		// child's vine before its own subtree) so the flat case matches it.
		const nodesFor = (g: ShardGroup): [LayoutTreeNode, ...LayoutTreeNode[]] => {
			clusterIds.push(g.main.id);
			for (const a of g.annexes) {
				clusterIds.push(a.id);
				edges.push({ from: g.main.id, to: a.id, kind: "trail" });
			}
			const children: LayoutTreeNode[] = [];
			const seen = new Set<string>();
			for (const child of g.childGroups) {
				const inner = spaceOfPath(child.main.path);
				if (inner === space) {
					edges.push({ from: g.main.id, to: child.main.id, kind: "vine" });
					children.push(...nodesFor(child));
				} else children.push(...plot(g.main.id, inner, seen));
			}
			return [
				{ id: g.main.id, weight: g.main.files.length, children },
				...g.annexes.map((a) => ({
					id: a.id,
					weight: a.files.length,
					children: [],
				})),
			];
		};

		const entries =
			folder === null
				? [rootGroup]
				: allGroups.filter((g) => {
						if (!within(g.main.path, folder)) return false;
						const parent = parentOf.get(g);
						return !parent || !within(parent.main.path, folder);
					});
		const hubGroup = entries.find(
			(g) =>
				(folder === null || g.main.path === folder) &&
				spaceOfPath(g.main.path) === space,
		);

		let root: LayoutTreeNode;
		if (hubGroup && entries.length === 1) {
			const [main, ...annexes] = nodesFor(hubGroup);
			main.children = [...main.children, ...annexes];
			root = main;
		} else {
			const landing = landingId(space);
			root = { id: landing, weight: 0, children: [] };
			const seen = new Set<string>();
			for (const g of entries) {
				const inner = spaceOfPath(g.main.path);
				if (inner === space) {
					edges.push({ from: landing, to: g.main.id, kind: "vine" });
					root.children.push(...nodesFor(g));
				} else root.children.push(...plot(landing, inner, seen));
			}
		}
		if (folder === null) {
			root.weight += opts.extraRootPortals ?? 0;
			if (opts.rootMinRingRadius !== undefined)
				root.minRingRadius = opts.rootMinRingRadius;
		}
		return {
			root,
			edges,
			clusterIds,
			towerIds,
			hub: hubGroup && entries.length === 1 ? hubGroup.main.id : null,
		};
	};

	const toSpace = (
		id: string,
		path: string,
		label: string,
		parent: string | null,
		layout: SpaceLayout,
	): Space => {
		const pos = computeLayout(layout.root, layout.edges);
		const at = (nodeId: string) => {
			const p = pos.get(nodeId);
			if (!p)
				throw new Error(`layoutSpaces: "${nodeId}" was not laid out in ${id}`);
			return p;
		};
		return {
			id,
			path,
			label,
			parent,
			hub: layout.hub,
			clusters: layout.clusterIds.map((c) => ({ id: c, pos: at(c) })),
			nodes: [
				...(layout.hub === null
					? [
							{
								id: landingId(id),
								kind: "landing" as const,
								pos: at(landingId(id)),
							},
						]
					: []),
				...layout.towerIds.map((t) => ({
					id: t,
					kind: "tower" as const,
					pos: at(t),
				})),
			],
			paths: layout.edges,
		};
	};

	return [
		toSpace(
			ROOT_SPACE_ID,
			".",
			opts.rootLabel ?? "root",
			null,
			build(ROOT_SPACE_ID, null),
		),
		...towers.map((t) =>
			toSpace(t.id, t.contentPath, t.label, t.host, build(t.id, t.contentPath)),
		),
	];
}

/** The validated towers.json for a plan, or null when it has no towers (a flat world ships none). */
export function layoutSpaces(
	towers: readonly PlannedTower[],
	rootGroup: ShardGroup,
	opts: LayoutSpacesOptions = {},
): TowersFile | null {
	if (towers.length === 0) return null;
	return TowersFileSchema.parse({
		towersVersion: TOWERS_VERSION,
		spaces: spaceLayouts(towers, rootGroup, opts),
		towers: towers.map((t) => ({
			id: t.id,
			path: t.path,
			label: t.label,
			host: t.host,
			fileCount: t.fileCount,
		})),
	});
}

/** planTowers then layoutSpaces: the towers.json a world ships, or null for a flat one. */
export function buildTowers(
	dirTree: DirNode,
	rootGroup: ShardGroup,
	opts: TowerPlanOptions & LayoutSpacesOptions = {},
): TowersFile | null {
	return layoutSpaces(planTowers(dirTree, opts), rootGroup, opts);
}
