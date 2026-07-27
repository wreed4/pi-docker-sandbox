## MODIFIED Requirements

### Requirement: Host-side config and Dockerfile tools
The extension SHALL provide three host-side tools (`sandbox_view`, `sandbox_edit`, `sandbox_reload`) that run on the host (never in the container) to inspect and change the global and project Dockerfile and yaml config and to apply those changes. These tools SHALL NOT be routed through `docker exec`. The tools SHALL NOT expose the on-disk host paths or literal config filenames of these files in their output, descriptions, or guidelines; they SHALL refer to them conceptually by scope (global/project) and kind (Dockerfile/yaml config).

#### Scenario: View returns all information in one call
- **WHEN** the agent invokes `sandbox_view`
- **THEN** the tool returns, without approval, the current runtime state (container, image, user, project-trusted status, mounts, and env names) together with the current contents of the global and project Dockerfile and yaml config, labeled by scope and kind without disclosing on-disk paths, clearly marking any file that does not exist

#### Scenario: Edit a Dockerfile triggers rebuild and relaunch
- **WHEN** a `sandbox_edit` with `file` = `dockerfile` (for either `scope`) is approved
- **THEN** the extension writes the target Dockerfile, rebuilds the affected image, and relaunches the session container

#### Scenario: Edit yaml config triggers relaunch only
- **WHEN** a `sandbox_edit` with `file` = `yaml` (for either `scope`) is approved
- **THEN** the extension writes the target yaml config and relaunches the session container without rebuilding the image

#### Scenario: Reload force-rebuilds and relaunches
- **WHEN** the agent invokes `sandbox_reload` and it is approved
- **THEN** the extension rebuilds the base image, additionally rebuilds the project image when a project Dockerfile exists, and then relaunches the session container

## ADDED Requirements

### Requirement: Edit reports a diff of the change
When a `sandbox_edit` is approved and applied, the tool SHALL include in its result a line-level diff between the previous contents (empty if the file did not exist) and the new contents, so the change is visible to the agent and user. The diff SHALL be included on both the success result and any result where the write succeeded but the subsequent relaunch or rebuild failed.

#### Scenario: Successful edit shows a diff
- **WHEN** a `sandbox_edit` is approved and the file is written and the relaunch/rebuild succeeds
- **THEN** the tool result includes a line-level diff of the changed contents (added and removed lines)

#### Scenario: Edit of a previously non-existent file shows additions
- **WHEN** a `sandbox_edit` writes a file that did not previously exist
- **THEN** the diff presents the new contents as added lines

#### Scenario: Relaunch failure still shows the diff
- **WHEN** a `sandbox_edit` writes the file successfully but the subsequent relaunch or rebuild fails
- **THEN** the tool returns an error result that still includes the diff of what was written
