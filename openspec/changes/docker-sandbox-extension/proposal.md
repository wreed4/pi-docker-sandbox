## Why

pi runs tool calls (bash, read, write, edit) directly on the host, which is risky when the agent is autonomous or working in an untrusted repo. Existing sandboxing options are OS-level (bubblewrap/sandbox-exec) and don't give the user a durable, editable, project-scoped environment. We want a Docker-backed sandbox where it feels like pi is running inside a container — every tool call executes in the container, only what the user explicitly mounts is visible, and the agent itself can (with mandatory approval) evolve the image and mounts over time.

## What Changes

- Add a pi extension that transparently redirects the built-in `read`, `write`, `edit`, and `bash` tools — plus user `!` bash — into a long-lived per-session Docker container via `docker exec`.
- Two-layer image model: a global base `Dockerfile.sandbox` (built lazily to `pi-sandbox-base:latest`) and an optional project `Dockerfile.sandbox` that must `FROM pi-sandbox-base` (built lazily to a per-project image).
- Single YAML config per scope (`sandbox.yaml`) declaring bind `mounts` and `env` (host passthrough names + literal `NAME=value`). Global and project configs deep-merge, project wins on key conflicts.
- The project cwd is bind-mounted at the same absolute path so file paths need no translation.
- Ship a sane default global `Dockerfile.sandbox` (`FROM alpine` + bash/coreutils/git/ripgrep/curl/ca-certificates) inside a clearly marked "DO NOT TOUCH" comment block; the agent may edit it but is instructed not to remove those additions.
- Add extension-provided tools (running on the host, never in the container) to read and edit the global/project Dockerfiles and `sandbox.yaml` files, plus explicit `rebuild_base` and `rebuild_project` tools. Dockerfile edits trigger rebuild + container relaunch; yaml edits trigger relaunch only.
- All extension-provided mutating tools require mandatory, non-timeout user approval via a confirm dialog. In headless (print/JSON) mode they are hard-declined with a helpful error.
- Env passthrough forwards real host env values by name (e.g. `GITHUB_TOKEN`) and supports literal constants; no secret spoofing/MITM.

## Capabilities

### New Capabilities
- `docker-sandbox-runtime`: Lifecycle and execution model — building/selecting images, launching/tearing down the long-lived per-session container, and routing `read`/`write`/`edit`/`bash`/user-bash tool operations through `docker exec` (preserving image attachments for `read`).
- `docker-sandbox-config`: The global/project `Dockerfile.sandbox` and `sandbox.yaml` files, their locations, the default shipped base image, mount and env schema, and the deep-merge (project-overrides-global) resolution rules.
- `docker-sandbox-tools`: The host-side extension tools for reading/editing config and Dockerfiles and triggering rebuilds, including mandatory approval semantics and headless decline behavior.

### Modified Capabilities

## Impact

- New extension package (TypeScript) with a `yaml` dependency, following the pi extension package.json pattern.
- Reuses pi's `createReadTool`/`createWriteTool`/`createEditTool`/`createBashTool` with custom `ReadOperations`/`WriteOperations`/`EditOperations`/`BashOperations` backed by `docker exec` (same pattern as the SSH example).
- Requires the `docker` CLI and a running daemon on the host (Linux/macOS); errors clearly if absent.
- Global config dir `~/.pi/agent/extensions/docker-sandbox/`; project config dir `<cwd>/.pi/docker-sandbox/`.
- No change to how pi authenticates to model providers (pi still runs on the host).
