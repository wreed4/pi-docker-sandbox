## Context

`approveMutation()` in `docker-sandbox/index.ts` is the sole call site for `ctx.ui.confirm()` in this extension, shared by `sandbox_edit` and `sandbox_reload`. It runs inside the extension's default-export closure, where `pi: ExtensionAPI` (which exposes `pi.events: EventBus`, with `emit(channel: string, data: unknown): void`) is already in scope alongside `ctx: ExtensionContext`. See proposal.md for why the gap matters.

Herdr's pi-side integration (`~/.pi/agent/extensions/herdr-agent-state.ts`, not part of this repo) already listens for `herdr:blocked` on the same shared bus and reports blocked/unblocked to Herdr; this change only needs to emit that event correctly, not build any new plumbing.

## Goals / Non-Goals

**Goals:**
- Emit `herdr:blocked` exactly around the open lifetime of the `ctx.ui.confirm()` dialog in `approveMutation()`, for both `sandbox_edit` and `sandbox_reload`.
- Guarantee the `active: false` clear always fires, including on throw/cancellation, via `try`/`finally`.
- Remove the now-redundant standalone `herdr-needs-attention.ts` workaround.

**Non-Goals:**
- No change to approval semantics, wording, headless decline behavior, or `sandbox_view` (unaffected — it never calls `confirm()`).
- No guard/feature-detection for whether Herdr or its pi integration is installed — `pi.events.emit` with no listener is defined to be a no-op, so none is needed.
- Not adding a new capability spec for "Herdr integration" generally — this is a one-line contract addition to the existing mandatory-approval requirement in `docker-sandbox-tools`.

## Decisions

- **Emit from inside `approveMutation()`, not from each tool's `execute()`.** Both `sandbox_edit` and `sandbox_reload` already funnel their only `ctx.ui.confirm()` call through this one helper, so instrumenting it once covers both call sites and keeps the emit tied 1:1 to the dialog's actual open/close, instead of duplicating try/finally blocks at each of the two call sites.
- **Use `title` (the existing `approveMutation` parameter shown in the confirm dialog, e.g. "Edit global dockerfile" or "Reload sandbox") as the event's `label`.** It's already the exact human-readable description of what's pending; no new string needs to be threaded through.
- **`try`/`finally` around `ctx.ui.confirm()` only**, not around the whole `approveMutation` body. The headless (`!ctx.hasUI`) branch returns before any dialog opens, so it must stay outside the emit/try block entirely (no blocked state to open or clear there).
- **No listener-presence check before emitting.** `EventBus.emit` is a plain synchronous fan-out to zero or more subscribers; calling it with zero subscribers is defined behavior (a no-op), so adding a guard would only add dead code.

## Risks / Trade-offs

- If a future refactor adds another `ctx.ui.confirm()` call outside `approveMutation()`, it won't get this bracketing automatically → acceptable for now since there is exactly one such call site today; worth revisiting if that changes.
- This depends on pi core's `pi.events`/`EventBus` continuing to exist with the same `emit(channel, data)` shape; no version floor is pinned in this repo already (same trade-off accepted in the sequential-approval change for `executionMode`).
