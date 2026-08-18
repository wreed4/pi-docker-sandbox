## 1. config.ts: worktree detection

- [x] 1.1 Add a `mainWorktreeRoot(cwd: string): string | null` helper using `execFileSync("git", ["rev-parse", "--git-dir"])` and `execFileSync("git", ["rev-parse", "--git-common-dir"])` (both run with `cwd`), resolving both outputs to absolute paths and returning `dirname(commonDirAbsolute)` only when `gitDirAbsolute !== commonDirAbsolute`; return `null` on any thrown error (including `cwd` not being inside a git repository at all, or `git` not being installed) or when the two paths match
- [x] 1.2 Memoize `mainWorktreeRoot` results in a `Map<string, string | null>` keyed by `cwd` for the process lifetime

## 2. config.ts: per-file effective resolution

- [x] 2.1 Add `resolveProjectFile(cwd: string, kind: "dockerfile" | "yaml"): { path: string; source: "local" | "main-worktree" }`: return the local `projectPaths(cwd)` path with `source: "local"` when it exists locally, when `mainWorktreeRoot(cwd)` is `null`, or when the main worktree's copy of that file is also missing; otherwise return the main worktree's path with `source: "main-worktree"`
- [x] 2.2 Export `mainWorktreeRoot` and `resolveProjectFile` alongside the existing `projectPaths`/`globalPaths` exports

## 3. index.ts: wire the fallback into the read paths

- [x] 3.1 In `resolveConfig`, replace the direct `parseSandboxYaml(pp.yaml)` call with `resolveProjectFile(ctx.cwd, "yaml")` (only when `trusted`) and parse the resolved path
- [x] 3.2 In `selectAndBuildImage`, replace the direct `pp.dockerfile`/`pp.dir` usage with `resolveProjectFile(ctx.cwd, "dockerfile")`; use `dirname(resolvedPath)` as the Docker build context directory passed to `buildImage`
- [x] 3.3 Confirm `sandbox_edit` (scope: project) is left untouched — it must keep using `projectPaths(ctx.cwd)` directly for both read-before-diff and write, never `resolveProjectFile`

## 4. index.ts: sandbox_view inheritance labeling

- [x] 4.1 In the `sandbox_view` handler, resolve both project files via `resolveProjectFile` and, when `source === "main-worktree"`, label that section with the inherited path (e.g. `# Project Dockerfile (inherited from <path>)`) instead of the current fixed `# Project Dockerfile` header
- [x] 4.2 Confirm the global Dockerfile/yaml sections are unchanged (no fallback applies to global scope)

## 5. Docs

- [x] 5.1 Add a short section to `docker-sandbox/README.md` describing the linked-worktree fallback: read-only, per-file, `sandbox_edit` always writes locally, `sandbox_view` shows the inherited source

## 6. Verification

- [x] 6.1 Type-check `config.ts` and `index.ts` (e.g. `tsc` against the SDK types as in prior changes) and confirm no new type errors versus `HEAD`
- [x] 6.2 Manually create a real linked worktree of this repo (`git worktree add ../wt-test -b wt-test`), populate `.pi/docker-sandbox/sandbox.yaml` only in the main worktree, and confirm `sandbox_view` run from `../wt-test` reports the inherited yaml with the correct main-worktree path and reports the (still absent) Dockerfile as missing, not inherited-with-error
- [x] 6.3 From that same linked worktree, run `sandbox_edit` (scope: project, file: yaml) and confirm the write lands in `../wt-test/.pi/docker-sandbox/sandbox.yaml`, the main worktree's file is unchanged, and a subsequent `sandbox_view` now reports the local (non-inherited) file
- [x] 6.4 Confirm behavior in the main worktree itself, and in a plain non-worktree clone, is unchanged (no inherited labeling, identical config resolution to before this change)
- [x] 6.5 Run the extension (or directly call `resolveConfig`/`sandbox_view`) from a directory with no `.git` anywhere above it, and separately with `PATH` scrubbed of `git`, and confirm both behave identically to today (no error, no fallback, no crash)
- [x] 6.6 Clean up the test worktree (`git worktree remove ../wt-test && git branch -d wt-test`)
