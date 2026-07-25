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

### Requirement: Tool execution routed through the container
The extension SHALL override the built-in `read`, `write`, `edit`, and `bash` tools and the user `!` bash path so their operations run inside the container via `docker exec`. Files and commands outside mounted paths SHALL only be accessible from within the container's filesystem.

#### Scenario: Bash runs in container
- **WHEN** the agent or user runs a bash command
- **THEN** the command executes via `docker exec` in the running container, honoring timeout and abort signals

#### Scenario: Read/write/edit run in container
- **WHEN** the agent reads, writes, or edits a file
- **THEN** the operation is performed inside the container (e.g. `cat`, `tee`, mime detection via `file`) using pi's read/write/edit tool machinery backed by container-exec operations

#### Scenario: Image files preserved as attachments
- **WHEN** the agent reads an image file (png/jpg/gif/webp) from within the container
- **THEN** the read tool returns it as a model-visible attachment, preserving pi's native image read behavior

### Requirement: Image selection and lazy build
The extension SHALL build the global base image lazily to tag `pi-sandbox-base:latest` when missing, and build the per-project image lazily when a project `Dockerfile.sandbox` exists, tagging it `pi-sandbox-<slug>-<shorthash>:latest`. If no project Dockerfile exists, the base image SHALL be used directly.

#### Scenario: Base image built when missing
- **WHEN** the container is needed and `pi-sandbox-base:latest` does not exist
- **THEN** the extension builds it from the global `Dockerfile.sandbox` before launching the container

#### Scenario: Project image built when project Dockerfile present
- **WHEN** a project `Dockerfile.sandbox` exists (which must `FROM pi-sandbox-base`)
- **THEN** the extension builds the per-project image and launches the container from it

#### Scenario: Base used directly without project Dockerfile
- **WHEN** no project `Dockerfile.sandbox` exists
- **THEN** the container launches from `pi-sandbox-base:latest`
