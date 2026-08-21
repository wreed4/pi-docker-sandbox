# docker-sandbox-toggle

## Purpose

Defines the `/sandbox:toggle` slash command, its session-local enabled/disabled state machine, host-execution fallback while disabled, and status indicator behavior.

## Requirements

### Requirement: `/sandbox:toggle` slash command
The extension SHALL register a user-invocable slash command `sandbox:toggle` (via `pi.registerCommand`) that flips the sandbox between enabled and disabled for the current session. The command SHALL take no required arguments, SHALL require no approval step, and SHALL report the resulting state to the user via a notification. Disabling SHALL be permitted even when no container exists (sandbox never started, failed to start, or mid-relaunch), because it is the intentional escape hatch from the fail-closed blocked state; re-enabling while no container exists SHALL return the session to that blocked state.

#### Scenario: Toggling from enabled to disabled
- **WHEN** the user runs `/sandbox:toggle` while the sandbox is enabled and its container is running
- **THEN** the extension sets the session state to disabled and notifies the user that the sandbox is now disabled and tool calls will run on the host

#### Scenario: Toggling from disabled to enabled
- **WHEN** the user runs `/sandbox:toggle` while the sandbox is disabled
- **THEN** the extension sets the session state to enabled and notifies the user that the sandbox is re-enabled and tool calls will resume running in the container

#### Scenario: Toggling with no active sandbox
- **WHEN** the user runs `/sandbox:toggle` while the sandbox is enabled but no container exists (never started or failed to start), so tool calls are currently failing closed
- **THEN** the extension sets the session state to disabled and notifies the user that tool calls will now run intentionally on the host

#### Scenario: Re-enabling with no active sandbox
- **WHEN** the user runs `/sandbox:toggle` while the sandbox is disabled and no container exists
- **THEN** the extension sets the session state to enabled and notifies the user that tool calls will error again until a container is available (e.g. via relaunch)

### Requirement: Disabled state routes tools to the host
While the sandbox is disabled, the extension SHALL execute `read`, `write`, `edit`, `bash`, and user `!`/`!!` bash the same way it does when no container is ready: directly on the host, bypassing `docker exec`, regardless of whether a container is currently running.

#### Scenario: Tool calls run on host while disabled
- **WHEN** the sandbox is disabled and the agent invokes `read`, `write`, `edit`, or `bash`
- **THEN** the operation executes on the host filesystem/process, not inside the container

#### Scenario: User bash runs on host while disabled
- **WHEN** the sandbox is disabled and the user runs a `!` or `!!` shell command
- **THEN** the command executes on the host, not inside the container

### Requirement: Container persists across a toggle
Disabling the sandbox SHALL NOT stop or remove the running container. Re-enabling SHALL resume routing tool calls to the existing container without rebuilding the image or relaunching the container, provided it is still present.

#### Scenario: Container stays alive while disabled
- **WHEN** the sandbox is disabled
- **THEN** the previously launched container continues running unmodified, preserving installed packages, background processes, and files outside mounted paths

#### Scenario: Re-enable reuses the existing container
- **WHEN** the sandbox is re-enabled and the container launched at session start (or by a prior `sandbox_edit`/`sandbox_reload`) is still the current container
- **THEN** tool calls resume against that same container without a rebuild or relaunch

### Requirement: Status indicator reflects toggle state
The extension SHALL update its status indicator to visually distinguish the disabled state from the normal ready state, and SHALL restore the normal ready-state indicator when re-enabled.

#### Scenario: Status shows disabled
- **WHEN** the sandbox is disabled via `/sandbox:toggle`
- **THEN** the status indicator changes to a distinct "sandbox disabled" representation

#### Scenario: Status restored on re-enable
- **WHEN** the sandbox is re-enabled via `/sandbox:toggle`
- **THEN** the status indicator returns to showing the running image, as it does after a normal launch

### Requirement: Toggle state is session-local and not persisted
The enabled/disabled flag SHALL be held only in the extension's in-memory session state. It SHALL NOT be written to `sandbox.yaml` or any other on-disk config, and SHALL reset to enabled at the start of every new session.

#### Scenario: New session starts enabled
- **WHEN** a new pi session starts, regardless of whether a previous session was left disabled
- **THEN** the sandbox starts in the enabled state (subject to normal container launch success)

#### Scenario: Toggle state not written to config
- **WHEN** the user toggles the sandbox on or off any number of times
- **THEN** no config file on disk (global or project `Dockerfile.sandbox`/`sandbox.yaml`) is modified as a result
