## Context

Every overridden tool (`read`/`write`/`edit`/`bash`) and the `user_bash` hook route with `if (ready()) container else host`, where `ready() = enabled && state?.container != null`. The `else host` branch is reached not only on deliberate toggle-off but on every *unintentional* unready state: Docker unavailable at `session_start` (which only notifies), image build failure, launch failure, or the transient null-state window mid-relaunch. Host execution in these cases is silent from the outside — the only signal is the system-prompt annotation text. The sandbox-toggle change previously made `/sandbox:toggle` a no-op when no sandbox started ("nothing meaningful to pause"), which under fail-closed semantics would leave a blocked session with no escape hatch.

## Goals / Non-Goals

**Goals:**
- Fail closed: an enabled-but-unready sandbox produces a loud tool error instead of silent host execution — for agent tools and user `!`/`!!` bash alike.
- One intentional escape hatch: `/sandbox:toggle` disables the session and routes to the host explicitly — including when no container exists.
- The model always knows the blocked state: distinct system-prompt annotation and error text that names the escape hatch.
- No configuration surface: behavior is unconditional (no `sandbox.yaml` key, no env var). Simplicity is the safety property.

**Non-Goals:**
- Blocking host-side extension tools (`sandbox_view`/`sandbox_edit`/`sandbox_reload`) — they are the remediation path and never ran in the container anyway.
- Health-checking a container that dies mid-session *while state still holds a name*: `docker exec` already returns a visible per-call error in that case (fail-visible, not fail-open).
- Changing launch/relaunch/status-notification behavior on failure.

## Decisions

### 1. Unconditional fail-closed; no config key
The blocked check is `enabled && state?.container == null` with no `strict` setting. A config knob (an earlier draft resolved `strict: project ?? global ?? !ctx.hasUI`) was rejected: the unsafe default is never the right default for an unsandboxed-by-accident state, an interactive user who prefers host fallback already has the session-local toggle, and every knob is one more way for a headless worker to silently run unsandboxed. The only opt-out is an explicit, session-local user action.

### 2. Error result, not throw, from agent tools
Each overridden tool returns `{ content: [{ type: "text", ... }], isError: true }` naming the missing container, the refusal, and `/sandbox:toggle` as the escape hatch. `isError` results surface to the agent as failed calls it can react to, rather than crashing the run; the message text doubles as the model's remediation instructions.

### 3. `user_bash` fails closed too, via rejecting operations
The hook returns `{ operations: { exec: () => Promise.reject(new Error(...)) } }` when blocked, so a `!` command surfaces the same refusal instead of landing on the host. `!` bash is user-initiated, but a scripted or orchestrated session driving user bash should not get a silent host fall-through either.

### 4. Toggle works without a container (supersedes toggle change, decision 2)
`toggleSandbox` no longer requires `state != null`. The handler keys off `enabled` only: disable → host execution + warning notification (works in the blocked state, which is its primary new use); enable → `enabled = true`, and if no container exists the session simply returns to blocked (notification says tool calls will error until relaunch). The status indicator uses `state?.image` guarded by null (shows the disabled/unavailable form when `state` is null). This makes the toggle the sole, always-available opt-out and keeps the state machine two-valued: `enabled` × container-presence.

### 5. Three-state annotation
`before_agent_start` picks among: ready → "executing inside a Docker sandbox container"; blocked → "the Docker sandbox container is not running; tool calls will ERROR rather than run on the host"; disabled → "executing directly on the host; the Docker sandbox is currently disabled or unavailable". The blocked wording is deliberately loud (ERROR) so a model reading only the annotation never assumes host fallback.

## Risks / Mitigations

- **Interactive session with broken Docker becomes unusable-until-toggle**: mitigated by the toggle working precisely in this state, and by the error text saying so.
- **Mid-relaunch window briefly blocks tools**: the window is seconds and only concurrent tool calls are affected; they fail visibly and are retried or reissued after relaunch. Acceptable.
- **User `!` used to debug Docker itself now errors while blocked**: the user can toggle off first (one command), which is also the correct way to declare "I am now intentionally on the host."
