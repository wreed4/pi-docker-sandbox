## MODIFIED Requirements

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
