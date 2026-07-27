## Why

The `sandbox_edit` tool overwrites Dockerfiles and config but gives the agent no visibility into what actually changed, unlike pi's built-in `edit` tool which shows a diff. Separately, the tool surface leaks host filesystem paths of the underlying config files, which the agent neither needs nor should reason about — it should operate purely through the tools.

## What Changes

- `sandbox_edit` computes and returns a line-level diff (old vs. new contents) of the file it wrote, on both success and relaunch-failure results.
- `sandbox_view` output and `sandbox_edit`/`sandbox_reload` result messages, descriptions, and prompt guidelines no longer expose the on-disk paths or literal filenames (`Dockerfile.sandbox`, `sandbox.yaml`) of the config files; they refer to them conceptually (global/project Dockerfile and yaml config).

## Capabilities

### New Capabilities

<!-- none -->

### Modified Capabilities
- `docker-sandbox-tools`: `sandbox_edit` must report a diff of the change; tool output and descriptions must not expose host paths or literal config filenames.

## Impact

- `docker-sandbox/index.ts`: adds a diff helper, updates `sandbox_edit` result to include the diff, and removes path/filename leakage from `sandbox_view` output and all three tools' descriptions/guidelines.
- No new dependencies; no changes to build/rebuild/relaunch mechanics.
