---
"@cabn/engine": minor
---

A file opened before its folder's chunk has loaded now waits for it (retrying a failed fetch) instead of showing "binary or unreadable file". New `CabnGame`/`createCabnGame` option `history` (default `true`): `false` never requests the world's `git/meta.json`.
