---
"@cabn/engine": minor
"@cabn/cli": minor
---

Runtime sprites are lossless WebP (pixel-identical to the PNG art, about 58% smaller), battle frames load after the first scene instead of in the preload, the store ignores an unchanged player position (no per-frame minimap redraw while standing still), and the monster counter reads "N monsters roam this world" instead of "N bugs remain in this world". Hosts serving their own copy of the old `.png` sprite names must switch to the `.webp` names `@cabn/cli` bundles.
