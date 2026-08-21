# docker-sandbox-fail-closed

## Why

Today every overridden tool does `if (ready()) container else host`, and `ready()` is false whenever the container failed to launch, Docker is unavailable, or the container is mid-relaunch. The fallback path executes on the host **silently** — distinguishable from container execution only by the system-prompt annotation, and `session_start` merely notifies on launch errors. For an orchestrator spawning workers programmatically (or any headless session), a Docker hiccup means an agent running an entire build loop on the host while believing it is sandboxed.

## What Changes

- **BREAKING**: An enabled-but-unready sandbox no longer falls back to host execution. `read`, `write`, `edit`, `bash`, and user `!`/`!!` bash return an error result ("refusing to run on the host") until the container is available. There is no configuration switch — the sandbox always fails closed.
- `/sandbox:toggle` remains the explicit escape hatch and now works even when the sandbox never started: toggling while no container exists disables the sandbox, intentionally allowing host execution for the rest of the session. Re-enabling with no container returns the session to the fail-closed blocked state.
- The system-prompt cwd annotation gains a distinct third state for "enabled but container not running", telling the model tool calls will **error** rather than run on the host.
- Status/notification behavior on launch failure is unchanged (already clear); the blocked state additionally names the escape hatches (`/sandbox:toggle`, fix + relaunch).

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `docker-sandbox-runtime`: the "no container ready → host execution" fallback becomes "no container ready → error" while the sandbox is enabled; the unready system-prompt annotation changes from "executing on the host" to "tool calls will error".
- `docker-sandbox-toggle`: `/sandbox:toggle` is no longer a no-op when the sandbox never started — it disables the session (the intentional host-execution escape hatch); re-enabling with no container re-enters the blocked state.

## Impact

- `docker-sandbox/index.ts`: tool fallbacks, `user_bash` handler, `before_agent_start` annotation, `toggleSandbox` handler.
- `docker-sandbox/README.md`: behavior documentation.
- No config-schema change (no `sandbox.yaml` key is added), no Dockerfile change.
- User-visible behavior change in previously-failing sessions: agent tool calls now error loudly instead of silently executing on the host.
