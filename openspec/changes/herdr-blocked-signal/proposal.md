## Why

`sandbox_edit` and `sandbox_reload` both block on a mandatory, non-timeout `ctx.ui.confirm()` inside the shared `approveMutation()` helper. Herdr (a terminal multiplexer, when installed) shows a pi pane as "working" or "needs attention" in its sidebar based on events pi's Herdr integration reports on the shared `pi.events` bus. Nothing in this extension currently emits on that bus, so while a `sandbox_edit`/`sandbox_reload` confirm dialog sits open waiting on the user, Herdr keeps showing the pane as working instead of blocked — the user has to check every pane manually to notice a stuck approval.

## What Changes

- `approveMutation()` emits `pi.events.emit("herdr:blocked", { active: true, label: title })` immediately before calling `ctx.ui.confirm()`, and `pi.events.emit("herdr:blocked", { active: false })` in a `finally` right after, so the "blocked" window brackets exactly the dialog's open time (cleared whether approved, declined, or the call throws/cancels).
- The `!ctx.hasUI` headless early-return path is untouched — no dialog opens there, so nothing to emit.
- No new dependency on Herdr: `pi.events.emit` with no listener attached (Herdr not installed or not running) is a no-op, so this works identically with or without Herdr present.
- Removes `~/.pi/agent/extensions/herdr-needs-attention.ts`, a standalone workaround extension for this same gap, made obsolete by this change.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `docker-sandbox-tools`: the mandatory-approval requirement gains a scenario describing the `herdr:blocked` event emitted around the confirm dialog in `approveMutation()`.

## Impact

- `docker-sandbox/index.ts`: `approveMutation()` gains two `pi.events.emit("herdr:blocked", …)` calls bracketing `ctx.ui.confirm()` in a try/finally. No change to approval semantics, return values, or the headless decline path.
- `~/.pi/agent/extensions/herdr-needs-attention.ts` (outside this repo, not tracked here): deleted as an obsolete workaround for the same gap this change closes.
- No new dependencies; `pi.events` is already part of the `ExtensionAPI`/`ExtensionContext` surface this extension imports from `@earendil-works/pi-coding-agent`.
