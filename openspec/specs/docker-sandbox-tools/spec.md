# docker-sandbox-tools

## Purpose

Defines the host-side extension tools for viewing sandbox state/config, editing config and Dockerfiles, and reloading the sandbox, including mandatory approval semantics and headless decline behavior.

## Requirements

### Requirement: Host-side config and Dockerfile tools
The extension SHALL provide three host-side tools (`sandbox_view`, `sandbox_edit`, `sandbox_reload`) that run on the host (never in the container) to inspect and change the global and project `Dockerfile.sandbox` and `sandbox.yaml` files and to apply those changes. These tools SHALL NOT be routed through `docker exec`.

#### Scenario: View returns all information in one call
- **WHEN** the agent invokes `sandbox_view`
- **THEN** the tool returns, without approval, the current runtime state (container, image, user, project-trusted status, mounts, and env names) together with the full contents of the global and project `Dockerfile.sandbox` and `sandbox.yaml`, clearly marking any file that does not exist

#### Scenario: Edit a Dockerfile triggers rebuild and relaunch
- **WHEN** a `sandbox_edit` with `file` = `dockerfile` (for either `scope`) is approved
- **THEN** the extension writes the target `Dockerfile.sandbox`, rebuilds the affected image, and relaunches the session container

#### Scenario: Edit sandbox.yaml triggers relaunch only
- **WHEN** a `sandbox_edit` with `file` = `yaml` (for either `scope`) is approved
- **THEN** the extension writes the target `sandbox.yaml` and relaunches the session container without rebuilding the image

#### Scenario: Reload force-rebuilds and relaunches
- **WHEN** the agent invokes `sandbox_reload` and it is approved
- **THEN** the extension rebuilds the base image, additionally rebuilds the project image when a project `Dockerfile.sandbox` exists, and then relaunches the session container

### Requirement: Mandatory approval for mutating tools
Every mutating extension tool (`sandbox_edit` and `sandbox_reload`) SHALL require explicit, non-timeout user approval via a confirm dialog before executing. There SHALL be no way to skip this approval in interactive mode. The `sandbox_view` tool is non-mutating and SHALL NOT require approval.

#### Scenario: Approval prompt shown
- **WHEN** the agent invokes `sandbox_edit` or `sandbox_reload` in interactive mode
- **THEN** a confirm dialog is shown with no timeout and the action proceeds only if the user approves

#### Scenario: Approval declined
- **WHEN** the user declines the confirm dialog
- **THEN** the tool returns without performing the mutation and reports that the user declined

### Requirement: Headless decline
In headless modes (print/JSON, i.e. `ctx.hasUI` is false), the mutating extension tools (`sandbox_edit` and `sandbox_reload`) SHALL be hard-declined with a helpful error explaining they are not permitted in a headless session. The `sandbox_view` tool SHALL remain available in headless mode.

#### Scenario: Mutation attempted in headless mode
- **WHEN** `sandbox_edit` or `sandbox_reload` is invoked while `ctx.hasUI` is false
- **THEN** the tool returns an error result stating the operation is not allowed in a headless session and performs no mutation

#### Scenario: View allowed in headless mode
- **WHEN** `sandbox_view` is invoked while `ctx.hasUI` is false
- **THEN** the tool returns the sandbox information without error
