## ADDED Requirements

### Requirement: Secret scan can be skipped via config
When the effective config sets `skip_secret_scan: true` (see the
`docker-sandbox-config` capability), the extension SHALL NOT run the project-tree
scan for that launch or relaunch. The container SHALL still be mounted exactly as it
would be otherwise; the mask set for that launch SHALL be empty.

#### Scenario: Scan not invoked when skipped
- **WHEN** the effective config for `cwd` sets `skip_secret_scan: true`
- **THEN** the extension does not scan the project tree, and the container launches with no masks

## MODIFIED Requirements

### Requirement: Project tree scan for matches
On every container launch or relaunch, unless `skip_secret_scan` is set (see the
`docker-sandbox-config` capability), the extension SHALL scan the bind-mounted
project tree under `cwd` for paths matching the effective secret-path pattern set
(defaults plus `secret_paths`, minus `allow_secret_paths`; see the
`docker-sandbox-config` capability for the schema). The scan SHALL match patterns
recursively at any depth under `cwd`, and SHALL skip descending into common
vendor/build directories, including at least `.git`, `node_modules`, `.venv`,
`vendor`, `dist`, `build`, `target`, and `.next`. The scan SHALL be bounded by the
scan timeout defined in the `docker-sandbox-scan-budget` capability; a scan that
does not complete within that bound is truncated and is handled per that
capability's requirements rather than being treated as a complete match list here.

#### Scenario: Nested match found
- **WHEN** a project has `packages/api/.env` and no vendor directory in the path
- **THEN** the scan matches `packages/api/.env` and it is masked

#### Scenario: Vendor directory skipped
- **WHEN** a project has `node_modules/some-pkg/.env`
- **THEN** the scan does not descend into `node_modules` and that file is not matched or masked

#### Scenario: Scan completing within the timeout is unaffected
- **WHEN** the project-tree walk completes before the scan timeout elapses
- **THEN** the scan's matches are used as the mask set exactly as before this change, with no truncation

### Requirement: Mask list visible in sandbox_view
`sandbox_view` SHALL report the resolved list of masked container paths for the
current container, distinguishing directory masks from file masks. It SHALL NOT
include the content of any masked path. It SHALL additionally report the effective
`secret_scan_timeout_ms` in use, whether `skip_secret_scan` or `disabled` is set for
the current project, and whether the most recent launch's scan was truncated.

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
