## Why

`sandbox_edit` and `sandbox_reload` each block on a mandatory `ctx.ui.confirm()` before mutating the sandbox. pi's default tool-execution mode runs a batch of tool calls from one assistant turn concurrently. When a model emits two or more calls into this batch that each need approval (e.g. two `sandbox_edit` calls, or `sandbox_edit` + `sandbox_reload`), pi's TUI can only render one blocking dialog at a time: the first confirm shows, but the second call's `ctx.ui.confirm()` never renders and never resolves, so that tool call — and the whole turn — hangs forever with no way to proceed short of killing the session. pi's core added a per-tool `executionMode: "sequential"` override precisely for tools that block on `ctx.ui` dialogs; our approval-gated tools never adopted it.

## What Changes

- `sandbox_edit` and `sandbox_reload` declare `executionMode: "sequential"` on their tool definitions, so any batch containing one of these calls executes one tool call at a time instead of concurrently.
- No change to approval semantics themselves (still a mandatory, non-timeout confirm per call, still hard-declined headless) — only to how multiple such calls within one turn are scheduled.

## Capabilities

### New Capabilities

<!-- none -->

### Modified Capabilities

- `docker-sandbox-tools`: `sandbox_edit` and `sandbox_reload` must force sequential execution when multiple approval-gated calls land in the same tool-call batch, so every confirm dialog is shown and answered in turn instead of racing.

## Impact

- `docker-sandbox/index.ts`: adds `executionMode: "sequential"` to the `sandbox_edit` and `sandbox_reload` tool registrations. No changes to `sandbox_view` (non-mutating, no confirm, stays concurrent-safe).
- No new dependencies; no changes to build/rebuild/relaunch mechanics or the approval/headless-decline logic itself.
