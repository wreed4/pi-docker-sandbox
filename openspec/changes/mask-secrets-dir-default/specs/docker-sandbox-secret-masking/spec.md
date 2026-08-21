## MODIFIED Requirements

### Requirement: Default secret path patterns
The extension SHALL ship a built-in, default set of secret-like path patterns that are masked in every sandbox with no configuration required. The default set SHALL include at least: `.env` and `.env.*` (excluding `.env.example`, `.env.sample`, `.env.template`, `.env.dist`), `.ssh/`, `.secrets/`, `id_rsa*`, `id_ed25519*`, `id_ecdsa*`, `*.pem`, `*.key`, `.aws/`, `.gcp/`, `.npmrc`, `.netrc`, `.pypirc`, `.docker/config.json`, `*.p12`, `*.pfx`, `credentials.json`, `secrets.yml`, `secrets.yaml`.

#### Scenario: Default match masked with no config
- **WHEN** a project has a `.env` file at its root and neither scope's `sandbox.yaml` mentions `secret_paths` or `allow_secret_paths`
- **THEN** the container is launched with `.env` masked

#### Scenario: Template env file not masked by default
- **WHEN** a project has a `.env.example` file
- **THEN** it is not masked by the default pattern set

#### Scenario: Secrets directory masked with no config
- **WHEN** a project has a `.secrets/` directory at its root and neither scope's `sandbox.yaml` mentions `secret_paths` or `allow_secret_paths`
- **THEN** the container is launched with `.secrets/` masked as a directory
