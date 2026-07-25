# docker-sandbox-runtime

## ADDED Requirements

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
