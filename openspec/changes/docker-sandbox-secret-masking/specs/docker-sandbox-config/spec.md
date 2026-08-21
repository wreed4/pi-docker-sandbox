## ADDED Requirements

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
