## Why

Project-scope sandbox config (`.pi/docker-sandbox/Dockerfile.sandbox` and `sandbox.yaml`) is gitignored by design — it is machine-local and never committed. `git worktree add` only checks out tracked files, so a new worktree starts with no project config at all: no mounts, no env, no project Dockerfile/image. Today the user must manually recreate or copy these files into every new worktree, which is exactly the kind of untracked-file duplication the project wants to avoid.

## What Changes

- The extension SHALL, when resolving the project-scope `Dockerfile.sandbox` and/or `sandbox.yaml`, detect whether `cwd` is a linked git worktree and — independently per file, only when the file does not already exist locally — fall back to reading that file from the main worktree's `.pi/docker-sandbox/` directory.
- This fallback is read-only: `sandbox_edit` (scope: project) always writes to the current worktree's own `.pi/docker-sandbox/`, never to the main worktree. Writing a file locally is how a worktree "explicitly overrides" the inherited config from then on.
- `sandbox_view` SHALL label an inherited project file with the main worktree path it was read from, so the source is never ambiguous.
- Detection SHALL fail safe: any git error, missing git binary, non-repo cwd, or the main worktree itself all resolve to "no fallback" (today's exact behavior), never a crash.
- Global-scope config resolution is unaffected (it is already cwd-independent).

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `docker-sandbox-config`: adds a project-scope read fallback to the main worktree when running from a linked git worktree, and clarifies that `sandbox_edit`/writes are never redirected by this fallback.

## Impact

- `docker-sandbox/config.ts`: add linked-worktree detection and a per-file "resolve effective project path" helper.
- `docker-sandbox/index.ts`: `resolveConfig` and `selectAndBuildImage` use the effective (possibly inherited) project `sandbox.yaml`/`Dockerfile.sandbox`; `sandbox_view` reports the inheritance source; `sandbox_edit` is unchanged (still writes to the local worktree only).
- No new dependencies; uses `git rev-parse --git-dir`/`--git-common-dir` via `node:child_process`.
