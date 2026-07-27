## Why

The extension currently exposes 11 host-side tools (4 read, 4 edit, 2 rebuild, 1 info). This fragments what is really three actions — inspect, change, apply — across many near-identical tools, bloating the prompt and forcing the agent to make multiple calls (and reason about rebuild-vs-relaunch) to accomplish simple things.

## What Changes

- **BREAKING** Remove the 4 read tools (`sandbox_read_global_dockerfile`, `sandbox_read_project_dockerfile`, `sandbox_read_global_yaml`, `sandbox_read_project_yaml`), the 4 edit tools (`sandbox_edit_global_dockerfile`, `sandbox_edit_project_dockerfile`, `sandbox_edit_global_yaml`, `sandbox_edit_project_yaml`), and the 2 rebuild tools (`rebuild_base`, `rebuild_project`).
- Introduce three tools:
  - `sandbox_view` — no approval; returns **all** sandbox information in one call: runtime state (container, image, user, trust, mounts, env) plus the full contents of the global and project `Dockerfile.sandbox` and `sandbox.yaml` (marking any absent file).
  - `sandbox_edit` — approval-gated; takes `scope` (`global`|`project`) and `file` (`dockerfile`|`yaml`) plus `content`. Writes the file, then performs the minimal apply: rebuild + relaunch for a Dockerfile, relaunch only for `sandbox.yaml` (preserving the yaml fast-path).
  - `sandbox_reload` — approval-gated; force-rebuilds the base image, additionally rebuilds the project image when a project `Dockerfile.sandbox` exists, then relaunches the container. No parameters.
- `sandbox_info` is absorbed into `sandbox_view` (its runtime-state output becomes part of the `sandbox_view` payload) and carries the extension's prompt guidelines.
- Approval and headless-decline semantics are unchanged and continue to apply to `sandbox_edit` and `sandbox_reload`.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `docker-sandbox-tools`: Replace the per-scope/per-file read, edit, and rebuild tools with three consolidated tools (`sandbox_view`, `sandbox_edit`, `sandbox_reload`) while preserving approval, headless-decline, and rebuild-vs-relaunch semantics.

## Impact

- Code: `docker-sandbox/index.ts` (tool registration for read/edit/rebuild/info), prompt guidelines/metadata, and `docker-sandbox/README.md`.
- Behavior: fewer tools in the prompt; agents make a single `sandbox_view` call to inspect and a single `sandbox_reload` call to force a full rebuild. No change to build/relaunch mechanics in `docker.ts`/`operations.ts`.
