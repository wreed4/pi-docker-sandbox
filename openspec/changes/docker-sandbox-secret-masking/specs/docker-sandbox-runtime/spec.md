## ADDED Requirements

### Requirement: Secret masks layered after the project mount
The extension SHALL add each computed secret-path mask (see the `docker-sandbox-secret-masking` capability) as an additional mount on container launch/relaunch, ordered after the same-path project mount in the `docker run` invocation, so each mask's mount target shadows the corresponding sub-path of the project mount inside the container's mount namespace.

#### Scenario: Mask shadows the project mount
- **WHEN** the container is launched for a project whose root `.env` matches the effective secret-path pattern set
- **THEN** the resulting `docker run` invocation includes the project mount followed by a mount masking `<cwd>/.env`, so every tool routed through this container (bash, read, write, edit, user `!` bash) sees the masked, empty content at that path

#### Scenario: Masking applies uniformly across tool routing
- **WHEN** the sandbox is enabled and any of `bash`, `read`, `write`, `edit`, or user `!`/`!!` bash accesses a masked path
- **THEN** all of them observe the same masked (empty) content, since masking is enforced at the mount layer rather than in any individual tool's routing logic
