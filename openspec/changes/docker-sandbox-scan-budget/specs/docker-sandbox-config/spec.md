## ADDED Requirements

### Requirement: Sandbox disable and scan-budget schema
The `sandbox.yaml` SHALL support three additional optional top-level scalar keys,
independent of the `mounts`/`env`/`build_contexts`/`secret_paths`/`allow_secret_paths`
lists: `disabled` (boolean, default `false`), `skip_secret_scan` (boolean, default
`false`), and `secret_scan_timeout_ms` (positive integer, default `5000`). An
invalid value (wrong type, or a non-positive `secret_scan_timeout_ms`) SHALL produce
a clear error rather than being silently ignored or coerced.

#### Scenario: Defaults apply with no configuration
- **WHEN** neither scope's `sandbox.yaml` sets `disabled`, `skip_secret_scan`, or `secret_scan_timeout_ms`
- **THEN** the extension behaves as `disabled: false`, `skip_secret_scan: false`, `secret_scan_timeout_ms: 5000`

#### Scenario: Invalid timeout value rejected
- **WHEN** a `sandbox.yaml` sets `secret_scan_timeout_ms: 0` or a negative number
- **THEN** the extension reports a clear error rather than using that value

## MODIFIED Requirements

### Requirement: Deep-merge with project precedence
The extension SHALL deep-merge global and project `sandbox.yaml` so that
non-conflicting entries combine and project entries override global entries on key
conflict. This applies to `mounts` (keyed by container target), `env` (keyed by
variable name), `build_contexts` (keyed by name), and, as plain scalar values (not
keyed collections), `disabled`, `skip_secret_scan`, and `secret_scan_timeout_ms`:
when both scopes set one of these three keys, the project's value wins outright,
matching the `mounts`/`env` conflict rule rather than the additive-union merge used
by `secret_paths`/`allow_secret_paths`.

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
