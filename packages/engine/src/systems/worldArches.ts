import type { ArchVariant } from "./archVariant.js";
import { groupByArchVariant } from "./archVariant.js";
import { HERO_ROOT_MIN_RING_RADIUS_PX } from "./heroPortal.js";
import {
	clusterBudgetRadius,
	layoutPortalWeb,
	type PortalRingSizes,
	type PortalWeb,
	type RingPoint,
	type ThroughRoad,
} from "./portalRing.js";

export interface ArchCluster {
	id: string;
	pos: RingPoint;
	portalIds: readonly string[];
}

export interface ArchPath {
	from: string;
	to: string;
}

export interface WorldArchesInput {
	/** The root first, as in the manifest. */
	clusters: readonly ArchCluster[];
	/** Paths that end at a cluster's hub (a layer's included). */
	ringPaths: (clusterId: string) => readonly ArchPath[];
	/** Straight roads that pass a cluster without ending there. */
	throughRoads: (clusterId: string) => readonly ThroughRoad[];
	heroPortalId: string | null;
	variantOf: (portalId: string) => ArchVariant;
	sizes: PortalRingSizes;
}

export interface ClusterArches {
	/** The outer radius the converter spaced this clearing for; the web never passes it. */
	budget: number;
	web: PortalWeb;
	/** Ring portals in web order (hero excluded), parallel to web.arches. */
	portalIds: string[];
	pathAngles: number[];
	positions: Map<string, RingPoint>;
	/** A signpost per gap the web opened between arch groups, naming the group it opens. */
	groupSigns: GroupSign[];
}

export interface GroupSign {
	pos: RingPoint;
	/** The first arch of the group the sign opens. */
	portalId: string;
	/** Where on the ring the gap is, from the hub (radians, y down). */
	angle: number;
	variant: ArchVariant;
	/** Arc length the gap adds to the spacing within a group, px. */
	widthPx: number;
}

/** Every cluster's arch web, the hero arch aside. Pure: what WorldScene draws and what the layout tests measure. */
export function layoutWorldArches(
	input: WorldArchesInput,
): Map<string, ClusterArches> {
	const byId = new Map(input.clusters.map((c) => [c.id, c]));
	const root = input.clusters[0];
	const out = new Map<string, ClusterArches>();
	for (const cluster of input.clusters) {
		const pathAngles: number[] = [];
		for (const path of input.ringPaths(cluster.id)) {
			if (path.from !== cluster.id && path.to !== cluster.id) continue;
			const other = byId.get(path.from === cluster.id ? path.to : path.from);
			if (other)
				pathAngles.push(
					Math.atan2(other.pos.y - cluster.pos.y, other.pos.x - cluster.pos.x),
				);
		}
		const hero =
			cluster === root && input.heroPortalId !== null
				? input.heroPortalId
				: null;
		// Grouped by the file's own type, not its current preview, so an
		// edit or an override never reshuffles a ring the player knows.
		const portalIds = groupByArchVariant(
			hero ? cluster.portalIds.filter((id) => id !== hero) : cluster.portalIds,
			input.variantOf,
		);
		const sizes = hero
			? {
					...input.sizes,
					minRadiusPx: Math.max(
						input.sizes.minRadiusPx,
						HERO_ROOT_MIN_RING_RADIUS_PX,
					),
				}
			: input.sizes;
		const roads = input.throughRoads(cluster.id);
		// Sized for every portal the converter counted, the hero's too, so
		// the budget matches the spacing it laid out.
		const budget = clusterBudgetRadius(
			cluster.portalIds.length,
			pathAngles,
			cluster.pos,
			roads,
			sizes,
		);
		const variants = portalIds.map(input.variantOf);
		const web = layoutPortalWeb(
			portalIds.length,
			pathAngles,
			cluster.pos,
			roads,
			budget,
			sizes,
			variants,
		);
		const positions = new Map<string, RingPoint>();
		portalIds.forEach((id, i) => {
			const arch = web.arches[i];
			if (!arch) return;
			positions.set(id, {
				x: cluster.pos.x + Math.cos(arch.angle) * arch.radius,
				y: cluster.pos.y + Math.sin(arch.angle) * arch.radius,
			});
		});
		const groupSigns = web.groupGaps.map((gap) => ({
			pos: {
				x: cluster.pos.x + Math.cos(gap.angle) * gap.radius,
				y: cluster.pos.y + Math.sin(gap.angle) * gap.radius,
			},
			portalId: portalIds[gap.next] ?? "",
			angle: gap.angle,
			variant: variants[gap.next] ?? "generic",
			widthPx: gap.widthPx,
		}));
		out.set(cluster.id, {
			budget,
			web,
			portalIds,
			pathAngles,
			positions,
			groupSigns,
		});
	}
	return out;
}
