# docker-sandbox-tools

## Purpose

Defines the host-side extension tools for viewing sandbox state/config, editing config and Dockerfiles, and reloading the sandbox, including mandatory approval semantics and headless decline behavior.

## Requirements

### Requirement: Host-side config and Dockerfile tools
The extension SHALL provide three host-side tools (`sandbox_view`, `sandbox_edit`, `sandbox_reload`) that run on the host (never in the container) to inspect and change the global and project Dockerfile and yaml config and to apply those changes. These tools SHALL NOT be routed through `docker exec`. The tools SHALL NOT expose the on-disk host paths or literal config filenames of these files in their output, descriptions, or guidelines; they SHALL refer to them conceptually by scope (global/project) and kind (Dockerfile/yaml config). `sandbox_view` SHALL additionally report the current enabled/disabled toggle state alongside the other runtime state, and SHALL report the resolved `build_contexts` (name and host path per entry) as its own labeled section alongside `Mounts:` and `Env (names):`, since a declared build context is host filesystem exposure and must not be a silent surface. The tools' own descriptions and/or prompt guidelines (not README.md alone) SHALL document the yaml config's key syntax — `mounts` (`"host:container[:ro|rw]"`), `env` (bare `"NAME"` passthrough or literal `"NAME=value"`), and `build_contexts` (`"name:/absolute/host/path"`) — so an agent can construct a correct entry for any of these keys without needing to read the project's README or reverse-engineer the format from an existing file.

#### Scenario: View returns all information in one call
- **WHEN** the agent invokes `sandbox_view`
- **THEN** the tool returns, without approval, the current runtime state (container, image, user, project-trusted status, mounts, build contexts, and env names) together with the current contents of the global and project Dockerfile and yaml config, labeled by scope and kind without disclosing on-disk paths, clearly marking any file that does not exist

#### Scenario: View reports toggle state
- **WHEN** the agent invokes `sandbox_view`
- **THEN** the returned runtime state includes whether the sandbox is currently enabled or disabled

#### Scenario: View reports declared build contexts
- **WHEN** the agent invokes `sandbox_view` and the resolved config has one or more `build_contexts` entries
- **THEN** the runtime state includes a `Build contexts:` section listing each entry's name and host path

#### Scenario: View reports no build contexts cleanly
- **WHEN** the agent invokes `sandbox_view` and the resolved config has no `build_contexts` entries
- **THEN** the runtime state's `Build contexts:` section indicates none are declared, rather than being omitted silently

#### Scenario: Yaml schema is self-documented in tool-facing text
- **WHEN** an agent inspects `sandbox_edit`'s tool schema (description and/or parameter descriptions) or reads `sandbox_view`'s prompt guidelines, without having read any external documentation
- **THEN** it can determine the correct string syntax for `mounts`, `env`, and `build_contexts` entries from that text alone

#### Scenario: Edit a Dockerfile triggers rebuild and relaunch
- **WHEN** a `sandbox_edit` with `file` = `dockerfile` (for either `scope`) is approved
- **THEN** the extension writes the target Dockerfile, rebuilds the affected image, and relaunches the session container

#### Scenario: Edit yaml config triggers relaunch only
- **WHEN** a `sandbox_edit` with `file` = `yaml` (for either `scope`) is approved
- **THEN** the extension writes the target yaml config and relaunches the session container without rebuilding the image

#### Scenario: Reload force-rebuilds and relaunches
- **WHEN** the agent invokes `sandbox_reload` and it is approved
- **THEN** the extension rebuilds the base image, additionally rebuilds the project image when a project Dockerfile exists, and then relaunches the session container

### Requirement: Edit reports a diff of the change
When a `sandbox_edit` is invoked in interactive mode (`ctx.hasUI`), the tool SHALL compute a context-trimmed line-level diff between the previous contents (empty if the file did not exist) and the new contents *before* requesting user approval, using the same diff format pi's built-in `edit` tool uses (changed lines plus a small number of surrounding context lines, with the rest of any unchanged file collapsed rather than printed in full), and SHALL emit that diff via the tool's own live output update (the same `content`/`details` channel used for its final result) before the approval confirmation dialog is shown, so the diff renders in the tool's normal (scrollable) output area rather than inside the confirm dialog body. The confirm dialog body itself stays a short question and does not contain the diff. When the edit is approved and applied, the tool SHALL also include the same diff in its result, so the change is visible both before the approval decision and in the durable record. The diff SHALL be included on both the success result and any result where the write succeeded but the subsequent relaunch or rebuild failed. In headless mode (no UI), no diff is computed or shown before the hard-decline.

#### Scenario: Diff shown in the tool output before the file is written
- **WHEN** a `sandbox_edit` is invoked in interactive mode
- **THEN** the tool's output area shows a context-trimmed line-level diff of the pending change before the confirm dialog is answered, the confirm dialog body itself contains only a short question (no diff text), and the target file is not written until the user approves that dialog

#### Scenario: Diff omits unchanged lines far from any change
- **WHEN** a `sandbox_edit` changes only a small portion of a much larger file
- **THEN** the diff shown (both in the pre-approval tool output and the result) includes only a few lines of unchanged context immediately before and after each change, with the remaining unchanged lines collapsed rather than printed

#### Scenario: Successful edit shows a diff
- **WHEN** a `sandbox_edit` is approved and the file is written and the relaunch/rebuild succeeds
- **THEN** the tool result includes a line-level diff of the changed contents (added and removed lines)

#### Scenario: Edit of a previously non-existent file shows additions
- **WHEN** a `sandbox_edit` writes a file that did not previously exist
- **THEN** the diff presented in both the pre-approval tool output and the result shows the new contents as added lines (with no context to trim, since there is no previous content)

#### Scenario: Relaunch failure still shows the diff
- **WHEN** a `sandbox_edit` writes the file successfully but the subsequent relaunch or rebuild fails
- **THEN** the tool returns an error result that still includes the diff of what was written

#### Scenario: Declined edit never writes the file
- **WHEN** the user is shown the diff in the tool output and declines the confirm dialog
- **THEN** the tool returns without writing the file, and no diff appears in a result other than the decline message

#### Scenario: Headless mode never computes a diff
- **WHEN** a `sandbox_edit` is invoked in headless mode (no UI)
- **THEN** the tool hard-declines without reading the previous file contents, computing a diff, emitting an `onUpdate`, or writing the file

### Requirement: Edit tool-call title identifies scope and file
`sandbox_edit`'s tool-call title in the transcript SHALL identify the `scope` and `file` arguments it was called with (e.g. "sandbox_edit global dockerfile"), for both the pending call and the completed (or declined) result, instead of showing only the bare tool name. This applies to the title only; the diff/result text rendering is unaffected by this requirement.

#### Scenario: Title distinguishes global from project edits
- **WHEN** a `sandbox_edit` is called with `scope: "global"` and, separately, another `sandbox_edit` is called with `scope: "project"`
- **THEN** the tool-call title shown for each identifies its own scope and file, so the two calls are visually distinguishable from the title alone, without reading the text below it

#### Scenario: Title still renders if scope or file is missing or malformed
- **WHEN** the tool-call title is rendered while arguments are incomplete (e.g. mid-stream) or in any other case where `scope`/`file` cannot be read as strings
- **THEN** the title still renders (using a placeholder such as "?" for the missing part) rather than throwing or blocking the rest of the tool-call display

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

### Requirement: Headless decline
In headless modes (print/JSON, i.e. `ctx.hasUI` is false), the mutating extension tools (`sandbox_edit` and `sandbox_reload`) SHALL be hard-declined with a helpful error explaining they are not permitted in a headless session. The `sandbox_view` tool SHALL remain available in headless mode.

#### Scenario: Mutation attempted in headless mode
- **WHEN** `sandbox_edit` or `sandbox_reload` is invoked while `ctx.hasUI` is false
- **THEN** the tool returns an error result stating the operation is not allowed in a headless session and performs no mutation

#### Scenario: View allowed in headless mode
- **WHEN** `sandbox_view` is invoked while `ctx.hasUI` is false
- **THEN** the tool returns the sandbox information without error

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
