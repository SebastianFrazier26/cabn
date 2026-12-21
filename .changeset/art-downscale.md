---
"@cabn/engine": minor
"@cabn/cli": minor
---

The large runtime sprites ship 2-4x smaller per side (decoded sprite set 90.8 MiB to 26.5 MiB, WebPs 8.7 MB to 2.3 MB). The engine sizes them from the served texture's real dimensions, so on-screen sizes are unchanged with either the new set or an older full-size one. The minimap is capped at a third of a narrow game's width, and the player position reaches the store about 10 times a second while walking, with only the minimap's player dot rerendering.
