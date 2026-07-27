# Docker Sandbox Extension

A [pi](https://github.com/earendil-works/pi-coding-agent) extension that runs pi's
built-in `read`, `write`, `edit`, and `bash` tools — plus user `!` bash — inside a
long-lived, per-session **Docker container**. It feels as if pi were running inside
the container: only the paths you explicitly mount are visible, environment variables
are passed through by name, and the agent can (with your approval) evolve the image
and mounts over time.

## Requirements

- **Docker** installed with a running daemon (Linux/macOS). The extension shells out
  to the `docker` CLI. If Docker is unavailable it reports a clear error and does
  **not** silently fall back to host execution.
- Node's `docker` binary must be on `PATH`.

## Install

Copy this directory into your global extensions folder and install its dependency:

```bash
cp -r docker-sandbox ~/.pi/agent/extensions/
cd ~/.pi/agent/extensions/docker-sandbox
npm install
```

pi auto-discovers extensions in `~/.pi/agent/extensions/*/index.ts`. Restart pi (or
`/reload`) and the sandbox starts automatically at session start.

For a quick one-off test without installing globally:

```bash
pi -e ./docker-sandbox
```

## How it works

- **Two-layer image model:**
  - A global **base** `Dockerfile.sandbox` is built lazily to `pi-sandbox-base:latest`.
  - An optional **project** `Dockerfile.sandbox` (which must `FROM pi-sandbox-base`)
    is built lazily to `pi-sandbox-<slug>-<hash>:latest`. If absent, the base image
    is used directly.
- **One container per session:** launched on `session_start`, reused for every tool
  call via `docker exec`, and removed on `session_shutdown`.
- **Same-path project mount:** your project cwd is bind-mounted at the same absolute
  path inside the container, so file paths need no translation.

## Config file locations

| Scope   | Directory                                          | Files                                |
| ------- | -------------------------------------------------- | ------------------------------------ |
| Global  | `~/.pi/agent/extensions/docker-sandbox/`           | `Dockerfile.sandbox`, `sandbox.yaml` |
| Project | `<cwd>/.pi/docker-sandbox/`                        | `Dockerfile.sandbox`, `sandbox.yaml` |

Project-scope config is only honored when the project is **trusted**.

### Default base Dockerfile

On first run, a default global `Dockerfile.sandbox` is created (`FROM alpine` plus
`bash`, `coreutils`, `git`, `ripgrep`, `curl`, `ca-certificates`) inside a
`DO NOT TOUCH` comment block. It is **never overwritten** on upgrade, so your edits
are safe. You may add to the image but should not remove the required additions.

### `sandbox.yaml`

```yaml
# Bind mounts: "host:container[:ro|rw]" (defaults to rw)
mounts:
  - "/home/me/.ssh:/root/.ssh:ro"
  - "/data:/data:rw"

# Env: bare NAME passes the real host value through; NAME=value is a literal
env:
  - GITHUB_TOKEN        # passthrough of the host value
  - NODE_ENV=production # literal
```

Global and project `sandbox.yaml` are **deep-merged with project precedence**: mounts
merge by container target, env merges by variable name; on conflict the project value
wins. `HOME` is passed through from the host by default (env var only) so `~` resolves;
you can override it with an explicit `env` entry.

## User & permissions

The container runs as a **non-root user matching the host UID/GID** of the process that
launched pi (via docker `--user <uid>:<gid>`), and all `docker exec` operations use the
same mapping. This means files the agent creates in bind-mounted paths keep **host
ownership** — no `sudo` needed to edit or delete them afterwards.

- `HOME` is passed through as an **environment variable only** so `~`/`$HOME` resolve to
  the expected path; the host home directory is **not** mounted. If a tool needs a real
  home on disk, add an explicit mount in `sandbox.yaml`.
- Because the container is not root, operations requiring root (e.g. runtime `apk add`)
  fail — install packages at **build time** in your `Dockerfile.sandbox` instead.
- On platforms without POSIX UID/GID (e.g. Windows), the extension falls back to the
  image's default user.

## Host-side tools (approval-gated)

The extension exposes tools that run on the **host** (never in the container) so the
agent can inspect and evolve the sandbox:

- `sandbox_view` — show everything in one call: runtime state (container, image, user, trust, mounts, env) plus the full contents of the global and project `Dockerfile.sandbox` and `sandbox.yaml` (no approval).
- `sandbox_edit` — overwrite a config file (**requires approval**). Takes `scope` (`global`|`project`) and `file` (`dockerfile`|`yaml`):
  - editing a `Dockerfile.sandbox` rebuilds the image **and** relaunches the container;
  - editing a `sandbox.yaml` relaunches the container only.
- `sandbox_reload` — force-rebuild the base image (and the project image when a project `Dockerfile.sandbox` exists), then relaunch (**requires approval**).

All mutating tools require **mandatory, non-timeout user approval** in interactive
sessions. In headless modes (`-p` / JSON) they are **hard-declined** with a helpful
error and perform no mutation.

## Security notes

- Only explicitly mounted host paths are visible inside the container.
- Env passthrough forwards the real host value by name; there is **no secret
  spoofing or TLS MITM**.
- pi itself continues to run on the host and authenticates to model providers there.
