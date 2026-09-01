## ADDED Requirements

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
