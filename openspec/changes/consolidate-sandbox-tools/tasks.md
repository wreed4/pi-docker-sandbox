## 1. Implement the `sandbox_view` tool

- [x] 1.1 Register a non-mutating `sandbox_view` tool (no parameters, no approval) that renders the runtime state section (container, image, user, project-trusted, mounts, env names) reusing the current `sandbox_info` logic
- [x] 1.2 Append the full contents of global Dockerfile, global sandbox.yaml, project Dockerfile, and project sandbox.yaml to the `sandbox_view` output, marking any absent file explicitly (e.g. `(none)` / "does not exist")
- [x] 1.3 Move the `promptSnippet` and `promptGuidelines` onto `sandbox_view` and update the guideline text to describe `sandbox_view` / `sandbox_edit` / `sandbox_reload`

## 2. Implement the `sandbox_edit` tool

- [x] 2.1 Register an approval-gated `sandbox_edit` tool with parameters `scope` (`global`|`project`), `file` (`dockerfile`|`yaml`), and `content`
- [x] 2.2 Resolve the target path from scope/file, validate project Dockerfile content via `validateProjectDockerfile` before writing, and create the config dir if missing
- [x] 2.3 After an approved write, run `rebuildAndRelaunch(scope)` when `file = dockerfile` and `relaunchContainer` when `file = yaml`; return success/failure messages

## 3. Implement the `sandbox_reload` tool

- [x] 3.1 Register an approval-gated, parameter-less `sandbox_reload` tool that rebuilds the base image, additionally rebuilds the project image when a project `Dockerfile.sandbox` exists, then relaunches the container

## 4. Remove the old tools

- [x] 4.1 Delete the four `sandbox_read_*` tools and the `registerReadFileTool` helper
- [x] 4.2 Delete the four `sandbox_edit_*` registrations and collapse `registerEditTool` into the single `sandbox_edit` implementation
- [x] 4.3 Delete `rebuild_base`, `rebuild_project`, `registerRebuildTool`, and the standalone `sandbox_info` tool

## 5. Docs and verification

- [x] 5.1 Update `docker-sandbox/README.md` and any harness prompt text to reference `sandbox_view` / `sandbox_edit` / `sandbox_reload`
- [x] 5.2 Manually verify: `sandbox_view` returns state + all files (including a missing project file); `sandbox_edit` with dockerfile rebuilds+relaunches; `sandbox_edit` with yaml relaunches only; `sandbox_reload` rebuilds base (+ project when present) and relaunches; `sandbox_edit`/`sandbox_reload` are approval-gated and declined in headless mode while `sandbox_view` still works
