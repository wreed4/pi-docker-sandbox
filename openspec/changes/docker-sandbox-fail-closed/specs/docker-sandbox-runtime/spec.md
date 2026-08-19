## MODIFIED Requirements

### Requirement: Tool execution routed through the container
The extension SHALL override the built-in `read`, `write`, `edit`, and `bash` tools and the user `!` bash path so their operations run inside the container via `docker exec`, **but only while the sandbox session is enabled** (see the sandbox toggle capability). While disabled, these same tools and the user bash path SHALL execute directly on the host. While **enabled but not ready** (container failed to launch, Docker unavailable, mid-relaunch), these same tools and the user bash path SHALL NOT fall back to host execution: they SHALL instead fail with an error that states the sandbox container is not running, that the call was not executed on the host, and that `/sandbox:toggle` disables the sandbox to intentionally run on the host. Files and commands outside mounted paths SHALL only be accessible from within the container's filesystem when execution is routed to the container.

#### Scenario: Bash runs in container
- **WHEN** the sandbox is enabled and the agent or user runs a bash command
- **THEN** the command executes via `docker exec` in the running container, honoring timeout and abort signals

#### Scenario: Read/write/edit run in container
- **WHEN** the sandbox is enabled and the agent reads, writes, or edits a file
- **THEN** the operation is performed inside the container (e.g. `cat`, `tee`, mime detection via `file`) using pi's read/write/edit tool machinery backed by container-exec operations

#### Scenario: Image files preserved as attachments
- **WHEN** the sandbox is enabled and the agent reads an image file (png/jpg/gif/webp) from within the container
- **THEN** the read tool returns it as a model-visible attachment, preserving pi's native image read behavior

#### Scenario: Disabled sandbox bypasses the container
- **WHEN** the sandbox is disabled (regardless of whether a container is currently running)
- **THEN** `read`, `write`, `edit`, `bash`, and user `!`/`!!` bash execute directly on the host, not via `docker exec`

#### Scenario: Enabled but unready sandbox refuses host execution
- **WHEN** the sandbox is enabled but no container is running (launch failed, Docker unavailable, mid-relaunch) and the agent invokes `read`, `write`, `edit`, or `bash`, or the user runs a `!`/`!!` command
- **THEN** the call fails with an error stating the container is not running and that execution on the host was refused; nothing executes on the host

#### Scenario: Blocked session names the escape hatch
- **WHEN** a call is refused because the sandbox is enabled but unready
- **THEN** the error text names `/sandbox:toggle` as the way to intentionally run on the host for the rest of the session

### Requirement: System prompt reflects live execution target
The extension SHALL annotate the cwd line of the system prompt, on every agent turn, to explicitly state the current execution target: inside the Docker sandbox container, directly on the host, or blocked (sandbox enabled but container not running). This annotation SHALL be re-evaluated at the start of each turn from the live toggle and container state, not fixed from session start, so a mid-session toggle or container loss is reflected on the very next turn.

#### Scenario: Annotation shows container when ready
- **WHEN** an agent turn starts and the sandbox is enabled with a running container
- **THEN** the system prompt's cwd line states that execution happens inside a Docker sandbox container

#### Scenario: Annotation shows host when disabled
- **WHEN** an agent turn starts and the sandbox has been disabled via `/sandbox:toggle`
- **THEN** the system prompt's cwd line explicitly states that execution happens directly on the host and that the Docker sandbox is currently disabled

#### Scenario: Annotation shows host when sandbox never became ready
- **WHEN** an agent turn starts and the sandbox is enabled but never started or failed to start (e.g. Docker unavailable, build failure)
- **THEN** the system prompt's cwd line explicitly states that the container is not running and that tool calls will error rather than run on the host

#### Scenario: Annotation updates on the next turn after a toggle
- **WHEN** the user runs `/sandbox:toggle` in between two agent turns
- **THEN** the system prompt annotation used for the next turn reflects the new state, without requiring a session restart
