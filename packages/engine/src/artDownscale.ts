/**
 * How much smaller each runtime sprite ships than its PNG source art
 * (2026-12-21, owner ruling c2-art). The soft-rendered sprites are drawn at
 * 16 source px per art cell but shown at about 2 screen px per cell, so most
 * of every texture was decoded and uploaded only to be skipped by the GPU's
 * nearest sampling. tools/asset-pipeline's runtime-webp step shrinks the PNG
 * by the factor below (alpha-weighted area average; see its downscale.ts for
 * the comparison behind that). The engine never assumes a factor: it sizes
 * each of these sprites from the served texture's real dimensions
 * (render/sourceScale.ts, or a fit to a target size), so a host still
 * serving an older full-size set draws them at the same size too.
 *
 * Policy: a factor is the largest power of two, at most 4, that leaves
 * - a Phaser texture with at least 2 texels per CSS px at its largest steady
 *   on-screen size (the canvas renders 1 px per CSS px at every device pixel
 *   ratio), and
 * - an <img> (rendered by the browser at device pixels, up to DPR 3 on
 *   phones) with at least 3 texels per CSS px.
 * Powers of two keep every strip's frame size whole. Art drawn at under
 * 4 texels per CSS px (portal arches, the guide's portrait, the tool screens,
 * scatter props, scenery, tiles) or tiny files stay at 1.
 * tests/artDownscale.test.ts checks the rule against the display sizes.
 */
export const ART_DOWNSCALE = {
	/** 384x512 drawn 48x64: 8 texels per px. */
	character: 4,
	/** The guide NPC strip, same density as the player. */
	guideNpc: 4,
	/** Pet strips, 256 px frames drawn 32 px. */
	pet: 4,
	/** The .seyn signpost, 384x512 drawn 48x64; the arch-group waymarkers' 384x512 frames drawn 42x56. */
	signpost: 4,
	/** Wizard tower and shelf cabin at 0.14: 7.1 texels per px. */
	landmark: 2,
	/** Bonfire 512 px drawn 80 px: 6.4 texels per px. */
	bonfire: 2,
	/** Monsters are fitted to a target size; at their largest (the world's boosted size, render/scale.ts worldMonsterPx, x 1.08 perspective) most species are 46-78 px from 288-576 px art, so 2. */
	monster: 2,
	/** Ghost and will-o-wisp are shown small for their art (10-11 texels per px). */
	monsterSmallDrawn: 4,
	/** Hotbar items, 928 px tall at most, shown in a 40 px slot. */
	uiIcon: 4,
	/** The wand also fills the 96 px cast backdrop: 10 texels per px. */
	uiWandIcon: 2,
	/** Spellbook toolbar icons, 384 px shown at 24 px. */
	uiToolIcon: 4,
	/** Pet portraits, 256 px shown at up to 40 px. */
	petPortrait: 2,
} as const;

const RULES: readonly (readonly [RegExp, number])[] = [
	[/^character_idle(_back)?_soft\.webp$/, ART_DOWNSCALE.character],
	[/^npc_guide_strip_soft\.webp$/, ART_DOWNSCALE.guideNpc],
	[/^pet_[a-z]+_strip_soft\.webp$/, ART_DOWNSCALE.pet],
	[/^pet_[a-z]+_portrait_soft\.webp$/, ART_DOWNSCALE.petPortrait],
	[/^prop_(seyn_sign|group_signs)_soft\.webp$/, ART_DOWNSCALE.signpost],
	[/^(wizard_tower|prop_shelf_cabin)_soft\.webp$/, ART_DOWNSCALE.landmark],
	[/^bonfire_frame\d_soft\.webp$/, ART_DOWNSCALE.bonfire],
	[
		/^(ghost|(ghost|will_o_wisp)_(idle\d|hit|defeat\d))_soft\.webp$/,
		ART_DOWNSCALE.monsterSmallDrawn,
	],
	[
		/^([a-z_]+_idle\d|[a-z_]+_hit|[a-z_]+_defeat\d)_soft\.webp$/,
		ART_DOWNSCALE.monster,
	],
	[/^ui_icon_wand_soft\.webp$/, ART_DOWNSCALE.uiWandIcon],
	[/^ui_icon_[a-z]+_soft\.webp$/, ART_DOWNSCALE.uiIcon],
	[/^ui_tool_[a-z]+_soft\.webp$/, ART_DOWNSCALE.uiToolIcon],
];

/** The factor a served sprite (by file name, e.g. "imp_idle0_soft.webp") is shrunk by; 1 for art shipped at source size. */
export function runtimeDownscale(fileName: string): number {
	for (const [pattern, factor] of RULES) {
		if (pattern.test(fileName)) return factor;
	}
	return 1;
}
