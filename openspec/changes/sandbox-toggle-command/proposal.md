## Why

There is currently no way to temporarily stop routing `read`/`write`/`edit`/`bash` (and user `!` bash) through the Docker container for a running session. The only escape hatches are restarting pi without the extension loaded or editing global settings — both too heavyweight for a quick "run this one thing on the host" need. Users need a fast, session-local on/off switch, and the agent must always know — via the system prompt — whether its tool calls are currently landing in the container or on the host, since that changes what filesystem/network/package state is actually reachable.

## What Changes

- Add a `/sandbox:toggle` slash command (via `pi.registerCommand`) that flips the sandbox between enabled and disabled for the current session.
- When disabled: `read`/`write`/`edit`/`bash` and user `!`/`!!` bash execute locally on the host (same behavior as when no container is ready), the running container is left alive (not removed) so state is preserved, and the status indicator shows a distinct "disabled" state.
- When re-enabled: tool routing resumes against the existing container (no rebuild/relaunch needed) unless the container is no longer available, in which case it is relaunched.
- **The `before_agent_start` system prompt annotation is updated to always reflect the live toggle state at the start of each agent turn**, not just whether a container was ever launched — so the model is told explicitly when it is executing on the host vs. inside the container, and this is re-evaluated every turn (it can change mid-session via the toggle).
- The confirm/approval-gated host-side tools (`sandbox_view`, `sandbox_edit`, `sandbox_reload`) remain available regardless of toggle state; `sandbox_view` additionally reports current toggle state.
- Toggle state is session-local only (in-memory); it is not persisted to `sandbox.yaml` and resets to enabled on a fresh session.

## Capabilities

### New Capabilities
- `docker-sandbox-toggle`: the `/sandbox:toggle` slash command, its enabled/disabled session state machine, host-execution fallback while disabled, and status indicator behavior.

### Modified Capabilities
- `docker-sandbox-runtime`: the system-prompt cwd annotation and the tool-routing "readiness" check must be driven by live toggle state (in addition to container existence), so the agent's understanding of where it is executing stays accurate across a toggle mid-session.
- `docker-sandbox-tools`: `sandbox_view` must additionally report the current toggle state (enabled/disabled) alongside existing runtime state.

## Impact

- `docker-sandbox/index.ts`: new `registerCommand("sandbox:toggle", ...)`, a session-local `enabled` flag, updates to `ready()`, the tool `execute` wrappers, `user_bash`, `before_agent_start`, and the status indicator.
- No changes to image build, mounts, env, or the host-side approval-gated tools' mutation behavior.
- No new dependencies.
