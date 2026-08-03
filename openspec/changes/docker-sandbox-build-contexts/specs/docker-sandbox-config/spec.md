## ADDED Requirements

### Requirement: Build context schema
The `sandbox.yaml` SHALL support an optional `build_contexts` list of `name:path` entries, each declaring a named Docker build context (for `docker build --build-context`). `path` SHALL be an absolute host filesystem path that exists and is a directory at config-resolution time; an entry failing this validation SHALL produce a clear error rather than being silently dropped or passed through to `docker build` unvalidated.

#### Scenario: Named build context declared
- **WHEN** `sandbox.yaml` lists `build_contexts: ["hermes:/home/wreed/Documents/pi-ext-hermes"]`
- **THEN** the extension resolves a build context named `hermes` pointing at that absolute host directory

#### Scenario: Missing key is fully backward compatible
- **WHEN** a `sandbox.yaml` has no `build_contexts` key
- **THEN** the extension resolves an empty set of build contexts and builds proceed exactly as they did before this key existed

#### Scenario: Invalid path rejected
- **WHEN** a `build_contexts` entry's path is relative, or does not exist, or is not a directory
- **THEN** the extension reports a clear error identifying the offending entry and does not silently ignore it or pass it to `docker build`

## MODIFIED Requirements

### Requirement: Deep-merge with project precedence
The extension SHALL deep-merge global and project `sandbox.yaml` so that non-conflicting entries combine and project entries override global entries on key conflict. This applies to `mounts` (keyed by container target), `env` (keyed by variable name), and `build_contexts` (keyed by name).

#### Scenario: Additive merge
- **WHEN** global mounts include `.pi` and project mounts include `.ssh` (different targets)
- **THEN** the container receives both mounts

#### Scenario: Conflict resolution
- **WHEN** global and project both define the same mount target or env key with different values
- **THEN** the project value wins

#### Scenario: Build contexts merge additively across scopes
- **WHEN** global `build_contexts` declares `shared:/opt/shared-tool` and project `build_contexts` declares a different name, e.g. `hermes:/home/wreed/Documents/pi-ext-hermes`
- **THEN** the project image build receives both named build contexts

#### Scenario: Build context name conflict resolved by project
- **WHEN** global and project `build_contexts` both declare an entry with the same name but different paths
- **THEN** the project's path wins for that name, matching the `mounts`/`env` conflict rule
