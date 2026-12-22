---
"@cabn/world-schema": minor
"@cabn/converter": minor
"@cabn/engine": minor
"@cabn/cli": minor
"@cabn/shadow-art": minor
---

Towers in the upside-down world: a world layer inside a tower recolours the castle floor and leaves the walls and windows; a hidden folder under a tower with no files of its own goes inside that tower (the layer's per-space `spaces` entries gain an optional `parent`); in the shadow realm every tower is its black-and-red self with a reddish glare (new shadow art, `WorldSkin.tower` gains `roofTint` and `glow`). Edge scenery no longer throws for a chunk past the bounds of a layer that adds no ground.
