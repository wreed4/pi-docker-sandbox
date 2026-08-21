## Why

When a session runs from a linked git worktree (e.g. `git worktree add ../wt-foo` then a subagent is spawned with cwd `../wt-foo`), the sandbox mounts only that worktree directory. A linked worktree's `.git` is a file pointing at `<main-worktree>/.git/worktrees/<name>`, and that path — plus the shared object store, refs, and config it depends on via `commondir` — lives entirely under the main worktree's `.git`, which is never mounted. Every git write operation (`git commit`, `git add`, `git checkout -b`, etc.) fails inside the container because that host path doesn't exist in the container's filesystem at all. Today the only workaround is running the session from the main worktree or disabling the sandbox.

## What Changes

- On container launch/relaunch, the extension SHALL detect whether `cwd` is a linked git worktree (reusing the existing `mainWorktreeRoot` detection) and, when it is, additionally bind-mount the main worktree's shared git common directory (`git rev-parse --git-common-dir`, not the whole main worktree) read-write at the same absolute host path.
- Only the common git directory is mounted — never the main worktree's working tree — so the linked worktree's own files stay the only working-tree content exposed to the container, keeping exposure minimal per the user's ask.
- The mount is read-write because `git commit`/`git add`/branch creation from the linked worktree write new objects, refs, and packed-refs into the shared common directory.
- This mount is computed the same way as (and lives alongside) the existing same-path project mount and the user's configured `mounts` — it is skipped entirely, with zero behavior change, when `cwd` is not a linked worktree, matching the existing fail-safe-to-"no fallback" behavior of `mainWorktreeRoot`.
- `sandbox_view`'s mount listing SHALL show this mount like any other, so it's never a hidden side effect.

## Capabilities

### Modified Capabilities

- `docker-sandbox-runtime`: adds an automatic read-write mount of the main worktree's shared git common directory whenever the sandbox launches from a linked git worktree, so git write operations work inside the container.

## Impact

- `docker-sandbox/config.ts`: expose the main worktree's git common directory (already computed internally by `mainWorktreeRoot`), not just its root.
- `docker-sandbox/index.ts`: `resolveConfig` adds this mount to the launch mount list when applicable.
- No new dependencies; reuses the existing `git rev-parse --git-common-dir` call already made for the worktree-config-fallback feature.
