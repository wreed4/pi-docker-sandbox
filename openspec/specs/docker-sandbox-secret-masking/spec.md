# docker-sandbox-secret-masking

## Purpose

Keeps known secret-like paths (`.env` files, SSH/cloud keys, credential files) inside the project tree from being readable inside the sandbox container, even though the whole project directory is otherwise bind-mounted, by shadowing those specific paths with empty mounts layered on top.

## Requirements

### Requirement: Default secret path patterns
The extension SHALL ship a built-in, default set of secret-like path patterns that are masked in every sandbox with no configuration required. The default set SHALL include at least: `.env` and `.env.*` (excluding `.env.example`, `.env.sample`, `.env.template`, `.env.dist`), `.ssh/`, `.secrets/`, `id_rsa*`, `id_ed25519*`, `id_ecdsa*`, `*.pem`, `*.key`, `.aws/`, `.gcp/`, `.npmrc`, `.netrc`, `.pypirc`, `.docker/config.json`, `*.p12`, `*.pfx`, `credentials.json`, `secrets.yml`, `secrets.yaml`.

#### Scenario: Default match masked with no config
- **WHEN** a project has a `.env` file at its root and neither scope's `sandbox.yaml` mentions `secret_paths` or `allow_secret_paths`
- **THEN** the container is launched with `.env` masked

#### Scenario: Secrets directory masked with no config
- **WHEN** a project has a `.secrets/` directory at its root and neither scope's `sandbox.yaml` mentions `secret_paths` or `allow_secret_paths`
- **THEN** the container is launched with `.secrets/` masked as a directory

#### Scenario: Template env file not masked by default
- **WHEN** a project has a `.env.example` file
- **THEN** it is not masked by the default pattern set

### Requirement: Secret scan can be skipped via config
When the effective config sets `skip_secret_scan: true` (see the `docker-sandbox-config` capability), the extension SHALL NOT run the project-tree scan for that launch or relaunch. The container SHALL still be mounted exactly as it would be otherwise; the mask set for that launch SHALL be empty.

#### Scenario: Scan not invoked when skipped
- **WHEN** the effective config for `cwd` sets `skip_secret_scan: true`
- **THEN** the extension does not scan the project tree, and the container launches with no masks

### Requirement: Project tree scan for matches
On every container launch or relaunch, unless `skip_secret_scan` is set (see the `docker-sandbox-config` capability), the extension SHALL scan the bind-mounted project tree under `cwd` for paths matching the effective secret-path pattern set (defaults plus `secret_paths`, minus `allow_secret_paths`; see the `docker-sandbox-config` capability for the schema). The scan SHALL match patterns recursively at any depth under `cwd`, and SHALL skip descending into common vendor/build directories, including at least `.git`, `node_modules`, `.venv`, `vendor`, `dist`, `build`, `target`, and `.next`. The scan SHALL be bounded by the scan timeout defined in the `docker-sandbox-scan-budget` capability; a scan that does not complete within that bound is truncated and is handled per that capability's requirements rather than being treated as a complete match list here.

#### Scenario: Nested match found
- **WHEN** a project has `packages/api/.env` and no vendor directory in the path
- **THEN** the scan matches `packages/api/.env` and it is masked

#### Scenario: Vendor directory skipped
- **WHEN** a project has `node_modules/some-pkg/.env`
- **THEN** the scan does not descend into `node_modules` and that file is not matched or masked

#### Scenario: Scan completing within the timeout is unaffected
- **WHEN** the project-tree walk completes before the scan timeout elapses
- **THEN** the scan's matches are used as the mask set exactly as before this change, with no truncation

### Requirement: Directory masking via empty tmpfs
When a matched path is a directory, the extension SHALL mask it by mounting an empty, read-only `tmpfs` at that exact container path, layered after the base project mount so it shadows the real directory's contents for every process in the container.

#### Scenario: SSH directory masked
- **WHEN** a project contains a `.ssh/` directory matching the default patterns
- **THEN** the container's `.ssh/` at that path is an empty, read-only directory, and the host's `.ssh/` contents are unchanged

### Requirement: File masking via shared empty read-only bind mount
When a matched path is a file (including a symlink), the extension SHALL mask it by bind-mounting a single shared, empty, extension-managed host file read-only at that exact container path, layered after the base project mount so it shadows the real file's contents for every process in the container, including `bash`.

#### Scenario: Env file unreadable via bash
- **WHEN** the sandbox is enabled and the agent runs `bash` with a command that reads a masked `.env` file (e.g. `cat .env`)
- **THEN** the command reads empty content, never the real file's contents

#### Scenario: Host file never touched
- **WHEN** any matched path is masked
- **THEN** the corresponding file or directory on the host filesystem is not read for masking purposes, and its content, permissions, and timestamps are left unchanged after the container is removed

#### Scenario: Write to a masked file fails rather than silently succeeding
- **WHEN** a tool inside the container attempts to write to a masked file path
- **THEN** the write fails with a permission error, rather than appearing to succeed while being silently discarded

### Requirement: Masks computed once per launch
The extension SHALL compute the mask set at container launch/relaunch time only, from the project tree as it exists at that moment. A secret-like file created, renamed into a matching name, or moved into the project tree after the container is already running SHALL NOT be masked until the next relaunch.

#### Scenario: File created mid-session is not yet masked
- **WHEN** the agent creates a new `.env` file after the container has already launched
- **THEN** that file is readable in the container until the next relaunch (e.g. via `sandbox_edit` or `sandbox_reload`), at which point it becomes masked

### Requirement: Mask list visible in sandbox_view
`sandbox_view` SHALL report the resolved list of masked container paths for the current container, distinguishing directory masks from file masks. It SHALL NOT include the content of any masked path. It SHALL additionally report the effective `secret_scan_timeout_ms` in use, whether `skip_secret_scan` or `disabled` is set for the current project, and whether the most recent launch's scan was truncated.

#### Scenario: Masked paths listed
- **WHEN** `sandbox_view` is called and the running container has masked paths
- **THEN** the output lists each masked container path and whether it is a directory or file mask

#### Scenario: No matches found
- **WHEN** `sandbox_view` is called and the project tree has no paths matching the effective pattern set
- **THEN** the output states that no paths are masked, rather than omitting the section

#### Scenario: Scan-budget state reported
- **WHEN** `sandbox_view` is called
- **THEN** the output includes the effective `secret_scan_timeout_ms`, whether `skip_secret_scan` is set, and whether the most recent scan was truncated

#### Scenario: Skipped scan reported distinctly from an empty scan
- **WHEN** `skip_secret_scan: true` is in effect
- **THEN** `sandbox_view` reports that scanning is skipped, rather than reporting no matches were found
