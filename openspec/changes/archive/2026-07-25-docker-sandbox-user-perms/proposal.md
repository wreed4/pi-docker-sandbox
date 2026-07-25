## Why

Containers currently run as `root`, so every file the agent creates in the bind-mounted project directory is owned by `root:root` on the host. This corrupts host file ownership, forces `sudo` to clean up, and breaks git/editor workflows. Running as root inside the container is also an unnecessary privilege. The container should execute as the same user that launched pi and default to that user's `HOME`.

## What Changes

- The container SHALL run as a non-root user whose UID/GID match the host user running the pi process, so files written to bind mounts keep host ownership.
- The base image SHALL no longer assume `root` at runtime; the extension SHALL pass the host UID/GID to `docker run` (e.g. `--user <uid>:<gid>`) rather than relying on a baked-in image user.
- `HOME` SHALL be added to the default env passthrough set so the host value is available as an env var (so `~` resolves) unless overridden by config.
- The host home directory SHALL NOT be bind-mounted by default; passthrough sets the `HOME` env var only. Mounting home would break sandbox isolation and is explicitly out of scope.
- Tool execution (`docker exec`) SHALL run under the same mapped user, not root.
- **BREAKING**: Commands that previously succeeded only because they ran as root (e.g. writing to `/`, `apk add` at runtime) will now fail with permission errors, matching the reduced-privilege model. Build-time package installation in the Dockerfile is unaffected.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `docker-sandbox-runtime`: Add requirements that the container and all `docker exec` operations run as a non-root user matching the host UID/GID, so bind-mounted files retain host ownership.
- `docker-sandbox-config`: Add `HOME` to the default env passthrough set (env var only, no mount) and define how it interacts with env resolution.

## Impact

- Code: `docker.ts` (`runContainer`, `execInContainer`, `execCapture` gain a `--user` mapping; container needs a writable home), `config.ts` (default env passthrough includes `HOME`; possibly a home mount/override), `index.ts` (resolve host UID/GID and thread through launch/exec).
- Dependencies: relies on host `process.getuid()/getgid()` (POSIX) and Docker's `--user` flag.
- Docs: README notes on non-root execution and host-matched permissions.
- Platform note: `--user uid:gid` mapping is a Linux/macuse concern; Windows hosts lack POSIX UID/GID and will fall back to default behavior.
