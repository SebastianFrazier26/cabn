---
"@cabn/engine": patch
---

A quick tap of Esc, or of a run's keys (Space, N, 1/2/4, Esc), is no longer dropped. They were read with Phaser's `Keyboard.JustDown`, which a key-up in the same pass of the key queue clears, so a tap on a slow frame did nothing: Esc at a tower's landing or the world's bonfire left you where you were. They now latch on key-down like Enter (`PressLatch`), read once a frame, and a run's keys are dropped while a panel is open in front of it.
