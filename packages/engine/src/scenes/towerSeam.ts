import {
	type Position,
	ROOT_SPACE_ID,
	type Tower,
	type TowersFile,
	type WorldLayerManifest,
	type WorldManifest,
} from "@cabn/world-schema";
import Phaser from "phaser";
import {
	assetUrl,
	CASTLE_BANNER_CLOTH_KEY,
	CASTLE_BANNER_CLOTH_PATH,
	CASTLE_BANNER_KEY,
	CASTLE_BANNER_PATH,
	CASTLE_CLOUD_NAMES,
	CASTLE_DRAGON_FRAME_COUNT,
	CASTLE_DRAGON_FRAME_HEIGHT,
	CASTLE_DRAGON_FRAME_WIDTH,
	CASTLE_DRAGON_NAMES,
	CASTLE_FLOOR_SHEET_KEY,
	CASTLE_FLOOR_SHEET_PATH,
	CASTLE_SKY_KEY,
	CASTLE_SKY_PATH,
	CASTLE_TORCH_FRAME_COUNT,
	CASTLE_TORCH_FRAME_HEIGHT,
	CASTLE_TORCH_FRAME_WIDTH,
	CASTLE_TORCH_KEY,
	CASTLE_TORCH_PATH,
	CASTLE_WALL_KEY,
	CASTLE_WALL_PATH,
	castleCloudKey,
	castleCloudPath,
	castleDragonKey,
	castleDragonPath,
	TOWER_FLAG_FRAME_COUNT,
	TOWER_FRAME_WIDTH,
	TOWER_LANDING_KEY,
	TOWER_LANDING_PATH,
	TOWER_STOREY_COUNTS,
	type TowerStoreys,
	towerBodyKey,
	towerBodyPath,
	towerFrameHeight,
	towerTintKey,
	towerTintPath,
} from "../assetPaths.js";
import type { WorldBounds } from "../render/pathBaker.js";
import { spacePositionKey } from "../systems/save.js";
import {
	breadcrumb,
	indexTowerSpaces,
	layerForSpace,
	type SpaceManifest,
	spaceManifest,
	type TowerContents,
	type TowerSpaces,
	type TowerTree,
	towerContents,
	towerStoreysFor,
	towerTree,
} from "../systems/towerSpaces.js";
import {
	DEFAULT_SKIN,
	type SkinSheet,
	type WorldSkin,
} from "../systems/worldLayer.js";
import type { MapTowerInput } from "../systems/worldMap.js";

/** Towers are landmarks: drawn at the arches' 2x, not the scatter props' 1x. */
export const TOWER_SCALE = 2;
/** The landing sits on the floor where the bonfire would; a little smaller than the tower's scale so it doesn't swallow the hub. */
export const LANDING_SCALE = 1.5;
/** The tower stands with its foot this far below the plot's centre, so its door is about where the clearing's centre is. */
const TOWER_FOOT_DROP = 40;
/** Where the door is: the walk target, and the spot the player comes back out at. */
const DOOR_ABOVE_FOOT = 24;
/** Standing this close to a door, Enter goes in. */
export const TOWER_DOOR_RADIUS = 90;
/** Standing this close to the landing, Enter or Esc goes back down. */
export const LANDING_RADIUS = 120;
/** Where the player comes out: in front of the door. */
const EXIT_STEP = 70;

const BACKDROP_SCALE = 2;
// The outdoor sky's depth (render/skyline.ts): above the ground field, which
// streams on under the band too; the player never walks up into it.
const BACKDROP_DEPTH = 5.8;
/** The sky drifts this fraction of the camera's movement (far away), plus a slow wind. */
const SKY_PARALLAX = 0.35;
const WIND_PX_PER_SEC = 6;

const FLOOR_SHEET: SkinSheet = {
	key: CASTLE_FLOOR_SHEET_KEY,
	path: CASTLE_FLOOR_SHEET_PATH,
	frameWidth: 32,
	frameHeight: 32,
	frames: 20,
};

/**
 * Inside a tower the world is a castle hall: the castle floor for both the
 * continuous field and every clearing (its kerbed edges give each clearing a
 * raised dais), no outdoor ground tint. Everything else is the default look.
 */
export const INTERIOR_SKIN: WorldSkin = {
	...DEFAULT_SKIN,
	id: "tower-interior",
	fieldTiles: FLOOR_SHEET,
	clearingTiles: FLOOR_SHEET,
};

interface TextureSpec {
	key: string;
	path: string;
	frame?: { width: number; height: number };
}

function towerTextures(interior: boolean): TextureSpec[] {
	const out: TextureSpec[] = [];
	for (const n of TOWER_STOREY_COUNTS) {
		out.push({ key: towerBodyKey(n), path: towerBodyPath(n) });
		out.push({
			key: towerTintKey(n),
			path: towerTintPath(n),
			frame: { width: TOWER_FRAME_WIDTH, height: towerFrameHeight(n) },
		});
	}
	if (!interior) return out;
	out.push(
		{ key: TOWER_LANDING_KEY, path: TOWER_LANDING_PATH },
		{ key: CASTLE_WALL_KEY, path: CASTLE_WALL_PATH },
		{ key: CASTLE_SKY_KEY, path: CASTLE_SKY_PATH },
		{
			key: CASTLE_TORCH_KEY,
			path: CASTLE_TORCH_PATH,
			frame: {
				width: CASTLE_TORCH_FRAME_WIDTH,
				height: CASTLE_TORCH_FRAME_HEIGHT,
			},
		},
		{ key: CASTLE_BANNER_KEY, path: CASTLE_BANNER_PATH },
		{ key: CASTLE_BANNER_CLOTH_KEY, path: CASTLE_BANNER_CLOTH_PATH },
		...CASTLE_CLOUD_NAMES.map((n) => ({
			key: castleCloudKey(n),
			path: castleCloudPath(n),
		})),
		...CASTLE_DRAGON_NAMES.map((n) => ({
			key: castleDragonKey(n),
			path: castleDragonPath(n),
			frame: {
				width: CASTLE_DRAGON_FRAME_WIDTH,
				height: CASTLE_DRAGON_FRAME_HEIGHT,
			},
		})),
	);
	return out;
}

const flagAnim = (n: TowerStoreys) => `tower-${n}-flag`;
const TORCH_ANIM = "castle-torch-flicker";
const dragonAnim = (name: string) => `castle-dragon-${name}-fly`;

interface Drifter {
	sprite: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite;
	speed: number;
	baseX: number;
}

/**
 * Everything tower-specific WorldScene does, behind one object (as
 * worldLayerSeam.ts does for layers): which space this restart shows, the
 * manifest it sees there, the tower and interior art, doors and the landing.
 * Absent (null) for a flat world, a world without towers.json, or while a
 * layer shows: layers draw over the flat world.json layout until they learn
 * about spaces.
 */
export class TowerSeam {
	private failed = new Set<string>();
	private contents: Map<string, TowerContents> | null = null;
	private sky: Phaser.GameObjects.TileSprite | null = null;
	private drifters: Drifter[] = [];
	private skyWidth = 0;

	private constructor(
		readonly index: TowerSpaces,
		readonly spaceId: string,
		readonly view: SpaceManifest,
		private readonly world: WorldManifest,
	) {}

	/**
	 * `requested` is the restart's target space, else the save's last one,
	 * else the root. With a layer showing, towers need the layer's per-space
	 * positions; a layer without them (computed for the flat layout) keeps
	 * the flat world.
	 */
	static create(
		world: WorldManifest,
		file: TowersFile | null | undefined,
		requested: string | undefined,
		layer?: WorldLayerManifest,
	): TowerSeam | null {
		if (!file) return null;
		if (layer && !layer.spaces) return null;
		const index = indexTowerSpaces(file);
		const spaceId =
			requested !== undefined && index.spaces.has(requested)
				? requested
				: ROOT_SPACE_ID;
		const view = spaceManifest(world, index, spaceId);
		return view ? new TowerSeam(index, spaceId, view, world) : null;
	}

	get interior(): boolean {
		return this.spaceId !== ROOT_SPACE_ID;
	}

	get positionKey(): string {
		return spacePositionKey(this.spaceId);
	}

	/** The whole world (every space), for finding a portal in another space. */
	get wholeWorld(): WorldManifest {
		return this.world;
	}

	/** The layer as this space shows it. */
	layerHere(layer: WorldLayerManifest): WorldLayerManifest {
		return layerForSpace(layer, this.view.manifest, this.spaceId) ?? layer;
	}

	parentSpace(): string | null {
		return this.index.spaces.get(this.spaceId)?.parent ?? null;
	}

	/** The towers on this page, with everything inside each, for the map. */
	mapTowers(): MapTowerInput[] {
		this.contents ??= towerContents(this.index, this.world);
		const out: MapTowerInput[] = [];
		for (const cluster of this.view.manifest.clusters) {
			const tower = this.view.plots.get(cluster.id);
			if (!tower) continue;
			const inside = this.contents.get(tower.id);
			out.push({
				id: tower.id,
				label: tower.label,
				pos: cluster.pos,
				fileCount: tower.fileCount,
				portalIds: inside?.portalIds ?? [],
				monsterIds: inside?.monsterIds ?? [],
			});
		}
		return out;
	}

	tree(): TowerTree {
		return towerTree(this.index, this.world);
	}

	/** The tower whose door is within `radius` of `pos`, if any. */
	doorNear(pos: Position, radius: number): string | null {
		for (const cluster of this.view.manifest.clusters) {
			if (!this.view.plots.has(cluster.id)) continue;
			const door = this.doorPos(cluster.pos);
			if (Math.hypot(door.x - pos.x, door.y - pos.y) <= radius)
				return cluster.id;
		}
		return null;
	}

	trail(): { id: string; label: string }[] {
		return breadcrumb(this.index, this.spaceId);
	}

	label(spaceId: string): string {
		return breadcrumb(this.index, spaceId).at(-1)?.label ?? spaceId;
	}

	/** Queues the textures this space needs that aren't loaded yet. */
	preload(load: Phaser.Loader.LoaderPlugin, has: (key: string) => boolean) {
		for (const t of towerTextures(this.interior)) {
			if (has(t.key)) continue;
			if (t.frame)
				load.spritesheet(t.key, assetUrl(t.path), {
					frameWidth: t.frame.width,
					frameHeight: t.frame.height,
				});
			else load.image(t.key, assetUrl(t.path));
		}
	}

	noteLoadError(key: string): void {
		this.failed.add(key);
	}

	/** True when every texture this space draws arrived; without them the plots fall back to fountains and the landing to the bonfire. */
	artReady(textures: Phaser.Textures.TextureManager): boolean {
		return towerTextures(this.interior).every(
			(t) => textures.exists(t.key) && !this.failed.has(t.key),
		);
	}

	/** Registers the flag, torch and dragon loops once per game. */
	registerAnims(anims: Phaser.Animations.AnimationManager): void {
		const loop = (key: string, sheet: string, frames: number, rate: number) => {
			if (anims.exists(key)) return;
			anims.create({
				key,
				frames: anims.generateFrameNumbers(sheet, {
					start: 0,
					end: frames - 1,
				}),
				frameRate: rate,
				repeat: -1,
			});
		};
		for (const n of TOWER_STOREY_COUNTS)
			loop(flagAnim(n), towerTintKey(n), TOWER_FLAG_FRAME_COUNT, 6);
		if (!this.interior) return;
		loop(TORCH_ANIM, CASTLE_TORCH_KEY, CASTLE_TORCH_FRAME_COUNT, 8);
		for (const name of CASTLE_DRAGON_NAMES)
			loop(
				dragonAnim(name),
				castleDragonKey(name),
				CASTLE_DRAGON_FRAME_COUNT,
				5,
			);
	}

	plotTower(clusterId: string): Tower | undefined {
		return this.view.plots.get(clusterId);
	}

	/** Draws a tower on its plot; returns the body, whose height the label goes under. */
	drawTower(
		scene: Phaser.Scene,
		pos: Position,
		tower: Tower,
		tint: number,
		depth: number,
	): Phaser.GameObjects.Image {
		const storeys = towerStoreysFor(tower.fileCount);
		const footY = pos.y + TOWER_FOOT_DROP;
		scene.add
			.sprite(pos.x, footY, towerTintKey(storeys), 0)
			.setOrigin(0.5, 1)
			.setScale(TOWER_SCALE)
			.setTint(tint)
			.setDepth(depth)
			.play(flagAnim(storeys));
		return scene.add
			.image(pos.x, footY, towerBodyKey(storeys))
			.setOrigin(0.5, 1)
			.setScale(TOWER_SCALE)
			.setDepth(depth + 0.001);
	}

	drawLanding(scene: Phaser.Scene, pos: Position): Phaser.GameObjects.Image {
		return scene.add
			.image(pos.x, pos.y, TOWER_LANDING_KEY)
			.setScale(LANDING_SCALE)
			.setDepth(1.5);
	}

	/** The door of the tower on this plot: where walking to it ends. */
	doorPos(plot: Position): Position {
		return { x: plot.x, y: plot.y + TOWER_FOOT_DROP - DOOR_ABOVE_FOOT };
	}

	/** Coming back out of a tower: just in front of its door. */
	exitSpot(plot: Position): Position {
		return { x: plot.x, y: plot.y + TOWER_FOOT_DROP + EXIT_STEP };
	}

	/**
	 * The hall's north wall along the top of the space: the castle sky behind
	 * (drifting with a slow parallax), clouds and dragons crossing it, the
	 * windowed wall in front, torches on every pier and a banner on every
	 * third, the banners in the tower colour.
	 */
	drawBackdrop(
		scene: Phaser.Scene,
		bounds: WorldBounds,
		bannerTint: number,
		reducedMotion: boolean,
	): void {
		const wallTex = scene.textures.get(CASTLE_WALL_KEY).getSourceImage();
		const bayW = wallTex.width * BACKDROP_SCALE;
		const wallH = wallTex.height * BACKDROP_SCALE;
		const margin = scene.scale.width;
		const left = Math.floor((bounds.minX - margin) / bayW) * bayW;
		const width = Math.ceil((bounds.maxX + margin - left) / bayW) * bayW;
		const wallTop = bounds.minY - wallH;
		this.skyWidth = width;
		// Dark masonry above the wall, so the camera's sky band never shows
		// an outdoor sky over an indoor hall.
		scene.add
			.rectangle(left, wallTop - 2000, width, 2000, 0x2a2430)
			.setOrigin(0, 0)
			.setDepth(BACKDROP_DEPTH);
		this.sky = scene.add
			.tileSprite(
				left,
				wallTop,
				width / BACKDROP_SCALE,
				wallH / BACKDROP_SCALE,
				CASTLE_SKY_KEY,
			)
			.setOrigin(0, 0)
			.setScale(BACKDROP_SCALE)
			.setDepth(BACKDROP_DEPTH + 0.1);
		const rand = new Phaser.Math.RandomDataGenerator([
			`tower-sky:${this.spaceId}`,
		]);
		const cloudCount = Math.max(3, Math.round(width / 500));
		for (let i = 0; i < cloudCount; i++) {
			const name = CASTLE_CLOUD_NAMES[i % CASTLE_CLOUD_NAMES.length] ?? "large";
			const x = left + rand.frac() * width;
			const sprite = scene.add
				.image(
					x,
					wallTop + 30 + rand.frac() * wallH * 0.35,
					castleCloudKey(name),
				)
				.setScale(BACKDROP_SCALE)
				.setDepth(BACKDROP_DEPTH + 0.2);
			this.drifters.push({ sprite, speed: 4 + rand.frac() * 6, baseX: x });
		}
		const dragonCount = Math.max(2, Math.round(width / 900));
		for (let i = 0; i < dragonCount; i++) {
			const name = CASTLE_DRAGON_NAMES[i % CASTLE_DRAGON_NAMES.length] ?? "red";
			const x = left + rand.frac() * width;
			const sprite = scene.add
				.sprite(
					x,
					wallTop + 50 + rand.frac() * wallH * 0.4,
					castleDragonKey(name),
					0,
				)
				.setScale(BACKDROP_SCALE * (0.6 + rand.frac() * 0.4))
				.setDepth(BACKDROP_DEPTH + 0.3);
			if (!reducedMotion)
				sprite.play({
					key: dragonAnim(name),
					startFrame: i % CASTLE_DRAGON_FRAME_COUNT,
				});
			this.drifters.push({ sprite, speed: 30 + rand.frac() * 25, baseX: x });
		}
		scene.add
			.tileSprite(
				left,
				wallTop,
				width / BACKDROP_SCALE,
				wallH / BACKDROP_SCALE,
				CASTLE_WALL_KEY,
			)
			.setOrigin(0, 0)
			.setScale(BACKDROP_SCALE)
			.setDepth(BACKDROP_DEPTH + 0.5);
		for (let x = left, pier = 0; x <= left + width; x += bayW, pier++) {
			const torch = scene.add
				.sprite(x, wallTop + wallH * 0.42, CASTLE_TORCH_KEY, 0)
				.setScale(BACKDROP_SCALE)
				.setDepth(BACKDROP_DEPTH + 0.6);
			if (!reducedMotion)
				torch.play({
					key: TORCH_ANIM,
					startFrame: pier % CASTLE_TORCH_FRAME_COUNT,
				});
			if (pier % 3 !== 1) continue;
			const y = wallTop + wallH * 0.62;
			scene.add
				.image(x, y, CASTLE_BANNER_CLOTH_KEY)
				.setScale(BACKDROP_SCALE)
				.setTint(bannerTint)
				.setDepth(BACKDROP_DEPTH + 0.6);
			scene.add
				.image(x, y, CASTLE_BANNER_KEY)
				.setScale(BACKDROP_SCALE)
				.setDepth(BACKDROP_DEPTH + 0.61);
		}
		if (reducedMotion) this.drifters = [];
	}

	/** Per frame: the sky's parallax and the drifting clouds and dragons. */
	update(timeMs: number, camera: Phaser.Cameras.Scene2D.Camera): void {
		if (!this.sky) return;
		const t = timeMs / 1000;
		this.sky.tilePositionX =
			(camera.scrollX * SKY_PARALLAX + t * WIND_PX_PER_SEC) / BACKDROP_SCALE;
		const left = this.sky.x;
		for (const d of this.drifters) {
			const travelled = (d.baseX - left + t * d.speed) % this.skyWidth;
			d.sprite.x = left + travelled;
		}
	}
}
