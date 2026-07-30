## Context

`docker-sandbox/index.ts` currently tracks a single module-level `state: SandboxState | null`, populated on `session_start` (or after a `sandbox_edit`/`sandbox_reload` relaunch) and cleared on `session_shutdown`. All tool routing keys off `ready() = () => state?.container != null`. The `before_agent_start` hook only touches the system prompt when `ready()` is true, appending a fixed `(executing inside a Docker sandbox container)` note to the cwd line; when not ready, the prompt is left as pi's unmodified default (which says nothing about execution location).

This change adds a session-local on/off switch, invoked by the user via a new slash command, that pauses container routing without tearing the container down, and makes the system-prompt annotation always state the current, live execution target instead of only ever announcing the container.

## Goals / Non-Goals

**Goals:**
- Let the user flip tool routing (read/write/edit/bash/user-bash) between "container" and "host" for the current session with a single slash command, no approval prompt.
- Preserve the running container and its state (installed packages, background processes, non-mounted files) while disabled, so re-enabling is cheap.
- Make the model's system prompt always state, accurately and every turn, whether it is currently executing inside the container or on the host.
- Keep the existing host-side tools (`sandbox_view`, `sandbox_edit`, `sandbox_reload`) working unchanged, and have `sandbox_view` surface the toggle state.

**Non-Goals:**
- Persisting toggle state across sessions or in `sandbox.yaml` — it always starts enabled.
- Exposing the toggle as an LLM-callable tool — this is a user-only slash command, not agent-invocable, so it needs no approval gate.
- Health-checking that the container is still alive before resuming on re-enable (see Risks).
- Changing image build, mount, or env resolution semantics.

## Decisions

### 1. Separate `enabled` flag, not folded into `SandboxState`
Add a module-level `let enabled = true;` alongside `state`, rather than adding a field to `SandboxState`. `SandboxState` models "is there a container and what does it look like"; `enabled` models "should we use it right now." Keeping them separate means `state` can be `null` (sandbox never started, or Docker unavailable) while `enabled` still has a well-defined value, and toggling never itself mutates or recreates `SandboxState`.

`ready()` becomes:
```ts
const ready = () => enabled && state?.container != null;
```
This is the only change needed for every existing tool-routing call site (`read`/`write`/`edit`/`bash`/`user_bash`), since they all already gate on `ready()`.

**Alternative considered:** add `enabled` inside `SandboxState`. Rejected because it would force `enabled` to reset to `undefined`/lose meaning whenever `state` is nulled out (e.g. transient failure), and would require re-deriving intent across relaunches.

### 2. Toggle command is a no-op story when the sandbox never started
If `state == null` (Docker unavailable or the container failed to launch), `/sandbox:toggle` reports that the sandbox is not active and does not flip `enabled`. There is nothing meaningful to pause, and flipping a flag with no observable effect would be confusing. This mirrors `sandbox_view`'s existing "Sandbox not yet started" / "Sandbox inactive: <err>" messaging.

### 3. Disable = flag flip only; re-enable = flag flip, relaunch only if needed
- Disabling never touches the container: it stays running so package installs, background processes, and unmounted-path state survive.
- Enabling flips `enabled = true` and resumes using `state.container` as-is. The command does not proactively verify the container is alive (see Risks) — this mirrors the trust model already used by `ready()` elsewhere in the extension, which never health-checks between `docker exec` calls either.

**Alternative considered:** always relaunch on enable to guarantee freshness. Rejected — it would silently discard container state (installed packages, running processes) that the user very plausibly wants to keep, defeating the point of pausing rather than tearing down.

### 4. System prompt always states the live execution target
Replace the current `before_agent_start` guard (`if (!ready()) return;`) with an unconditional rewrite of the cwd line to one of two explicit forms, evaluated fresh on every turn (this hook already fires per-turn, so a mid-session toggle is picked up automatically without extra plumbing):
- Ready (`enabled && container`): `... (executing inside a Docker sandbox container)` (unchanged wording).
- Not ready, for any reason — disabled, never started, or failed: `... (executing directly on the host; the Docker sandbox is currently disabled or unavailable)`.

This removes the previous silent case where "not ready" meant no annotation at all, which relied on the model inferring host execution from absence of a note. Now the model is told explicitly in both states, satisfying the requirement that it always knows where its tool calls land.

**Alternative considered:** only annotate the "disabled via toggle" case and leave "never started" silent as before, to minimize diff surface. Rejected — the model has no way to distinguish "toggle is off" from "extension not loaded" from that silence, and the whole point of this change is to remove that ambiguity.

### 5. Status indicator gets a third, distinct state
`ctx.ui.setStatus` currently shows either `🐳 Sandbox: <image>` (ready) or an error state. Add a visually distinct disabled state, e.g. `🐳 Sandbox disabled (host)`, set on toggle-off, and restore the normal `🐳 Sandbox: <image>` on toggle-on. This gives the user a persistent visual cue independent of the system prompt (which they don't see directly).

### 6. Command name: `sandbox:toggle`
Use `pi.registerCommand("sandbox:toggle", { description, handler })`. Colon-namespaced command names are already an established pattern for skills (`/skill:name`), so this is consistent with existing conventions and groups room for future `sandbox:*` commands without a proliferation of top-level command names.

**Alternative considered:** `disable-sandbox` / plain kebab-case. Rejected per explicit preference for the namespaced form; also less extensible if more `sandbox:*` commands are added later.

### 7. No approval gate on the command
Unlike `sandbox_edit`/`sandbox_reload`, this is a direct user action (typed slash command), not an LLM-invoked tool call — there is no agent-in-the-loop step to gate. It executes immediately and reports its new state via `ctx.ui.notify`.

## Risks / Trade-offs

- **[Risk] Container removed or dead behind our back while disabled (e.g. `docker rm`d manually, daemon restarted) → re-enable silently resumes against a dead container** → Mitigation: `docker exec` calls already surface a clear error on failure via existing error handling in `operations.ts`; the user can recover with `sandbox_reload`. A future enhancement could add a liveness check on enable; left as an open question below rather than blocking this change.
- **[Risk] User expects `/sandbox:toggle` to also work while an agent turn is mid-flight using the container** → Mitigation: the flag flips immediately; in-flight `docker exec` calls started before the toggle are unaffected (they already have their operations object bound), only subsequent tool calls see the new state. This matches how `sandbox_edit`/`sandbox_reload` relaunches already behave with respect to in-flight calls, so no new inconsistency is introduced.
- **[Trade-off] No persistence of toggle state** → Explicit non-goal; keeps the mental model simple ("always starts enabled") at the cost of having to re-toggle every session if a user habitually disables it.

## Open Questions

- Should `/sandbox:toggle` optionally accept an explicit `on`/`off` argument (vs. pure toggle) for scriprability/clarity? Leaning no for v1 — keep it a pure toggle to match the requested command shape; can add later without breaking the no-arg case.
- Should re-enabling verify container liveness (`docker inspect`/`docker ps`) before resuming, auto-relaunching if it's gone? Deferred; current behavior relies on existing error surfacing.
