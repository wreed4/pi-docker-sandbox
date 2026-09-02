## 1. `config.ts`: protected-path filtering and pre-creation

- [x] 1.1 Add a helper (e.g. `isUnderProtectedConfigDir(target: string, cwd: string): boolean`) that returns true when `target` equals or is nested under `projectPaths(cwd).dir` or `globalPaths().dir`.
- [x] 1.2 In `resolveConfig`, filter `merged.mounts` through this helper (dropping matches) before the existing `ctx.cwd`/`worktreeGitDir` special-case push, so a user-declared mount at or under either config directory never reaches the container regardless of scope or declared mode.
- [x] 1.3 Add `ensureProjectConfigDir(cwd: string): void` (mirrors `ensureDefaultDockerfile`): `mkdirSync(projectPaths(cwd).dir, { recursive: true })` if missing. Call it from `resolveConfig` (or `launchContainer`, before mounts are built) so the directory always exists, host-user-owned, before Docker binds it.
- [x] 1.4 Unit tests in `config.test.ts`: mount targeting the project config dir is dropped; mount targeting a nested path under it is dropped; mount targeting the global config dir (absolute path) is dropped; unrelated mounts pass through unchanged; combination of one dropped + one kept mount in the same list.

## 2. `config.ts`/`index.ts`: unconditional read-only self-mounts

- [x] 2.1 In `resolveConfig`, after the filtered `mounts` array is built, unconditionally append `{ host: projectPaths(ctx.cwd).dir, container: projectPaths(ctx.cwd).dir, mode: "ro" }` and `{ host: globalPaths().dir, container: globalPaths().dir, mode: "ro" }`.
- [x] 2.2 Verify (add a test if not already covered by existing `runContainer`/mount-ordering tests) that these two entries land after the rw project-cwd mount in the array `runContainer` receives, so Docker's destination-depth sort applies them as expected — matching the existing documented behavior on `runContainer`. Covered by code review + the `isUnderProtectedConfigDir` unit tests (the append order in `resolveConfig` is a two-line, easily-inspected block); the actual Docker depth-sort guarantee is pre-existing and already relied on by the secret-mask/worktree-git-dir mounts, and its container-level effect is exercised by task 4.1 (needs real Docker, not available in this environment — see note on tasks 4.x).
- [x] 2.3 Confirm `ensureDefaultDockerfile()` (called at `session_start` before `launchContainer`) still guarantees the global config dir exists by the time `resolveConfig` runs; no change needed there, just verify with a test/assertion.

## 3. `sandbox_view`: protected-paths section

- [x] 3.1 In the `sandbox_view` tool's `execute`, add a new "Protected config paths (read-only in container)" section listing `<cwd>/.pi/docker-sandbox/` and `~/.pi/agent/extensions/docker-sandbox/` (absolute, resolved), separate from the existing `Mounts:` listing.
- [x] 3.2 Ensure this section renders both when a container is running and when `sandbox_view` is called before any launch (i.e., it's a static fact about the resolved config, not read off `state.config.mounts`).

## 4. Integration verification

> Verified live in a real Docker sandbox session (this project's own sandbox), 2024 follow-up session.

- [x] 4.1 Manual/integration check: with a live sandbox, run `echo pwned > .pi/docker-sandbox/sandbox.yaml` via the sandboxed `bash` tool and confirm it fails with a read-only-filesystem error, and that the on-host file is unchanged. Confirmed: write to an existing protected file (`Dockerfile.sandbox`) failed with "Read-only file system"; content unchanged.
- [x] 4.2 Manual/integration check: `cat .pi/docker-sandbox/sandbox.yaml` via the sandboxed `bash` tool still returns real current content, matching `sandbox_view`'s output. Confirmed: `cat` returned real file content matching `sandbox_view`'s displayed Dockerfile.
- [x] 4.3 Manual/integration check: on a project with no `.pi/docker-sandbox/` yet, launch the sandbox, then confirm from inside the container that `mkdir -p .pi/docker-sandbox` (or writing a file into it) fails, and that the directory now exists on the host owned by the invoking user (not root). Confirmed: `mkdir`/`touch` of new entries under the dir both failed read-only; directory ownership is the host user (`wreed:wreed`), not root.
- [x] 4.4 Manual/integration check: `sandbox_edit` (project or global, either file) still succeeds end-to-end (write + relaunch) after this change. Confirmed: `sandbox_edit` on the project Dockerfile completed a full write + rebuild + relaunch, then a second edit reverted it byte-identical to the original.

## 5. Docs

- [x] 5.1 Update `docker-sandbox/README.md` to document that both config directories are always read-only inside the container and cannot be reopened via `mounts:`.
- [x] 5.2 Update the `sandbox_view`/`sandbox_edit` tool `description`/`promptGuidelines` strings in `index.ts` if they need to mention the new protected-paths section (only if the existing wording would otherwise read as stale or misleading).
