# docker-sandbox-tools

## Purpose

Defines the host-side extension tools for reading/editing config and Dockerfiles and triggering rebuilds, including mandatory approval semantics and headless decline behavior.

## Requirements

### Requirement: Host-side config and Dockerfile tools
The extension SHALL provide tools that run on the host (never in the container) to read and edit the global and project `Dockerfile.sandbox` and `sandbox.yaml` files, and to explicitly rebuild images. These tools SHALL NOT be routed through `docker exec`.

#### Scenario: Read config tool
- **WHEN** the agent invokes a tool to read a global/project Dockerfile or `sandbox.yaml`
- **THEN** the file contents are returned from the host without approval (read is non-mutating)

#### Scenario: Edit Dockerfile triggers rebuild and relaunch
- **WHEN** an edit to a global or project `Dockerfile.sandbox` is approved
- **THEN** the extension rebuilds the affected image and relaunches the session container

#### Scenario: Edit sandbox.yaml triggers relaunch only
- **WHEN** an edit to a global or project `sandbox.yaml` is approved
- **THEN** the extension relaunches the session container without rebuilding the image

#### Scenario: Explicit rebuild tools
- **WHEN** the agent invokes `rebuild_base` or `rebuild_project` and it is approved
- **THEN** the extension rebuilds the corresponding image and relaunches the session container

### Requirement: Mandatory approval for mutating tools
Every mutating extension tool (edits and rebuilds) SHALL require explicit, non-timeout user approval via a confirm dialog before executing. There SHALL be no way to skip this approval in interactive mode.

#### Scenario: Approval prompt shown
- **WHEN** the agent invokes a mutating tool in interactive mode
- **THEN** a confirm dialog is shown with no timeout and the action proceeds only if the user approves

#### Scenario: Approval declined
- **WHEN** the user declines the confirm dialog
- **THEN** the tool returns without performing the mutation and reports that the user declined

### Requirement: Headless decline
In headless modes (print/JSON, i.e. `ctx.hasUI` is false), mutating extension tools SHALL be hard-declined with a helpful error explaining they are not permitted in a headless session.

#### Scenario: Mutation attempted in headless mode
- **WHEN** a mutating tool is invoked while `ctx.hasUI` is false
- **THEN** the tool returns an error result stating the operation is not allowed in a headless session and performs no mutation
