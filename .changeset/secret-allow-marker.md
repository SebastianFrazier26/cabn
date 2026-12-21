---
"@cabn/converter": patch
---

A line carrying `cabn-allow-secret` (outside the key itself) no longer spawns a LeakedSecret magpie; the value is still redacted from pets and still keeps that file version out of git history.
