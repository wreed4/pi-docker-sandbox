# docker-sandbox-config

## ADDED Requirements

### Requirement: Default HOME env passthrough
The extension SHALL include `HOME` in the default set of environment variables passed through from the host to the container, so the container's `HOME` defaults to the host user's value (env var only — the home directory is NOT mounted) unless overridden by `sandbox.yaml`. Explicit `env` entries in `sandbox.yaml` (host passthrough by name or literal `NAME=value`) SHALL override this default.

#### Scenario: HOME passed through by default
- **WHEN** no `sandbox.yaml` `env` entry mentions `HOME`
- **THEN** the container receives `HOME` set to the host user's home directory value as an environment variable, without bind-mounting that directory

#### Scenario: HOME override respected
- **WHEN** `sandbox.yaml` `env` includes a literal `HOME=/custom/home` or a passthrough that resolves differently
- **THEN** the configured value takes precedence over the default `HOME` passthrough
