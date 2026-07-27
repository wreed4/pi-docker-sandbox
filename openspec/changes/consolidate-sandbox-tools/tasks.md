## 1. Implement the `view` tool

- [ ] 1.1 Register a non-mutating `view` tool (no parameters, no approval) that renders the runtime state section (container, image, user, project-trusted, mounts, env names) reusing the current `sandbox_info` logic
- [ ] 1.2 Append the full contents of global Dockerfile, global sandbox.yaml, project Dockerfile, and project sandbox.yaml to the `view` output, marking any absent file explicitly (e.g. `(none)` / "does not exist")
- [ ] 1.3 Move the `promptSnippet` and `promptGuidelines` onto `view` and update the guideline text to describe `view` / `edit` / `reload`

## 2. Implement the `edit` tool

- [ ] 2.1 Register an approval-gated `edit` tool with parameters `scope` (`global`|`project`), `file` (`dockerfile`|`yaml`), and `content`
- [ ] 2.2 Resolve the target path from scope/file, validate project Dockerfile content via `validateProjectDockerfile` before writing, and create the config dir if missing
- [ ] 2.3 After an approved write, run `rebuildAndRelaunch(scope)` when `file = dockerfile` and `relaunchContainer` when `file = yaml`; return success/failure messages

## 3. Implement the `reload` tool

- [ ] 3.1 Register an approval-gated, parameter-less `reload` tool that rebuilds the base image, additionally rebuilds the project image when a project `Dockerfile.sandbox` exists, then relaunches the container

## 4. Remove the old tools

- [ ] 4.1 Delete the four `sandbox_read_*` tools and the `registerReadFileTool` helper
- [ ] 4.2 Delete the four `sandbox_edit_*` registrations and collapse `registerEditTool` into the single `edit` implementation
- [ ] 4.3 Delete `rebuild_base`, `rebuild_project`, `registerRebuildTool`, and the standalone `sandbox_info` tool

## 5. Docs and verification

- [ ] 5.1 Update `docker-sandbox/README.md` and any harness prompt text to reference `view` / `edit` / `reload`
- [ ] 5.2 Manually verify: `view` returns state + all files (including a missing project file); `edit` with dockerfile rebuilds+relaunches; `edit` with yaml relaunches only; `reload` rebuilds base (+ project when present) and relaunches; `edit`/`reload` are approval-gated and declined in headless mode while `view` still works
