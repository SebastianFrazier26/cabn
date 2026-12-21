---
"@cabn/engine": minor
"@cabn/cli": minor
---

The large runtime sprites ship 2-4x smaller per side (decoded sprite set 90.8 MiB to 21.9 MiB, WebPs 8.7 MB to 1.7 MB) and the engine's scale constants follow, so on-screen sizes are unchanged. Serve the sprite set from the same `@cabn/cli` version as the engine; an older full-size set would draw too large. The minimap is capped at a third of a narrow game's width, and the player position reaches the store about 10 times a second while walking, with only the minimap's player dot rerendering.
