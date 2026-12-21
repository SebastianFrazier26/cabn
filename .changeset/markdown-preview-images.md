---
"@cabn/engine": minor
---

New `CabnGame` option `markdownImages` (default `false`): the markdown preview loads absolute `https:` images, lazily, without referrer or cookies. The host page must allow `img-src https:` in its CSP; see the README for the privacy trade-off.
