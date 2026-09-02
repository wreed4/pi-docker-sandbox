## ADDED Requirements

### Requirement: Config directories cannot be reopened for write via mounts

A `sandbox.yaml` `mounts` entry (global or project scope) whose container target is `<cwd>/.pi/docker-sandbox/`, a path nested under it, `~/.pi/agent/extensions/docker-sandbox/`, or a path nested under that, SHALL be dropped during config resolution and SHALL NOT reach the container. This applies regardless of the entry's declared mode (`ro` or `rw`) and regardless of which scope declares it, so neither scope's `sandbox.yaml` can reopen write access to either config directory by declaring a mount at or inside it.

#### Scenario: Project mount targeting the project config dir is dropped

- **WHEN** a project `sandbox.yaml` lists `mounts: ["/tmp/x:<cwd>/.pi/docker-sandbox:rw"]`
- **THEN** that mount entry is dropped during config resolution and does not appear in the container's mounts; `<cwd>/.pi/docker-sandbox` remains read-only inside the container

#### Scenario: Mount targeting a nested path inside the project config dir is dropped

- **WHEN** a `sandbox.yaml` lists a mount whose container target is `<cwd>/.pi/docker-sandbox/sandbox.yaml` or `<cwd>/.pi/docker-sandbox/some-subdir`
- **THEN** that mount entry is dropped during config resolution, so a nested target cannot be used to punch a write-access hole under the protected directory

#### Scenario: Mount targeting the global config dir is dropped

- **WHEN** a global or project `sandbox.yaml` lists a mount whose container target is `~/.pi/agent/extensions/docker-sandbox/` (resolved to its absolute host path) or a path nested under it
- **THEN** that mount entry is dropped during config resolution and does not appear in the container's mounts

#### Scenario: Unrelated mounts are unaffected

- **WHEN** a `sandbox.yaml` lists mounts whose targets are outside both config directories
- **THEN** those mounts resolve and apply exactly as they did before this requirement existed
