## Context

The Docker sandbox extension registers 11 host-side tools spanning three logical actions (inspect, change, apply) multiplied by scope (global/project) and file (dockerfile/yaml). This inflates the tool surface in the prompt and makes routine work multi-call. The runtime mechanics (image build, container relaunch, project-Dockerfile validation) already live in shared helpers (`rebuildAndRelaunch`, `relaunchContainer`, `validateProjectDockerfile`) in `docker-sandbox/index.ts`, so consolidation is a registration-layer refactor, not a mechanics change.

## Goals / Non-Goals

**Goals:**
- Reduce 11 tools to 3: `sandbox_view`, `sandbox_edit`, `sandbox_reload`.
- `sandbox_view` returns everything (runtime state + all four config files) in one non-mutating call.
- `sandbox_edit` parameterizes scope/file and preserves the Dockerfile→rebuild / yaml→relaunch fast-path.
- `sandbox_reload` force-rebuilds base, plus project if a project Dockerfile exists, then relaunches — no parameters.
- Preserve approval and headless-decline semantics for mutating tools.

**Non-Goals:**
- Changing how images are built or containers relaunched.
- Changing config file locations or formats.
- Adding new sandbox capabilities beyond tool consolidation.

## Decisions

- **Three tools, behavior-based.** `sandbox_view` / `sandbox_edit` / `sandbox_reload` map to inspect / change / apply. Chosen over keeping per-scope/per-file tools (11) or a partial merge because it minimizes prompt surface and per-task call count while each tool has one clear responsibility.
- **`sandbox_view` folds in `sandbox_info` and carries prompt metadata.** The existing `sandbox_info` runtime summary becomes a section of the `sandbox_view` output. `sandbox_view` holds the `promptSnippet`/`promptGuidelines` so the model still learns the tool set. Alternative (a separate always-on info tool) rejected to keep the count at three.
- **`sandbox_view` reads files directly from the resolved global/project paths.** Absent files are rendered as an explicit `(none)` / "does not exist" marker rather than omitted, so the agent can distinguish "empty" from "missing".
- **`sandbox_edit` chooses the apply step from the `file` param (Option A).** `file = dockerfile` → `rebuildAndRelaunch(scope)`; `file = yaml` → `relaunchContainer`. This keeps the yaml fast-path the current spec calls out, without exposing a rebuild/relaunch mode to the agent. Project Dockerfile content is validated via `validateProjectDockerfile` before any write, unchanged.
- **`sandbox_reload` takes no parameters and always does the maximal-correct thing.** It rebuilds base, and rebuilds project only when a project `Dockerfile.sandbox` exists, then relaunches. This replaces `rebuild_base` + `rebuild_project` so the agent never has to pick a scope. Rationale: force-rebuild is a recovery/refresh action where "rebuild what exists" is always the safe intent.
- **Reuse the existing `approveMutation` gate.** `sandbox_edit` and `sandbox_reload` call it; `sandbox_view` does not. Headless decline and no-timeout confirm behavior are inherited unchanged.

## Risks / Trade-offs

- [`sandbox_reload` always rebuilding base is heavier than the old scoped `rebuild_project`] → Acceptable: reload is an explicit, approval-gated recovery action, not a hot path; base rebuilds are layer-cached so cost is usually small.
- [`sandbox_view` output could get large] → Mitigation: four config files plus a short state summary is bounded and human/agent-readable; no truncation needed at expected sizes.
- [Removing named tools is BREAKING for anything scripting the old tool names] → Mitigation: this is an internal extension surface with no external consumers; document the new tools in README.
- [Losing the ability to rebuild only base or only project] → Mitigation: `sandbox_reload`'s "rebuild project if present" covers the common cases; a project can still be rebuilt in isolation by editing its Dockerfile via `sandbox_edit`.
