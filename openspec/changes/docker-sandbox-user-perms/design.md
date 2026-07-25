## Context

The Docker sandbox launches a long-lived container per session (`runContainer` in `docker.ts`) and routes `read`/`write`/`edit`/`bash` through `docker exec` (`execInContainer`, `execCapture`). The base image is `FROM alpine` and no `--user` is passed to `docker run` or `docker exec`, so everything runs as `root` (UID 0). The project cwd is same-path bind-mounted read-write. As a result, files the agent creates land as `root:root` on the host.

Env is resolved in `config.ts` (`resolveEnvEntry`, `mergeConfig`) from global + project `sandbox.yaml`. There is currently no default passthrough set — env only appears if listed.

Constraints:
- Must keep pi's built-in tools working (bash/read/write/edit) which shell to `sh -c`.
- Same-path project mount must remain writable by the agent.
- POSIX UID/GID only exist on Linux/macOS; Windows must degrade gracefully.

## Goals / Non-Goals

**Goals:**
- Run the container and all exec operations as the host user's UID:GID.
- Ensure bind-mounted files keep host ownership (no `sudo` cleanup).
- Set `HOME` as an env var so `~` resolves; pass the host `HOME` value through by default.
- Avoid running as root.

**Non-Goals:**
- Full user-namespace remapping or rootless Docker configuration.
- Creating a matching named user/group entry inside the image (numeric UID:GID is sufficient).
- Mounting the host home directory. `HOME` is an env var only; the directory is not mounted or created.
- Windows POSIX emulation — Windows falls back to image default.

## Decisions

**1. Map identity via `docker run/exec --user <uid>:<gid>` (numeric), not a baked image user.**
Resolve `process.getuid()`/`process.getgid()` on the host and pass `--user uid:gid`. Numeric mapping means the image needs no pre-created account and works for any host UID. Alternative — baking a fixed UID user into the Dockerfile — rejected because it can't match arbitrary host UIDs and would still misown files when they differ.

**2. Thread the user mapping through `docker.ts`.**
Add an optional `user?: string` (e.g. `"1000:1000"`) to `runContainer`, `execInContainer`, and `execCapture`, injected as `--user` when present. `index.ts` computes it once at launch (POSIX only) and stores it in `SandboxState` so exec calls reuse it. When `getuid` is unavailable (Windows), omit `--user` entirely.

**3. Set `HOME` as an env var only — do NOT mount the host home.**
Mounting the host home directory would break sandbox isolation and is explicitly rejected. We only carry the host `HOME` *value* into the container as an environment variable so `~`/`$HOME` resolve to the expected path string. We do not create or mount that directory. Tools that actually need to read/write `$HOME` config can either operate within the project mount or the user can add an explicit mount via `sandbox.yaml`.

**4. Add `HOME` to a default env passthrough set in `config.ts`.**
Introduce a small default passthrough list (currently just `HOME`) merged beneath user/project `env`, so explicit `sandbox.yaml` entries still override it. Keeps the "project overrides global" semantics intact.

## Risks / Trade-offs

- **Numeric user has no passwd entry → some tools warn (`whoami` fails, `~` unresolved)** → Set `HOME` explicitly via env; `~` resolves from `HOME`. Document that a named user is not created.
- **Runtime `apk add` / writes outside mounts now fail** → Intended (reduced privilege). Document that package installation must happen at Dockerfile build time.
- **`HOME` path does not exist inside the container** → Accepted: we set the env var only and do NOT mount or create the directory. Tools needing a real home should use the project mount or the user can add an explicit `sandbox.yaml` mount.
- **Windows lacks `getuid`** → Guard with a POSIX check; omit `--user` and retain current behavior on unsupported platforms.
- **Existing containers/images built assuming root** → No image rebuild strictly required since mapping is a runtime flag; relaunch is sufficient.

## Migration Plan

1. Add `user` plumbing to `docker.ts` and default `HOME` env passthrough to `config.ts`.
2. Resolve UID/GID in `index.ts` at launch; store in state; apply to run + exec.
3. Relaunch container (no rebuild required).
Rollback: revert the `--user` flag plumbing; containers return to root execution.

## Open Questions

- None. `HOME` is env-var-only by design; the home directory is intentionally not mounted or created.
