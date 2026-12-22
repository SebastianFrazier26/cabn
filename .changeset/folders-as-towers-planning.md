---
"@cabn/world-schema": minor
"@cabn/converter": minor
---

Folders as towers, first part: the converter decides which folders become towers (every folder with subfolders and at least 30 files, single-folder chains merged, the root never) and writes the layout of every tower's space to a new optional `towers.json`. `world.json` is unchanged. cabn.json gains an optional `towers` block (`auto`, `always`, `never`, `minFiles`); `ConvertOptions.towers: "off"` writes no `towers.json`. `@cabn/world-schema` exports the `towers.json` schema and `parseTowers`, which returns null (the flat world) on anything wrong. No engine reads the file yet.
