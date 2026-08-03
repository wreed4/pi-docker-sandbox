## MODIFIED Requirements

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
