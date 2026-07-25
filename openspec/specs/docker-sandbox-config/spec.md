# docker-sandbox-config

## Purpose

Defines the global/project `Dockerfile.sandbox` and `sandbox.yaml` files, their locations, the default shipped base image, the mount and env schema, and the deep-merge (project-overrides-global) resolution rules.
## Requirements
### Requirement: Config file locations
The extension SHALL read a Dockerfile and a YAML config from a global scope and an optional project scope. Global scope SHALL be `~/.pi/agent/extensions/docker-sandbox/` and project scope SHALL be `<cwd>/.pi/docker-sandbox/`, each containing `Dockerfile.sandbox` and `sandbox.yaml`.

#### Scenario: Global config discovered
- **WHEN** the extension initializes
- **THEN** it reads the global `Dockerfile.sandbox` and `sandbox.yaml` from `~/.pi/agent/extensions/docker-sandbox/`

#### Scenario: Project config discovered
- **WHEN** a trusted project provides files under `<cwd>/.pi/docker-sandbox/`
- **THEN** the extension reads the project `Dockerfile.sandbox` and/or `sandbox.yaml` and applies them over the global scope

### Requirement: Default base Dockerfile shipped
The extension SHALL create a default global `Dockerfile.sandbox` when none exists, based on `FROM alpine` and installing at least `bash`, `coreutils`, `git`, `ripgrep`, `curl`, and `ca-certificates`. The required additions SHALL be wrapped in a clearly marked "DO NOT TOUCH" comment block instructing the agent it may edit but should not remove them. Extension upgrades SHALL NOT overwrite an existing global Dockerfile.

#### Scenario: Default created on first run
- **WHEN** the extension runs and no global `Dockerfile.sandbox` exists
- **THEN** it writes the default Alpine-based Dockerfile with the required packages inside a DO NOT TOUCH comment block

#### Scenario: Existing Dockerfile preserved on upgrade
- **WHEN** the extension is upgraded and a global `Dockerfile.sandbox` already exists
- **THEN** the existing file is left unchanged

### Requirement: Project Dockerfile must extend base
The extension SHALL require that any project `Dockerfile.sandbox` uses `FROM pi-sandbox-base` (the prebuilt base tag).

#### Scenario: Project Dockerfile validated
- **WHEN** a project `Dockerfile.sandbox` does not begin its build from `pi-sandbox-base`
- **THEN** the extension reports a clear error and does not build/launch from an invalid project image

### Requirement: Mount and env schema
The `sandbox.yaml` SHALL support a `mounts` list of `host:container:ro|rw` bind specifications and an `env` section supporting host passthrough by variable name and literal `NAME=value` entries. Secret spoofing/MITM SHALL NOT be provided.

#### Scenario: Bind mounts applied
- **WHEN** `sandbox.yaml` lists a bind mount
- **THEN** the container is launched with that bind mount and access mode

#### Scenario: Env passthrough
- **WHEN** `env` lists a host variable name (e.g. `GITHUB_TOKEN`)
- **THEN** the container receives the real host value for that variable

#### Scenario: Env literal
- **WHEN** `env` lists a literal `NAME=value`
- **THEN** the container receives that literal value

### Requirement: Deep-merge with project precedence
The extension SHALL deep-merge global and project `sandbox.yaml` so that non-conflicting entries combine and project entries override global entries on key conflict.

#### Scenario: Additive merge
- **WHEN** global mounts include `.pi` and project mounts include `.ssh` (different targets)
- **THEN** the container receives both mounts

#### Scenario: Conflict resolution
- **WHEN** global and project both define the same mount target or env key with different values
- **THEN** the project value wins

### Requirement: Default HOME env passthrough
The extension SHALL include `HOME` in the default set of environment variables passed through from the host to the container, so the container's `HOME` defaults to the host user's value (env var only — the home directory is NOT mounted) unless overridden by `sandbox.yaml`. Explicit `env` entries in `sandbox.yaml` (host passthrough by name or literal `NAME=value`) SHALL override this default.

#### Scenario: HOME passed through by default
- **WHEN** no `sandbox.yaml` `env` entry mentions `HOME`
- **THEN** the container receives `HOME` set to the host user's home directory value as an environment variable, without bind-mounting that directory

#### Scenario: HOME override respected
- **WHEN** `sandbox.yaml` `env` includes a literal `HOME=/custom/home` or a passthrough that resolves differently
- **THEN** the configured value takes precedence over the default `HOME` passthrough

