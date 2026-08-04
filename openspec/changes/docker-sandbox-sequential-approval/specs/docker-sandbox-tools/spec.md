## ADDED Requirements

### Requirement: Sequential execution for approval-gated tools
`sandbox_edit` and `sandbox_reload` SHALL declare `executionMode: "sequential"` on their tool definitions, so that any tool-call batch containing one or more calls to these tools executes one call at a time instead of concurrently. This prevents multiple mandatory `ctx.ui.confirm()` dialogs from being opened at once when a single assistant turn emits several approval-gated calls.

#### Scenario: Two sandbox_edit calls in one turn are confirmed one at a time
- **WHEN** an assistant turn emits two `sandbox_edit` calls in the same batch
- **THEN** the first call's confirm dialog is shown and resolved (approved or declined) before the second call's confirm dialog is shown, and neither call hangs waiting on a dialog that never renders

#### Scenario: sandbox_edit and sandbox_reload combined in one turn
- **WHEN** an assistant turn emits a `sandbox_edit` call and a `sandbox_reload` call in the same batch
- **THEN** the batch executes sequentially, so each tool's confirm dialog is shown and resolved in turn rather than racing

#### Scenario: sandbox_view is unaffected
- **WHEN** an assistant turn batches a `sandbox_view` call alongside other tool calls that do not include `sandbox_edit` or `sandbox_reload`
- **THEN** `sandbox_view`'s execution mode is unchanged and does not force that batch to run sequentially
