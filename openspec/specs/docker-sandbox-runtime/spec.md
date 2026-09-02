# docker-sandbox-runtime

## Purpose

Defines the lifecycle and execution model of the Docker sandbox: building/selecting images, launching and tearing down the long-lived per-session container, and routing `read`/`write`/`edit`/`bash`/user-bash tool operations through `docker exec` (preserving image attachments for `read`).
## Requirements
### Requirement: Long-lived per-session container
The extension SHALL start exactly one Docker container per pi session and reuse it for all tool executions in that session. The container SHALL be created on `session_start` (or lazily on first tool use) and removed on `session_shutdown`.

#### Scenario: Container starts for a session
- **WHEN** a pi session starts with the extension enabled and the Docker daemon is available
- **THEN** the extension selects/builds the appropriate image, launches a container named `pi-sandbox-<slug>-<sessionshort>`, and reports readiness via a status indicator

#### Scenario: Container reused across tool calls
- **WHEN** multiple bash/read/write/edit tool calls occur during a single session
- **THEN** all calls execute in the same running container via `docker exec`, preserving state (installed packages, background processes, files in non-mounted paths) between calls

#### Scenario: Container removed on shutdown
- **WHEN** the session shuts down for any reason
- **THEN** the extension stops and removes its container

#### Scenario: Docker daemon unavailable
- **WHEN** the `docker` CLI is missing or the daemon is not running
- **THEN** the extension surfaces a clear error explaining Docker is required and does not silently fall back to host execution

### Requirement: Same-path project mount
The extension SHALL bind-mount the project working directory into the container at the same absolute path as on the host so that file paths require no translation.

#### Scenario: Project cwd mounted at same path
- **WHEN** the container is launched for a project at `/home/user/proj`
- **THEN** `/home/user/proj` inside the container is a bind mount of the host `/home/user/proj`, and the container working directory is set to that path

### Requirement: Linked worktree git common-dir mount

When `cwd` is a linked git worktree (not the main worktree), the extension SHALL, in addition to the same-path project mount, bind-mount the main worktree's shared git common directory (as reported by `git rev-parse --git-common-dir`, resolved to an absolute host path) read-write at that same absolute path inside the container. Only the common git directory SHALL be mounted — never the main worktree's working tree files — so the linked worktree's own files remain the only working-tree content exposed to the container. This mount SHALL be skipped entirely, with no error and no behavior change, whenever `cwd` is not a linked worktree (main worktree, plain checkout, non-repo directory, or `git` unavailable), matching the existing fail-safe-to-"no fallback" behavior used for project config resolution.

#### Scenario: Git commit works from a linked worktree
- **WHEN** the sandbox launches with `cwd` set to a linked git worktree (e.g. created via `git worktree add ../wt-foo`)
- **THEN** the container also receives a read-write bind mount of the main worktree's git common directory at its same absolute host path, so `git add`, `git commit`, and branch creation run successfully inside the container

#### Scenario: Main worktree's working tree is not exposed
- **WHEN** the sandbox launches with `cwd` set to a linked git worktree
- **THEN** only the main worktree's git common directory is mounted, not the main worktree's project files, so the container sees the linked worktree's working tree plus the shared `.git` metadata and nothing else from the main worktree

#### Scenario: Mount is read-write
- **WHEN** the automatic git common-dir mount is added for a linked worktree
- **THEN** it is mounted read-write (not read-only), because committing from the linked worktree writes new objects and updates refs/packed-refs in the shared common directory

#### Scenario: No-op outside a linked worktree
- **WHEN** the sandbox launches with `cwd` set to the main worktree, a plain (non-worktree) checkout, a directory with no git repository above it, or `git` is not installed on the host
- **THEN** no additional git-related mount is added and the launch is identical to today's behavior

#### Scenario: User-configured mount at the same target is overridden
- **WHEN** a `sandbox.yaml` `mounts` entry targets the same container path as the main worktree's git common directory
- **THEN** the automatic read-write git common-dir mount takes precedence at that target, the same way the same-path project mount already overrides a conflicting user mount

#### Scenario: Visible in sandbox_view
- **WHEN** `sandbox_view` reports the container's mounts for a session launched from a linked worktree
- **THEN** the main worktree's git common-dir mount appears in that listing like any other mount

### Requirement: Tool execution routed through the container
The extension SHALL override the built-in `read`, `write`, `edit`, and `bash` tools and the user `!` bash path so their operations run inside the container via `docker exec`, **but only while the sandbox session is enabled** (see the sandbox toggle capability). While disabled, these same tools and the user bash path SHALL execute directly on the host. While **enabled but not ready** (container failed to launch, Docker unavailable, mid-relaunch), these same tools and the user bash path SHALL NOT fall back to host execution: they SHALL instead fail with an error that states the sandbox container is not running, that the call was not executed on the host, and that `/sandbox:toggle` disables the sandbox to intentionally run on the host. Files and commands outside mounted paths SHALL only be accessible from within the container's filesystem when execution is routed to the container.

#### Scenario: Bash runs in container
- **WHEN** the sandbox is enabled and the agent or user runs a bash command
- **THEN** the command executes via `docker exec` in the running container, honoring timeout and abort signals

#### Scenario: Read/write/edit run in container
- **WHEN** the sandbox is enabled and the agent reads, writes, or edits a file
- **THEN** the operation is performed inside the container (e.g. `cat`, `tee`, mime detection via `file`) using pi's read/write/edit tool machinery backed by container-exec operations

#### Scenario: Image files preserved as attachments
- **WHEN** the sandbox is enabled and the agent reads an image file (png/jpg/gif/webp) from within the container
- **THEN** the read tool returns it as a model-visible attachment, preserving pi's native image read behavior

#### Scenario: Disabled sandbox bypasses the container
- **WHEN** the sandbox is disabled (regardless of whether a container is currently running)
- **THEN** `read`, `write`, `edit`, `bash`, and user `!`/`!!` bash execute directly on the host, not via `docker exec`

#### Scenario: Enabled but unready sandbox refuses host execution
- **WHEN** the sandbox is enabled but no container is running (launch failed, Docker unavailable, mid-relaunch) and the agent invokes `read`, `write`, `edit`, or `bash`, or the user runs a `!`/`!!` command
- **THEN** the call fails with an error stating the container is not running and that execution on the host was refused; nothing executes on the host

#### Scenario: Blocked session names the escape hatch
- **WHEN** a call is refused because the sandbox is enabled but unready
- **THEN** the error text names `/sandbox:toggle` as the way to intentionally run on the host for the rest of the session

### Requirement: System prompt reflects live execution target
The extension SHALL annotate the cwd line of the system prompt, on every agent turn, to explicitly state the current execution target: inside the Docker sandbox container, directly on the host, or blocked (sandbox enabled but container not running). This annotation SHALL be re-evaluated at the start of each turn from the live toggle and container state, not fixed from session start, so a mid-session toggle or container loss is reflected on the very next turn.

#### Scenario: Annotation shows container when ready
- **WHEN** an agent turn starts and the sandbox is enabled with a running container
- **THEN** the system prompt's cwd line states that execution happens inside a Docker sandbox container

#### Scenario: Annotation shows host when disabled
- **WHEN** an agent turn starts and the sandbox has been disabled via `/sandbox:toggle`
- **THEN** the system prompt's cwd line explicitly states that execution happens directly on the host and that the Docker sandbox is currently disabled

#### Scenario: Annotation shows host when sandbox never became ready
- **WHEN** an agent turn starts and the sandbox is enabled but never started or failed to start (e.g. Docker unavailable, build failure)
- **THEN** the system prompt's cwd line explicitly states that the container is not running and that tool calls will error rather than run on the host

#### Scenario: Annotation updates on the next turn after a toggle
- **WHEN** the user runs `/sandbox:toggle` in between two agent turns
- **THEN** the system prompt annotation used for the next turn reflects the new state, without requiring a session restart

### Requirement: Image selection and lazy build
The extension SHALL build the global base image lazily to tag `pi-sandbox-base:latest` when missing, and build the per-project image lazily when a project `Dockerfile.sandbox` exists, tagging it `pi-sandbox-<slug>-<shorthash>:latest`. If no project Dockerfile exists, the base image SHALL be used directly. Each build SHALL pass any resolved `sandbox.yaml` `build_contexts` entries to `docker build` as named additional build contexts (`--build-context <name>=<path>`), one flag per entry, in addition to the single positional Dockerfile-directory context. The global base image build SHALL use only the global scope's `build_contexts` (no project config exists at that point). The project image build SHALL use the merged global+project `build_contexts` set. When no `build_contexts` are resolved for a build, no `--build-context` flags SHALL be added and the invocation SHALL be identical to a build with this feature absent.

#### Scenario: Base image built when missing
- **WHEN** the container is needed and `pi-sandbox-base:latest` does not exist
- **THEN** the extension builds it from the global `Dockerfile.sandbox` before launching the container

#### Scenario: Project image built when project Dockerfile present
- **WHEN** a project `Dockerfile.sandbox` exists (which must `FROM pi-sandbox-base`)
- **THEN** the extension builds the per-project image and launches the container from it

#### Scenario: Base used directly without project Dockerfile
- **WHEN** no project `Dockerfile.sandbox` exists
- **THEN** the container launches from `pi-sandbox-base:latest`

#### Scenario: Named build context passed to the project build
- **WHEN** the resolved project build config includes a `build_contexts` entry named `hermes` pointing at an absolute host path
- **THEN** the project image `docker build` invocation includes `--build-context hermes=<path>`, and a `COPY --from=hermes ...` instruction in the project Dockerfile resolves against that host path's contents

#### Scenario: Global build sees only global build contexts
- **WHEN** the global base image is built
- **THEN** its `docker build` invocation includes `--build-context` flags derived only from the global `sandbox.yaml`, never from any project `sandbox.yaml`

#### Scenario: Project build sees merged build contexts
- **WHEN** the project image is built and both global and project `sandbox.yaml` declare `build_contexts`
- **THEN** its `docker build` invocation includes `--build-context` flags for the full merged (global ∪ project, project-wins-on-conflict) set

#### Scenario: No build contexts is a no-op
- **WHEN** neither the global nor the (trusted) project `sandbox.yaml` declares `build_contexts`
- **THEN** the resulting `docker build` invocation contains no `--build-context` flags, identical to builds performed before this capability existed

### Requirement: Non-root container execution matching host user
The extension SHALL run the container and all `docker exec` operations as a non-root user whose UID and GID match the host user running the pi process, so that files created in bind-mounted paths retain host ownership and the container does not run with root privileges. On platforms without POSIX UID/GID (e.g. Windows), the extension MAY fall back to the image's default user.

#### Scenario: Container runs as host UID/GID
- **WHEN** the container is launched on a POSIX host where pi runs as UID 1000 / GID 1000
- **THEN** the container process and all `docker exec` invocations run as `1000:1000`, not root

#### Scenario: Bind-mounted files keep host ownership
- **WHEN** the agent writes a file into the same-path project bind mount
- **THEN** the resulting file on the host is owned by the host user who launched pi, requiring no `sudo` to modify or delete

#### Scenario: Reduced privileges enforced
- **WHEN** a command attempts an operation that requires root (e.g. writing outside writable mounts or runtime package installation)
- **THEN** the operation fails with a permission error rather than succeeding as root

### Requirement: HOME environment variable for path resolution
The extension SHALL set the `HOME` environment variable inside the container to the host user's value so that `~` and `$HOME` resolve correctly. The extension SHALL NOT bind-mount the host home directory; only the environment variable is provided. If the resolved `HOME` path does not exist inside the container, tools relying on it MAY fail, and the user MAY add an explicit mount via `sandbox.yaml` if needed.

#### Scenario: HOME env var set for tilde resolution
- **WHEN** a command inside the container references `~` or `$HOME`
- **THEN** it resolves to the host user's home path value carried in the `HOME` env var

#### Scenario: Host home not mounted by default
- **WHEN** the container is launched with default configuration
- **THEN** the host home directory is NOT bind-mounted into the container; only the `HOME` env var is set

### Requirement: Config directories are read-only inside the container
The extension SHALL, on every container launch, unconditionally bind-mount `<cwd>/.pi/docker-sandbox/` back onto itself read-only inside the container, and separately bind-mount `~/.pi/agent/extensions/docker-sandbox/` back onto itself read-only inside the container, each appended after the base project mount (and after any other mounts) so it shadows that exact path for every process in the container, including `bash`, `read`, `write`, and `edit` tool operations. This applies regardless of `sandbox.yaml` content — see the `docker-sandbox-config` capability's "Config directories cannot be reopened for write via mounts" requirement for the schema-level guarantee that a user mount cannot suppress or replace it. The extension SHALL create `<cwd>/.pi/docker-sandbox/` on the host, owned by the invoking host user, before launch if it does not already exist, so the read-only mount never causes Docker to auto-create that directory as a different owner.

#### Scenario: Writes from inside the container fail
- **WHEN** an agent runs `bash`, `write`, or `edit` inside the container targeting a path under `<cwd>/.pi/docker-sandbox/` (e.g. `sandbox.yaml` or `Dockerfile.sandbox`)
- **THEN** the write fails at the filesystem layer (read-only filesystem) and the on-disk file is unchanged

#### Scenario: Reads from inside the container still succeed
- **WHEN** an agent runs `bash` or `read` inside the container targeting a path under `<cwd>/.pi/docker-sandbox/`
- **THEN** the real current file content is returned, unmasked, matching what `sandbox_view` reports

#### Scenario: Read-only mount applies even to a brand-new project
- **WHEN** a project has no `<cwd>/.pi/docker-sandbox/` directory yet and the sandbox launches for the first time
- **THEN** the extension creates that directory on the host before launch and the container sees it as an existing, empty, read-only directory, so the agent cannot create `sandbox.yaml` or `Dockerfile.sandbox` there directly from inside the container

#### Scenario: Global config directory is read-only even if otherwise exposed
- **WHEN** a `sandbox.yaml` mount (e.g. a broad mount of the host user's home directory) would otherwise expose `~/.pi/agent/extensions/docker-sandbox/` read-write inside the container
- **THEN** the unconditional read-only mount of that directory still takes precedence at that exact path, so it remains read-only

#### Scenario: Approved edits are unaffected
- **WHEN** `sandbox_edit` or `sandbox_reload` writes a new `sandbox.yaml` or `Dockerfile.sandbox` and relaunches the container
- **THEN** the write succeeds (it happens on the host, not through the container mount) and the relaunched container's read-only mount reflects the newly written content

#### Scenario: Visible in sandbox_view
- **WHEN** `sandbox_view` reports the current sandbox state
- **THEN** it lists `<cwd>/.pi/docker-sandbox/` and `~/.pi/agent/extensions/docker-sandbox/` under a distinct "Protected config paths (read-only in container)" section, separate from the general mounts list

### Requirement: Secret masks layered after the project mount
The extension SHALL add each computed secret-path mask (see the `docker-sandbox-secret-masking` capability) as an additional mount on container launch/relaunch, ordered after the same-path project mount in the `docker run` invocation, so each mask's mount target shadows the corresponding sub-path of the project mount inside the container's mount namespace.

#### Scenario: Mask shadows the project mount
- **WHEN** the container is launched for a project whose root `.env` matches the effective secret-path pattern set
- **THEN** the resulting `docker run` invocation includes the project mount followed by a mount masking `<cwd>/.env`, so every tool routed through this container (bash, read, write, edit, user `!` bash) sees the masked, empty content at that path

#### Scenario: Masking applies uniformly across tool routing
- **WHEN** the sandbox is enabled and any of `bash`, `read`, `write`, `edit`, or user `!`/`!!` bash accesses a masked path
- **THEN** all of them observe the same masked (empty) content, since masking is enforced at the mount layer rather than in any individual tool's routing logic

