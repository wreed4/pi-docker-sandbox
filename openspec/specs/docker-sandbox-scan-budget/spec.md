# docker-sandbox-scan-budget

## Purpose

Bounds the cost of the project-tree secret-path scan with a wall-clock timeout, and
gives the user an explicit, safe way to proceed — or to launch without the sandbox
at all — when a project tree is too large to scan within that bound.

## Requirements

### Requirement: Default and configurable scan timeout
Every scan of the project tree for secret-path matches SHALL be bounded by a
wall-clock timeout, defaulting to `5000` ms when the effective config does not set
`secret_scan_timeout_ms`. When set, the configured value SHALL be used instead of
the default for every launch and relaunch of that project's container.

#### Scenario: Default timeout applies with no configuration
- **WHEN** neither scope's `sandbox.yaml` sets `secret_scan_timeout_ms`
- **THEN** the scan is bounded by a `5000` ms wall-clock timeout

#### Scenario: Configured timeout overrides the default
- **WHEN** the effective config sets `secret_scan_timeout_ms: 20000`
- **THEN** the scan is bounded by a `20000` ms wall-clock timeout instead of the default

### Requirement: A timed-out scan is truncated, not partially applied
When the timeout elapses before the project-tree walk completes, the scan SHALL
report the result as truncated. A truncated result SHALL NOT be used as the mask set
for a container launch — the matches found before the timeout are not a safe
substitute for a complete scan, since any unfound match remains unmasked and
readable inside the container.

#### Scenario: Timeout mid-walk never launches with partial masks
- **WHEN** the wall-clock timeout elapses while the project-tree walk is still in progress
- **THEN** the extension does not launch or relaunch the container using only the matches found so far

### Requirement: Truncated scan blocks launch pending an interactive choice
When a project's scan truncates and the session has a UI (`ctx.hasUI`), the
extension SHALL block launching or relaunching that project's container and present
exactly five choices:
- Continue launching: re-run the scan for this attempt only, without a timeout, and
  launch with the resulting complete mask set once it finishes.
- Skip secret masking (this session only): launch with the project tree mounted
  normally and no masks applied, without modifying any config file.
- Run on host (this session only): do not launch a container for this session; route
  tool calls to the host exactly as when the session-local toggle is off, without
  modifying any config file.
- Run on host, always in this directory: same effect as the session-only host
  choice, and additionally persists the choice (see "Persisted choices write to
  project-scope config" below).
- Skip secret masking, always in this directory: same effect as the session-only
  skip-masking choice, and additionally persists the choice.

#### Scenario: Continue launching completes the scan without a timeout
- **WHEN** the user selects "Continue launching" after a truncated scan
- **THEN** the extension re-scans the project tree without a timeout for this attempt and launches the container with the resulting complete mask set

#### Scenario: Skip secret masking for this session only
- **WHEN** the user selects "Skip secret masking" after a truncated scan
- **THEN** the extension launches the container with the project tree mounted and no masks applied, and does not write to any `sandbox.yaml`

#### Scenario: Run on host for this session only
- **WHEN** the user selects "Run on host" after a truncated scan
- **THEN** the extension does not launch a container for the session, tool calls run on the host, and no `sandbox.yaml` is modified

### Requirement: Persisted choices write to project-scope config
The two "always in this directory" choices SHALL write only to the project-scope
`sandbox.yaml` (never global), matching the existing scope contract used by
`sandbox_edit`. "Run on host, always in this directory" SHALL set `disabled: true`.
"Skip secret masking, always in this directory" SHALL set `skip_secret_scan: true`.

#### Scenario: Run-on-host choice persists to the project scope
- **WHEN** the user selects "Run on host, always in this directory"
- **THEN** the project's `sandbox.yaml` is updated with `disabled: true` and the global `sandbox.yaml` is left unchanged

#### Scenario: Skip-masking choice persists to the project scope
- **WHEN** the user selects "Skip secret masking, always in this directory"
- **THEN** the project's `sandbox.yaml` is updated with `skip_secret_scan: true` and the global `sandbox.yaml` is left unchanged

### Requirement: Headless sessions fail closed on a truncated scan
When the session has no UI (`ctx.hasUI` is false, e.g. `print`/`json` mode) and the
scan truncates, the extension SHALL NOT prompt and SHALL NOT silently pick one of
the five choices on the user's behalf. It SHALL fail closed: the container is not
launched, and a clear error identifies the directory and the `sandbox.yaml` keys
(`disabled`, `skip_secret_scan`, `secret_scan_timeout_ms`) available to resolve it in
a future session.

#### Scenario: Headless launch blocked with no prompt
- **WHEN** a headless session's project-tree scan truncates
- **THEN** the extension does not launch a container, does not prompt, and reports an error naming the available `sandbox.yaml` keys

### Requirement: `disabled` config skips the sandbox for the session
When the effective config sets `disabled: true`, the extension SHALL NOT launch a
container at session start. Tool calls (`read`/`write`/`edit`/`bash`, and user
`!`/`!!` bash) SHALL run on the host for the whole session, exactly as when the
session-local toggle is switched off, without ever attempting to scan the project
tree, build an image, or start Docker for that project.

#### Scenario: Session starts on host with no scan or launch attempt
- **WHEN** the effective config for `cwd` sets `disabled: true`
- **THEN** the extension does not scan the project tree, does not build or run any image, and routes all tool calls to the host for the session

### Requirement: `skip_secret_scan` config bypasses the scan entirely
When the effective config sets `skip_secret_scan: true`, the extension SHALL launch
or relaunch the container with the project tree mounted exactly as it would be
without this key, but SHALL NOT invoke the project-tree scan at all — no timeout is
started, no matches are looked for, and no masks are applied.

#### Scenario: Container launches unmasked with no scan attempted
- **WHEN** the effective config for `cwd` sets `skip_secret_scan: true`
- **THEN** the container launches with the project tree mounted and no masks, and the extension never invokes the project-tree scan for that launch
