## MODIFIED Requirements

### Requirement: Mandatory approval for mutating tools
Every mutating extension tool (`sandbox_edit` and `sandbox_reload`) SHALL require explicit, non-timeout user approval via a confirm dialog before executing. There SHALL be no way to skip this approval in interactive mode. The `sandbox_view` tool is non-mutating and SHALL NOT require approval. While the confirm dialog is open, the extension SHALL emit a `herdr:blocked` event on `pi.events` so external tooling that watches this event (e.g. a terminal multiplexer's per-pane status) can report the session as blocked instead of working; this has no effect when nothing is listening.

#### Scenario: Approval prompt shown
- **WHEN** the agent invokes `sandbox_edit` or `sandbox_reload` in interactive mode
- **THEN** a confirm dialog is shown with no timeout and the action proceeds only if the user approves

#### Scenario: Approval declined
- **WHEN** the user declines the confirm dialog
- **THEN** the tool returns without performing the mutation and reports that the user declined

#### Scenario: Blocked event brackets the confirm dialog
- **WHEN** `approveMutation` is about to show the confirm dialog for `sandbox_edit` or `sandbox_reload` in interactive mode
- **THEN** it emits `pi.events.emit("herdr:blocked", { active: true, label: title })` before calling `ctx.ui.confirm()`, and emits `pi.events.emit("herdr:blocked", { active: false })` once the confirm call resolves, regardless of whether the user approved or declined

#### Scenario: Blocked event cleared even if the confirm call throws or is cancelled
- **WHEN** `ctx.ui.confirm()` throws or the tool call is cancelled while the dialog is open
- **THEN** `pi.events.emit("herdr:blocked", { active: false })` is still emitted, so the blocked state never gets stuck as active

#### Scenario: No event in headless mode
- **WHEN** `sandbox_edit` or `sandbox_reload` is invoked with `ctx.hasUI` false
- **THEN** no `herdr:blocked` event is emitted, since no confirm dialog opens on that path

#### Scenario: Emitting with no listener is harmless
- **WHEN** `pi.events.emit("herdr:blocked", …)` is called and nothing is subscribed to that event (e.g. the optional Herdr integration is not installed or not running)
- **THEN** the emit is a no-op and the approval flow behaves exactly as it does when the event is not emitted at all
