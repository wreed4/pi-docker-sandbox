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
- **Linked-worktree git mount:** if cwd is a linked `git worktree`, the main
  worktree's shared `.git` common directory is also bind-mounted (read-write) at
  its same host path, so `git commit`/`git add`/branch operations work — see
  [Linked git worktrees](#linked-git-worktrees).
- **Secret-path masking, on by default:** known secret-like paths (`.env`, SSH/cloud
  keys, credential files) are shadowed inside the container even though they live in
  the mounted project tree — see [Secret path masking](#secret-path-masking-default-on).

## Config file locations

| Scope   | Directory                                          | Files                                |
| ------- | -------------------------------------------------- | ------------------------------------ |
| Global  | `~/.pi/agent/extensions/docker-sandbox/`           | `Dockerfile.sandbox`, `sandbox.yaml` |
| Project | `<cwd>/.pi/docker-sandbox/`                        | `Dockerfile.sandbox`, `sandbox.yaml` |

Project-scope config is only honored when the project is **trusted**.

### Linked git worktrees

Project-scope config is gitignored by design (it's machine-local), so a new
`git worktree add` checkout starts with none. To avoid re-creating it by hand,
the extension falls back — per file, read-only — to the **main worktree's**
`.pi/docker-sandbox/` when running from a **linked** worktree and the local
file doesn't exist yet:

- `Dockerfile.sandbox` and `sandbox.yaml` are each resolved independently: a
  local file always wins; a missing one falls back to the main worktree's copy
  of that same file, if it has one.
- The fallback is read-only. `sandbox_edit` (scope: `project`) always writes to
  the current worktree's own `.pi/docker-sandbox/`, never to the main
  worktree — writing a file locally is how a worktree opts out of inheriting
  it from then on.
- `sandbox_view` labels an inherited file with the main worktree path it came
  from, so inheritance is never silent.
- Outside a git repository, in the main worktree itself, or if `git` isn't
  installed, this has no effect — behavior is unchanged.

Separately from config inheritance, the container **runtime** also needs git itself
to work from a linked worktree. A linked worktree's `.git` is a file pointing at
`<main-worktree>/.git/worktrees/<name>`, and that path — plus the shared object
store, refs, and config it depends on — lives entirely under the main worktree's
`.git`. Without it mounted, `git commit`/`git add`/branch creation fail inside the
container even though `git status` may still work. To fix this, whenever cwd is a
linked worktree the extension automatically bind-mounts **only** the main
worktree's shared git common directory (`git rev-parse --git-common-dir`) —
never the main worktree's working-tree files — read-write at the same absolute
host path. This mount:

- Is automatic and not configurable; it overrides any conflicting `sandbox.yaml`
  mount at the same target, the same way the same-path project mount does.
- Is read-write, because committing from the linked worktree writes new objects
  and updates refs in the shared common directory.
- Shows up like any other mount in `sandbox_view`'s mount listing.
- Has no effect outside a linked worktree (main worktree, plain checkout,
  non-repo directory, or `git` unavailable) — identical to today's behavior.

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

# Secret-path masking (see "Secret path masking" below): additional patterns to
# mask on top of the built-in defaults, and patterns to exempt from masking.
secret_paths:
  - "*.token"
allow_secret_paths:
  - ".env" # this project wants the agent to see its real root .env

# Named Docker build contexts: "name:/absolute/host/path". Available to
# `docker build` as `--build-context name=path`, letting a Dockerfile do
# `COPY --from=name . /opt/name` to pull in source from a host directory
# that is NOT the Dockerfile's own context dir — useful for local-only
# tools (a sibling repo under active development) that aren't published to
# a registry and shouldn't be vendored/symlinked into this config directory.
# Runtime bind mounts don't help here: `mounts:` only attaches at `docker
# run` time, after any `RUN`/`COPY` build step has already executed.
# Requires Docker >= 23 / buildx >= 0.8 (the default builder on any current
# Docker install); older Docker CLIs reject the `--build-context` flag.
build_contexts:
  - "hermes:/home/me/dev/pi-ext-hermes"

# Env: bare NAME passes the real host value through; NAME=value is a literal
env:
  - GITHUB_TOKEN        # passthrough of the host value
  - NODE_ENV=production # literal
```

Example Dockerfile usage for the `hermes` build context declared above:

```dockerfile
COPY --from=hermes . /opt/hermes
RUN pip install /opt/hermes
```

Global and project `sandbox.yaml` are **deep-merged with project precedence**: mounts
merge by container target, env merges by variable name, and `build_contexts` merges by
name; on conflict the project value wins. `secret_paths` and `allow_secret_paths` are
the exception: they merge as a **deduplicated union** across scopes instead — a global
pattern and a project pattern both apply, and the only way to remove a pattern's effect
(including a built-in default) is to list it in `allow_secret_paths`. `HOME` is passed
through from the host by default (env var only) so `~` resolves; you can override it
with an explicit `env` entry. The **global** Dockerfile build only ever sees the global
scope's `build_contexts` (no project config exists yet at that point); the **project**
Dockerfile build receives the merged global+project set.

### Secret path masking (default-on)

Even though the whole project tree is bind-mounted, known secret-like paths are
**masked** inside the container by default — no configuration required:

```
.env, .env.* (except .env.example/.sample/.template/.dist), .ssh/, .secrets/,
id_rsa*, id_ed25519*, id_ecdsa*, *.pem, *.key, .aws/, .gcp/, .npmrc, .netrc,
.pypirc, .docker/config.json, *.p12, *.pfx, credentials.json, secrets.yml,
secrets.yaml
```

On every container launch/relaunch, the project tree is scanned recursively for paths
matching this set (skipping `.git`, `node_modules`, `.venv`, `vendor`, `dist`, `build`,
`target`, `.next`), and each match is shadowed by an additional mount layered on top of
the project mount: an empty, read-only `tmpfs` for a matched directory, or a shared,
empty, read-only host file for a matched file. **The real host file or directory is
never read, moved, renamed, or modified** — masking happens entirely in the container's
mount namespace, so `cat .env` inside `bash` (or any other tool routed through the
container) reads empty content, never the real secret.

- Extend the default set with `secret_paths`, or exempt specific patterns (including
  built-in defaults) with `allow_secret_paths` — see the `sandbox.yaml` example above.
- The default list is a curated starting point, **not exhaustive secret detection**.
  It matches known filenames/paths, not file contents.
- Masks are computed **once per launch/relaunch**, from the project tree as it exists
  at that moment. A secret file created mid-session is not masked until the next
  relaunch (e.g. via `sandbox_edit` or `sandbox_reload`).
- `sandbox_view` lists every currently masked path and whether it's a file or
  directory mask, so this is never a silent behavior.
- Writing to a masked path fails with a permission error rather than appearing to
  succeed while being silently discarded.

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

## Toggling the sandbox on/off

The `/sandbox:toggle` slash command flips the sandbox between **enabled** and
**disabled** for the current session only:

- **Disabling** stops routing `read`/`write`/`edit`/`bash` and user `!`/`!!` bash
  through the container — they run directly on the host instead, exactly as if no
  container were ready. The running container is **left alive** (not stopped or
  removed), so installed packages, background processes, and any files outside
  mounted paths are preserved.
- **Re-enabling** resumes routing tool calls to that same container — no rebuild or
  relaunch — provided it's still present.
- The status indicator switches to a distinct disabled representation while off, and
  is restored to the normal `🐳 Sandbox: <image>` text on re-enable.
- The system prompt's cwd annotation always reflects the **live** state at the start
  of every agent turn: it explicitly says whether execution is happening inside the
  container, on the host, or **blocked** (see below), so the model is never left to
  infer this from silence.
- Toggle state is **session-local only** — it lives in memory, is never written to
  `sandbox.yaml` or any other config file, and always resets to enabled at the start
  of a new session.
- `/sandbox:toggle` works even when the sandbox was never started (e.g. Docker
  unavailable): toggling off in that state is the escape hatch out of the blocked
  state below, and re-enabling with still no container returns to blocked.

## Fail-closed by default

An enabled-but-unready sandbox (container failed to launch, Docker unavailable, or
mid-relaunch) **fails closed, unconditionally** — there is no config to change this.
`read`/`write`/`edit`/`bash` and user `!`/`!!` bash all return an error ("refusing to
fall through to the host") instead of silently running unsandboxed.

- The only opt-out is `/sandbox:toggle`, which disables the sandbox for the rest of
  the session and runs on the host intentionally — the same command works whether or
  not a container ever came up.
- The error text and the system-prompt annotation both name `/sandbox:toggle` as the
  way out, so an agent hitting the block knows what to do without guessing.
- This applies equally to headless/orchestrated sessions: a Docker hiccup makes tool
  calls fail loudly rather than run a build loop on the host unsandboxed.

## Host-side tools (approval-gated)

The extension exposes tools that run on the **host** (never in the container) so the
agent can inspect and evolve the sandbox:

- `sandbox_view` — show everything in one call: runtime state (container, image, user, trust, toggle enabled/disabled, mounts, masked secret paths, build contexts, env) plus the full contents of the global and project `Dockerfile.sandbox` and `sandbox.yaml` (no approval).
- `sandbox_edit` — overwrite a config file (**requires approval**). Takes `scope` (`global`|`project`) and `file` (`dockerfile`|`yaml`):
  - editing a `Dockerfile.sandbox` rebuilds the image **and** relaunches the container;
  - editing a `sandbox.yaml` relaunches the container only.
- `sandbox_reload` — force-rebuild the base image (and the project image when a project `Dockerfile.sandbox` exists), then relaunch (**requires approval**).

All mutating tools require **mandatory, non-timeout user approval** in interactive
sessions. In headless modes (`-p` / JSON) they are **hard-declined** with a helpful
error and perform no mutation.

`sandbox_edit` and `sandbox_reload` declare `executionMode: "sequential"`, so if a
model batches more than one approval-gated call into the same turn (e.g. two
`sandbox_edit` calls, or `sandbox_edit` + `sandbox_reload`), pi runs that whole
batch one call at a time instead of concurrently. Without this, concurrent calls
would each try to open a confirm dialog at once; only the first renders and the
rest hang forever waiting on a dialog that never appears.

While a confirm dialog is open, the extension emits a `herdr:blocked` event
(`{ active: true, label }` before the dialog, `{ active: false }` once it
resolves) on pi's shared event bus, so a terminal multiplexer's pi integration —
if one is listening — can show the pane as blocked instead of working. This is a
no-op with no such integration installed.

## Security notes

- Only explicitly mounted host paths are visible inside the container.
- Known secret-like paths inside the mounted project tree are masked by default — see
  [Secret path masking](#secret-path-masking-default-on). This is a curated,
  filename-based default and not a guarantee of catching every secret in a project.
- Env passthrough forwards the real host value by name; there is **no secret
  spoofing or TLS MITM**.
- pi itself continues to run on the host and authenticates to model providers there.
