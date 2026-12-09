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
The `sandbox.yaml` SHALL support a `mounts` list of `host:container:ro|rw` bind specifications and an `env` section supporting host passthrough by variable name, literal `NAME=value` entries, and `NAME=$(command)` entries whose value is the output of a host-side command. Secret spoofing/MITM SHALL NOT be provided.

#### Scenario: Bind mounts applied
- **WHEN** `sandbox.yaml` lists a bind mount
- **THEN** the container is launched with that bind mount and access mode

#### Scenario: Env passthrough
- **WHEN** `env` lists a host variable name (e.g. `GITHUB_TOKEN`)
- **THEN** the container receives the real host value for that variable

#### Scenario: Env literal
- **WHEN** `env` lists a literal `NAME=value`
- **THEN** the container receives that literal value

#### Scenario: Env command substitution
- **WHEN** `env` lists `NAME=$(command)` (the entire value is a single `$(...)`)
- **THEN** `command` is run on the host via `sh -c` each time the container is launched or relaunched, and the container receives its stdout, with trailing newlines stripped, as the value of `NAME`

#### Scenario: Partial or non-wrapped substitution stays literal
- **WHEN** `env` lists a value that merely contains `$` or `$(...)` without being wholly wrapped in one `$(...)` (e.g. `X=a$(echo b)` or `X=$HOME`)
- **THEN** the container receives that value verbatim as a literal

#### Scenario: Env command failure aborts launch
- **WHEN** an `env` command exits non-zero, exceeds its 10 second timeout, or cannot be spawned
- **THEN** the launch fails with an error naming the variable, the command, and its stderr, and no container is started with that variable omitted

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

### Requirement: Build context schema
The `sandbox.yaml` SHALL support an optional `build_contexts` list of `name:path` entries, each declaring a named Docker build context (for `docker build --build-context`). `path` SHALL be an absolute host filesystem path that exists and is a directory at config-resolution time; an entry failing this validation SHALL produce a clear error rather than being silently dropped or passed through to `docker build` unvalidated.

#### Scenario: Named build context declared
- **WHEN** `sandbox.yaml` lists `build_contexts: ["hermes:/home/me/dev/pi-ext-hermes"]`
- **THEN** the extension resolves a build context named `hermes` pointing at that absolute host directory

#### Scenario: Missing key is fully backward compatible
- **WHEN** a `sandbox.yaml` has no `build_contexts` key
- **THEN** the extension resolves an empty set of build contexts and builds proceed exactly as they did before this key existed

#### Scenario: Invalid path rejected
- **WHEN** a `build_contexts` entry's path is relative, or does not exist, or is not a directory
- **THEN** the extension reports a clear error identifying the offending entry and does not silently ignore it or pass it to `docker build`

### Requirement: Deep-merge with project precedence
The extension SHALL deep-merge global and project `sandbox.yaml` so that non-conflicting entries combine and project entries override global entries on key conflict. This applies to `mounts` (keyed by container target), `env` (keyed by variable name), `build_contexts` (keyed by name), and, as plain scalar values (not keyed collections), `disabled`, `skip_secret_scan`, and `secret_scan_timeout_ms`: when both scopes set one of these three keys, the project's value wins outright, matching the `mounts`/`env` conflict rule rather than the additive-union merge used by `secret_paths`/`allow_secret_paths`.

#### Scenario: Additive merge
- **WHEN** global mounts include `.pi` and project mounts include `.ssh` (different targets)
- **THEN** the container receives both mounts

#### Scenario: Conflict resolution
- **WHEN** global and project both define the same mount target or env key with different values
- **THEN** the project value wins

#### Scenario: Build contexts merge additively across scopes
- **WHEN** global `build_contexts` declares `shared:/opt/shared-tool` and project `build_contexts` declares a different name, e.g. `hermes:/home/me/dev/pi-ext-hermes`
- **THEN** the project image build receives both named build contexts

#### Scenario: Build context name conflict resolved by project
- **WHEN** global and project `build_contexts` both declare an entry with the same name but different paths
- **THEN** the project's path wins for that name, matching the `mounts`/`env` conflict rule

#### Scenario: Scalar scan-budget keys resolved by project
- **WHEN** the global `sandbox.yaml` sets `secret_scan_timeout_ms: 5000` and the project `sandbox.yaml` sets `secret_scan_timeout_ms: 30000`
- **THEN** the effective timeout for that project is `30000`

#### Scenario: disabled set globally can be overridden per project
- **WHEN** the global `sandbox.yaml` sets `disabled: true` and a project's `sandbox.yaml` sets `disabled: false`
- **THEN** that project's sandbox launches normally

### Requirement: Default HOME env passthrough
The extension SHALL include `HOME` in the default set of environment variables passed through from the host to the container, so the container's `HOME` defaults to the host user's value (env var only — the home directory is NOT mounted) unless overridden by `sandbox.yaml`. Explicit `env` entries in `sandbox.yaml` (host passthrough by name or literal `NAME=value`) SHALL override this default.

#### Scenario: HOME passed through by default
- **WHEN** no `sandbox.yaml` `env` entry mentions `HOME`
- **THEN** the container receives `HOME` set to the host user's home directory value as an environment variable, without bind-mounting that directory

#### Scenario: HOME override respected
- **WHEN** `sandbox.yaml` `env` includes a literal `HOME=/custom/home` or a passthrough that resolves differently
- **THEN** the configured value takes precedence over the default `HOME` passthrough

### Requirement: Project config worktree fallback
When `cwd` is a linked git worktree (not the main worktree), the extension SHALL, independently for `Dockerfile.sandbox` and for `sandbox.yaml`, fall back to reading that file from the main worktree's `<main-worktree>/.pi/docker-sandbox/` directory when the file does not exist at `<cwd>/.pi/docker-sandbox/`. This fallback SHALL only apply when the project is trusted, matching the existing trust gate on project config. The extension SHALL work correctly when `cwd` is not inside a git repository at all (no `.git` anywhere above it) or when `git` is not installed: in both cases the extension SHALL treat `cwd` as not a linked worktree and resolve project config exactly as it does today, with no error, warning, or delay surfaced to the user. The same fail-safe-to-"no fallback" treatment SHALL apply to `cwd` being the main worktree itself and to any `git` command failure.

#### Scenario: Missing local file inherited from main worktree
- **WHEN** `cwd` is a linked worktree, `<cwd>/.pi/docker-sandbox/sandbox.yaml` does not exist, and `<main-worktree>/.pi/docker-sandbox/sandbox.yaml` exists
- **THEN** the extension reads and applies the main worktree's `sandbox.yaml` as the project config

#### Scenario: Local file present takes precedence
- **WHEN** `cwd` is a linked worktree and `<cwd>/.pi/docker-sandbox/sandbox.yaml` exists (regardless of whether the main worktree also has one)
- **THEN** the extension reads the local `sandbox.yaml` and does not consult the main worktree

#### Scenario: Independent per-file fallback
- **WHEN** `cwd` is a linked worktree with a local `sandbox.yaml` but no local `Dockerfile.sandbox`, and the main worktree has both files
- **THEN** the extension uses the local `sandbox.yaml` and the main worktree's `Dockerfile.sandbox`

#### Scenario: Neither location has the file
- **WHEN** `cwd` is a linked worktree and neither `<cwd>/.pi/docker-sandbox/Dockerfile.sandbox` nor `<main-worktree>/.pi/docker-sandbox/Dockerfile.sandbox` exists
- **THEN** the extension treats the project Dockerfile as absent, identical to today's behavior with no fallback

#### Scenario: Not a linked worktree
- **WHEN** `cwd` is a normal checkout or the main worktree of its repository
- **THEN** the extension never consults another directory and behaves exactly as it did before this fallback existed

#### Scenario: Untrusted project skips fallback
- **WHEN** the project is not trusted
- **THEN** the extension does not read project config from either the local directory or the main worktree, per the existing trust gate

#### Scenario: Works outside a git repository
- **WHEN** `cwd` has no `.git` directory or file anywhere above it (not a git repository at all)
- **THEN** the extension treats `cwd` as not a linked worktree and resolves project config exactly as it did before this fallback existed, with no error surfaced

#### Scenario: Works when git is not installed
- **WHEN** the `git` binary is not available on the host
- **THEN** the extension treats `cwd` as not a linked worktree and resolves project config exactly as it did before this fallback existed, with no error surfaced

#### Scenario: Fallback detection fails safe on other git errors
- **WHEN** a `git` command errors for any other reason (e.g. permissions, corrupt repo metadata)
- **THEN** the extension treats `cwd` as not a linked worktree and proceeds with today's behavior (no crash, no fallback)

### Requirement: Writes never redirect to the main worktree
`sandbox_edit` with `scope: project` SHALL always write to `<cwd>/.pi/docker-sandbox/`, never to a main worktree's config directory, regardless of whether the fallback is currently supplying that file's content from the main worktree.

#### Scenario: Editing an inherited file creates a local override
- **WHEN** the current effective `sandbox.yaml` is inherited from the main worktree and the agent or user calls `sandbox_edit` with `scope: project, file: yaml`
- **THEN** the new content is written to `<cwd>/.pi/docker-sandbox/sandbox.yaml`, the main worktree's file is left unchanged, and subsequent reads in this worktree use the new local file instead of the inherited one

### Requirement: Inheritance is visible in sandbox_view
`sandbox_view` SHALL indicate, for each project file it reports, whether the shown content is local or inherited from the main worktree, including the main worktree's path when inherited.

#### Scenario: Inherited file labeled with source
- **WHEN** `sandbox_view` reports a project `Dockerfile.sandbox` or `sandbox.yaml` that is being read from the main worktree via this fallback
- **THEN** the output labels that file as inherited and includes the main worktree path it was read from

### Requirement: Secret path masking schema
The `sandbox.yaml` SHALL support two optional top-level lists in addition to `mounts`, `env`, and `build_contexts`: `secret_paths` (additional gitignore-like patterns to mask, on top of the built-in default set) and `allow_secret_paths` (patterns exempted from masking, including built-in defaults). Both lists use the same pattern syntax as the built-in default set (see the `docker-sandbox-secret-masking` capability).

#### Scenario: Project adds an extra secret pattern
- **WHEN** a project `sandbox.yaml` lists `secret_paths: ["config/prod-secrets.json"]`
- **THEN** that path is masked in addition to the built-in default set

#### Scenario: Project allows a normally-masked path
- **WHEN** a project `sandbox.yaml` lists `allow_secret_paths: [".env"]` and the project has a root `.env` file
- **THEN** that `.env` file is not masked, overriding the built-in default pattern that would otherwise match it

### Requirement: Secret path list merge is additive, not keyed
Unlike `mounts` (merged by container target) and `env` (merged by variable name), `secret_paths` and `allow_secret_paths` SHALL merge across global and project scope as a deduplicated union: entries from both scopes apply together, and neither scope's list can remove an entry contributed by the other scope except via `allow_secret_paths` explicitly listing that pattern.

#### Scenario: Global and project secret_paths combine
- **WHEN** the global `sandbox.yaml` lists `secret_paths: ["*.token"]` and the project `sandbox.yaml` lists `secret_paths: ["*.secret"]`
- **THEN** the container masks paths matching both `*.token` and `*.secret`

#### Scenario: Project allow_secret_paths overrides a global secret_paths entry
- **WHEN** the global `sandbox.yaml` lists `secret_paths: ["build/*.key"]` and the project `sandbox.yaml` lists `allow_secret_paths: ["build/*.key"]`
- **THEN** paths matching `build/*.key` are not masked for that project

### Requirement: Sandbox disable and scan-budget schema
The `sandbox.yaml` SHALL support three additional optional top-level scalar keys, independent of the `mounts`/`env`/`build_contexts`/`secret_paths`/`allow_secret_paths` lists: `disabled` (boolean, default `false`), `skip_secret_scan` (boolean, default `false`), and `secret_scan_timeout_ms` (positive integer, default `5000`). An invalid value (wrong type, or a non-positive `secret_scan_timeout_ms`) SHALL produce a clear error rather than being silently ignored or coerced.

#### Scenario: Defaults apply with no configuration
- **WHEN** neither scope's `sandbox.yaml` sets `disabled`, `skip_secret_scan`, or `secret_scan_timeout_ms`
- **THEN** the extension behaves as `disabled: false`, `skip_secret_scan: false`, `secret_scan_timeout_ms: 5000`

#### Scenario: Invalid timeout value rejected
- **WHEN** a `sandbox.yaml` sets `secret_scan_timeout_ms: 0` or a negative number
- **THEN** the extension reports a clear error rather than using that value

