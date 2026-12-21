---
"@cabn/engine": patch
---

Live embeds fail closed: when the engine cannot tell the host page's own origin (no window, an empty origin, a url that will not parse) it no longer frames the page and shows the static link card instead.
