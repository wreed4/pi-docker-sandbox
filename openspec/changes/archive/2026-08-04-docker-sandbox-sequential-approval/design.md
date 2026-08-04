## Context

`sandbox_edit` and `sandbox_reload` both call the shared `approveMutation()` helper, which awaits `ctx.ui.confirm()` with no timeout before doing anything mutating. pi's agent loop defaults tool-call batches (all tool calls emitted in one assistant message) to `executionMode: "parallel"`: it prepares each call, then executes the allowed ones concurrently. The TUI has a single blocking-dialog slot. When two calls in the same batch each try to open a confirm dialog, the first renders and the second's `ctx.ui.confirm()` promise is left pending indefinitely — it's never shown and never resolves. This is a known pi core issue (earendil-works/pi #3274), fixed generically via a per-tool `executionMode: "sequential"` override (PR #3345) that forces the *entire batch* to run one call at a time whenever any tool in it declares that mode. Several bundled examples (e.g. `question.ts`) hit and fixed the exact same symptom (#6189) by adding this field.

## Goals / Non-Goals

**Goals:**
- Guarantee that when a model batches multiple `sandbox_edit`/`sandbox_reload` calls (or mixes them with other tools) in one turn, each approval-gated call's confirm dialog is shown and resolved before the next tool call in the batch starts.
- Fix this using the mechanism pi core already provides, not a bespoke in-extension mutex.

**Non-Goals:**
- No change to what is asked for approval, how it's worded, or the headless hard-decline path.
- No change to `sandbox_view` (it never blocks on UI, so it stays safe to run concurrently with anything).
- Not attempting to fix pi core's single-dialog-slot limitation itself — only opting our tools out of concurrent scheduling.

## Decisions

- **Set `executionMode: "sequential"` on `sandbox_edit` and `sandbox_reload`.** Per pi's `ToolExecutionMode` contract, if *any* tool call in a batch targets a tool with `executionMode: "sequential"`, the whole batch executes sequentially regardless of the global default. That's exactly what's needed here: as soon as one approval-gated call is present, every call in that turn (including unrelated ones) waits its turn, so confirms never race.
  - Alternative considered: wrap `approveMutation()` in an extension-local async mutex/queue instead. Rejected — it only serializes the `confirm()` calls themselves, not the surrounding tool executions (rebuild/relaunch), so a second `sandbox_edit` could still start writing files or rebuilding while the first is mid-rebuild; and it duplicates behavior the core already ships correctly via `executionMode`.
- **Leave `sandbox_view` at the default (parallel-eligible) mode.** It never calls `ctx.ui.confirm()`, so it can't race a dialog; forcing it sequential too would just add unnecessary latency when it's batched alongside other read-only calls.

## Risks / Trade-offs

- Marking a tool `executionMode: "sequential"` serializes the *whole* batch it appears in, not just the approval-gated tools within it → acceptable: these tools already end in a rebuild/relaunch that invalidates other in-flight sandbox operations, so serializing the batch is the safer behavior anyway.
- This relies on pi core (`@earendil-works/pi-coding-agent`) actually reading and honoring `executionMode` on registered extension tools, which requires a pi version that includes PR #3345. No version floor is currently pinned in this repo; if an older pi build ignores the field, behavior is unchanged (same hang as today), not worse.

## Open Questions

- None.
