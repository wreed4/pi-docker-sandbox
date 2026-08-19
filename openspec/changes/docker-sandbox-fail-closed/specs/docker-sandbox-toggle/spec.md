## MODIFIED Requirements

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
