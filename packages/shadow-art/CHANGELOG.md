# @cabn/shadow-art

## 0.3.1

### Minor Changes

- 139539e: Towers in the upside-down world: a world layer inside a tower recolours the castle floor and leaves the walls and windows; a hidden folder under a tower with no files of its own goes inside that tower (the layer's per-space `spaces` entries gain an optional `parent`); in the shadow realm every tower is its black-and-red self with a reddish glare (new shadow art, `WorldSkin.tower` gains `roofTint` and `glow`). Edge scenery no longer throws for a chunk past the bounds of a layer that adds no ground.

### Patch Changes

- b7f2292: Cosmetic world fixes: a clearing's edge is one continuous outline instead of a chain of outlined boxes (the ground edge tiles no longer shade the sides they share), and props (cottages, trees, lamps, wells) no longer stack on each other or sit across an arch, including another clearing's.

## 0.2.3

No changes in this release.

## 0.2.2

No changes in this release.

## 0.2.1

No changes in this release.

## 0.2.0

No changes in this release.

## 0.1.0

### Minor Changes

- First release: the shadow realm's art, split out of `@cabn/cli` so a default CLI install doesn't carry it. `cabn serve --owner` reads it when installed.
