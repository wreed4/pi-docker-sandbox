## ADDED Requirements

### Requirement: Linked worktree git common-dir mount

When `cwd` is a linked git worktree (not the main worktree), the extension SHALL, in addition to the same-path project mount, bind-mount the main worktree's shared git common directory (as reported by `git rev-parse --git-common-dir`, resolved to an absolute host path) read-write at that same absolute path inside the container. Only the common git directory SHALL be mounted — never the main worktree's working tree files — so the linked worktree's own files remain the only working-tree content exposed to the container. This mount SHALL be skipped entirely, with no error and no behavior change, whenever `cwd` is not a linked worktree (main worktree, plain checkout, non-repo directory, or `git` unavailable), matching the existing fail-safe-to-"no fallback" behavior used for project config resolution.

#### Scenario: Git commit works from a linked worktree

- **WHEN** the sandbox launches with `cwd` set to a linked git worktree (e.g. created via `git worktree add ../wt-foo`)
- **THEN** the container also receives a read-write bind mount of the main worktree's git common directory at its same absolute host path, so `git add`, `git commit`, and branch creation run successfully inside the container

#### Scenario: Main worktree's working tree is not exposed

- **WHEN** the sandbox launches with `cwd` set to a linked git worktree
- **THEN** only the main worktree's git common directory is mounted, not the main worktree's project files, so the container sees the linked worktree's working tree plus the shared `.git` metadata and nothing else from the main worktree

#### Scenario: Mount is read-write

- **WHEN** the automatic git common-dir mount is added for a linked worktree
- **THEN** it is mounted read-write (not read-only), because committing from the linked worktree writes new objects and updates refs/packed-refs in the shared common directory

#### Scenario: No-op outside a linked worktree

- **WHEN** the sandbox launches with `cwd` set to the main worktree, a plain (non-worktree) checkout, a directory with no git repository above it, or `git` is not installed on the host
- **THEN** no additional git-related mount is added and the launch is identical to today's behavior

#### Scenario: User-configured mount at the same target is overridden

- **WHEN** a `sandbox.yaml` `mounts` entry targets the same container path as the main worktree's git common directory
- **THEN** the automatic read-write git common-dir mount takes precedence at that target, the same way the same-path project mount already overrides a conflicting user mount

#### Scenario: Visible in sandbox_view

- **WHEN** `sandbox_view` reports the container's mounts for a session launched from a linked worktree
- **THEN** the main worktree's git common-dir mount appears in that listing like any other mount
