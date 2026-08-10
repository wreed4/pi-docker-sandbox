## Why

`sandbox_edit` computes a diff of the change it is about to make, but only shows that diff in the tool result *after* the user has already approved and the write/rebuild/relaunch has happened. The confirmation prompt itself (`ctx.ui.confirm`) shows only a generic description ("Update the global dockerfile and rebuild + relaunch..."), with no content of the change. This defeats the purpose of a human-in-the-loop approval gate: the user is asked to approve a Dockerfile/yaml overwrite blind, and only sees what actually changed once it is too late to decline.

## What Changes

- `sandbox_edit` computes the previous-vs-new diff *before* requesting approval, and includes that diff in the `ctx.ui.confirm` body, so the user reviews the actual change before deciding.
- The tool result after approval continues to include the diff (unchanged behavior), so it also remains visible in the transcript.
- No change to headless behavior: headless sessions still hard-decline before any diff is computed or file is written (same as today).

## Capabilities

### New Capabilities

<!-- none -->

### Modified Capabilities

- `docker-sandbox-tools`: the diff of a `sandbox_edit` change must be shown to the user as part of the approval prompt, before the file is written, not only in the post-write result.

## Impact

- `docker-sandbox/index.ts`: reorder `sandbox_edit`'s `execute` so the previous-file read and diff computation happen before `approveMutation`, and the diff text is interpolated into the confirmation body passed to `approveMutation`.
- No changes to `sandbox_reload` (it does not write file content, so no diff applies) or to `sandbox_view`.
- No new dependencies; diff algorithm (`unifiedDiff`) is unchanged.
