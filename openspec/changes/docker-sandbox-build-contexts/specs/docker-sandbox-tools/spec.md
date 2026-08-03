## MODIFIED Requirements

### Requirement: Host-side config and Dockerfile tools
The extension SHALL provide three host-side tools (`sandbox_view`, `sandbox_edit`, `sandbox_reload`) that run on the host (never in the container) to inspect and change the global and project Dockerfile and yaml config and to apply those changes. These tools SHALL NOT be routed through `docker exec`. The tools SHALL NOT expose the on-disk host paths or literal config filenames of these files in their output, descriptions, or guidelines; they SHALL refer to them conceptually by scope (global/project) and kind (Dockerfile/yaml config). `sandbox_view` SHALL additionally report the current enabled/disabled toggle state alongside the other runtime state, and SHALL report the resolved `build_contexts` (name and host path per entry) as its own labeled section alongside `Mounts:` and `Env (names):`, since a declared build context is host filesystem exposure and must not be a silent surface. The tools' own descriptions and/or prompt guidelines (not README.md alone) SHALL document the yaml config's key syntax — `mounts` (`"host:container[:ro|rw]"`), `env` (bare `"NAME"` passthrough or literal `"NAME=value"`), and `build_contexts` (`"name:/absolute/host/path"`) — so an agent can construct a correct entry for any of these keys without needing to read the project's README or reverse-engineer the format from an existing file.

#### Scenario: View returns all information in one call
- **WHEN** the agent invokes `sandbox_view`
- **THEN** the tool returns, without approval, the current runtime state (container, image, user, project-trusted status, mounts, build contexts, and env names) together with the current contents of the global and project Dockerfile and yaml config, labeled by scope and kind without disclosing on-disk paths, clearly marking any file that does not exist

#### Scenario: View reports toggle state
- **WHEN** the agent invokes `sandbox_view`
- **THEN** the returned runtime state includes whether the sandbox is currently enabled or disabled

#### Scenario: View reports declared build contexts
- **WHEN** the agent invokes `sandbox_view` and the resolved config has one or more `build_contexts` entries
- **THEN** the runtime state includes a `Build contexts:` section listing each entry's name and host path

#### Scenario: View reports no build contexts cleanly
- **WHEN** the agent invokes `sandbox_view` and the resolved config has no `build_contexts` entries
- **THEN** the runtime state's `Build contexts:` section indicates none are declared, rather than being omitted silently

#### Scenario: Yaml schema is self-documented in tool-facing text
- **WHEN** an agent inspects `sandbox_edit`'s tool schema (description and/or parameter descriptions) or reads `sandbox_view`'s prompt guidelines, without having read any external documentation
- **THEN** it can determine the correct string syntax for `mounts`, `env`, and `build_contexts` entries from that text alone

#### Scenario: Edit a Dockerfile triggers rebuild and relaunch
- **WHEN** a `sandbox_edit` with `file` = `dockerfile` (for either `scope`) is approved
- **THEN** the extension writes the target Dockerfile, rebuilds the affected image, and relaunches the session container

#### Scenario: Edit yaml config triggers relaunch only
- **WHEN** a `sandbox_edit` with `file` = `yaml` (for either `scope`) is approved
- **THEN** the extension writes the target yaml config and relaunches the session container without rebuilding the image

#### Scenario: Reload force-rebuilds and relaunches
- **WHEN** the agent invokes `sandbox_reload` and it is approved
- **THEN** the extension rebuilds the base image, additionally rebuilds the project image when a project Dockerfile exists, and then relaunches the session container
