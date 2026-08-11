## Why

`sandbox_edit` computes a diff of the change it is about to make, but only shows that diff in the tool result *after* the user has already approved and the write/rebuild/relaunch has happened. The confirmation prompt itself (`ctx.ui.confirm`) shows only a generic description ("Update the global dockerfile and rebuild + relaunch..."), with no content of the change. This defeats the purpose of a human-in-the-loop approval gate: the user is asked to approve a Dockerfile/yaml overwrite blind, and only sees what actually changed once it is too late to decline.

An initial version of this change put the diff directly into the `ctx.ui.confirm` body string. In practice this rendered badly: `ctx.ui.confirm` shows its body inside a fixed-layout selector dialog with no scroll region, so a multi-line diff is cramped and unscrollable. A second revision streamed the diff into the tool's own live output via `onUpdate` instead — fixing the scrolling, but using the same whole-file `unifiedDiff` helper as before, which prints every unchanged line with no context trimming; for a real Dockerfile this meant dumping the entire file on every edit (visibly slow to render, and not actually informative). The version below keeps the `onUpdate` delivery mechanism but replaces the diff algorithm with `generateDiffString`, the same context-trimmed diff helper pi's own built-in `edit` tool exports and uses — only a handful of lines around each change, with the rest collapsed behind `...` markers.

Separately, the tool-call title shown in the transcript for `sandbox_edit` is always the bare string "sandbox_edit", for both the pending call and the completed result. A global-dockerfile edit and a project-yaml edit render an identical header; the only way to tell them apart is to read the confirm/result text below it. Screenshot evidence: two consecutive `sandbox_edit` calls (a declined global dockerfile edit, then a declined project yaml edit) both show just "sandbox_edit" as the bold title, with "User declined: Edit global dockerfile"/"User declined: Edit project yaml" as the only distinguishing text underneath.

## What Changes

- `sandbox_edit` computes the previous-vs-new diff *before* requesting approval and streams it into the tool's own output via `onUpdate`, so it renders in the normal (scrollable) tool-output area of the transcript — the same area/style used for the post-write result — rather than inside the confirm dialog body.
- The confirm dialog body stays a short question, with a pointer to the diff shown just above it in the tool output.
- The tool result after approval continues to include the diff (unchanged behavior), so it also remains visible in the transcript/durable record.
- No change to headless behavior: headless sessions still hard-decline before any diff is computed or shown or file is written (same as today).
- `sandbox_edit`'s tool-call title in the transcript includes the `scope` and `file` from its arguments (e.g. "sandbox_edit global dockerfile"), for both the pending call and the completed result, instead of the bare tool name.

## Capabilities

### New Capabilities

<!-- none -->

### Modified Capabilities

- `docker-sandbox-tools`: the diff of a `sandbox_edit` change must be shown to the user in the tool's own output before the file is written (via a pre-approval `onUpdate`), not only in the post-write result, and not crammed into the confirm dialog body. The tool-call title for `sandbox_edit` must identify the scope and file it targets.

## Impact

- `docker-sandbox/index.ts`: reorder `sandbox_edit`'s `execute` so the previous-file read and diff computation happen before `approveMutation`, gated on `ctx.hasUI`; stream the diff via `onUpdate` before calling `approveMutation`; keep the confirm body short. Add a `renderCall` to `sandbox_edit`'s tool definition that renders "sandbox_edit \<scope\> \<file\>" as the call title, leaving result rendering on the default fallback (unchanged diff-in-text behavior).
- No changes to `sandbox_reload` (it does not write file content or take a scope/file argument, so neither a diff nor a custom title applies) or to `sandbox_view` (already shows both scopes at once).
- No new npm dependencies; the diff algorithm switches from the hand-rolled whole-file `unifiedDiff` helper to `generateDiffString`, imported from `@earendil-works/pi-coding-agent` (already a peer/host-provided module for extensions, not a new package dependency). The custom call title uses the `theme` object the framework passes into `renderCall`, so no `@earendil-works/pi-tui` import is needed either.
