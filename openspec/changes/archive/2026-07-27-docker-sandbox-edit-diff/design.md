## Context

`sandbox_edit` overwrites the global/project Dockerfile or yaml config and then rebuilds/relaunches. Previously it reported only "Wrote <abs-path>…", giving no visibility into the change and leaking host paths. pi's built-in `edit` tool shows a diff; this change brings `sandbox_edit` in line while also hiding implementation-detail paths from the agent-facing surface.

## Goals / Non-Goals

**Goals:**
- Show a line-level diff of what `sandbox_edit` changed.
- Stop exposing on-disk paths and literal config filenames in tool output/descriptions/guidelines.

**Non-Goals:**
- No changes to build/rebuild/relaunch mechanics or approval/headless semantics.
- No new dependencies.

## Decisions

- **Self-contained LCS diff helper** rather than adding a `diff` dependency. The config files are small, so an O(n·m) LCS with `- / + / (space)` line prefixes is adequate and keeps the extension dependency-light.
- **Diff on both success and write-then-relaunch-failure paths**, so a partially-applied change is still visible. Validation failures (e.g. bad project Dockerfile) occur before any write, so no diff is shown there.
- **Conceptual labeling** in `sandbox_view` (`# Global Dockerfile`, `# Project config (yaml)`, …) and in result messages ("Updated the global dockerfile…") instead of absolute paths; the actual file contents are still fully returned by `sandbox_view`.

## Risks / Trade-offs

- LCS diff is O(n·m) memory/time → acceptable because sandbox config files are small; not used for arbitrary large files.
- Hiding paths could make manual debugging harder → mitigated because `sandbox_view` still returns full contents and the user can locate files via normal project layout.

## Open Questions

- None.
