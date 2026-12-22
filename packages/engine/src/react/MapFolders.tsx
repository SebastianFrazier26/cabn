import { useMemo } from "react";
import type { StoreApi } from "zustand/vanilla";
import type { CabnBus } from "../bridge/events.js";
import type { CabnStore } from "../bridge/store.js";
import type { TowerTree, TowerTreeSpace } from "../systems/towerSpaces.js";
import { useCabnStore } from "./useCabnStore.js";

interface Props {
	store: StoreApi<CabnStore>;
	bus: CabnBus;
}

const plural = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

/**
 * `cabn ▸ packages ▸ engine`: where in the world's towers this page is. The
 * towers above it are buttons that climb back out to them; the page itself
 * is plain text.
 */
export function MapBreadcrumb({
	store,
	bus,
	onTravel,
}: Props & { onTravel?: () => void }): React.ReactElement | null {
	const trail = useCabnStore(store, (s) => s.spaceTrail);
	if (!trail || trail.length === 0) return null;
	return (
		<nav aria-label="Where you are" data-testid="map-breadcrumb">
			{trail.map((crumb, i) => {
				const last = i === trail.length - 1;
				return (
					<span key={crumb.id}>
						{i > 0 && <span aria-hidden="true"> ▸ </span>}
						{last ? (
							<span aria-current="location">{crumb.label}</span>
						) : (
							<button
								type="button"
								className="cabn-btn neutral"
								style={{ padding: "1px 6px" }}
								onClick={() => {
									onTravel?.();
									bus.emit("tool:enter-space", { spaceId: crumb.id });
								}}
							>
								{crumb.label}
							</button>
						)}
					</span>
				);
			})}
		</nav>
	);
}

/**
 * Every tower and clearing in the world as a folder list (owner ruling
 * 2026-12-22, map Q6): the keyboard path to anywhere, other towers included.
 * A tower opens to its clearings and the towers inside it; the towers on the
 * way to this page start open. A clearing walks to its first file (into its
 * tower first if need be), a tower's "go in" climbs straight to its landing.
 */
export function MapFolders({
	store,
	bus,
	onTravel,
}: Props & { onTravel: () => void }): React.ReactElement | null {
	const tree = useCabnStore(store, (s) => s.towerTree);
	const trail = useCabnStore(store, (s) => s.spaceTrail);
	const here = trail?.at(-1)?.id ?? null;
	const onTrail = useMemo(() => new Set(trail?.map((c) => c.id)), [trail]);
	const children = useMemo(() => childrenOf(tree), [tree]);
	if (!tree) return null;
	const root = tree.spaces[0];
	if (!root) return null;
	const renderSpace = (space: TowerTreeSpace): React.ReactElement => (
		<li key={space.id}>
			<details open={onTrail.has(space.id)}>
				<summary data-space-id={space.id}>
					{space.label} · {plural(space.fileCount)}
					{space.id === here ? " (you are here)" : ""}
				</summary>
				<ul style={{ listStyle: "none", margin: 0, paddingLeft: 14 }}>
					{space.id !== here && (
						<li>
							<button
								type="button"
								className="cabn-btn neutral"
								data-testid="map-folder-enter"
								data-space-id={space.id}
								onClick={() => {
									onTravel();
									bus.emit("tool:enter-space", { spaceId: space.id });
								}}
							>
								{space.parent === null
									? "Back to the ground"
									: `Go into ${space.label}`}
							</button>
						</li>
					)}
					{space.clearings.map((c) =>
						c.firstPortalId === null ? null : (
							<li key={c.id}>
								<button
									type="button"
									className="cabn-btn neutral"
									data-testid="map-folder-clearing"
									data-cluster-id={c.id}
									onClick={() => {
										const portalId = c.firstPortalId;
										if (portalId === null) return;
										onTravel();
										bus.emit("tool:walk-to-portal", { portalId });
									}}
								>
									{c.label} · {plural(c.fileCount)}
								</button>
							</li>
						),
					)}
					{(children.get(space.id) ?? []).map(renderSpace)}
				</ul>
			</details>
		</li>
	);
	return (
		<section
			aria-label="Folders"
			data-testid="map-folder-tree"
			style={{ padding: "0 8px 8px" }}
		>
			<ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
				{renderSpace(root)}
			</ul>
		</section>
	);
}

function childrenOf(tree: TowerTree | null): Map<string, TowerTreeSpace[]> {
	const out = new Map<string, TowerTreeSpace[]>();
	for (const space of tree?.spaces ?? []) {
		if (space.parent === null) continue;
		const list = out.get(space.parent) ?? [];
		list.push(space);
		out.set(space.parent, list);
	}
	return out;
}
