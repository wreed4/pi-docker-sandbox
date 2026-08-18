## Context

`docker-sandbox/config.ts` exports `projectPaths(cwd)` — a pure path builder (`<cwd>/.pi/docker-sandbox/{Dockerfile.sandbox,sandbox.yaml}`), with no filesystem or git awareness. `docker-sandbox/index.ts` calls it in three places: `resolveConfig` (reads `sandbox.yaml` to build the merged mount/env config), `selectAndBuildImage` (reads `Dockerfile.sandbox`, validates it, builds the project image), and the `sandbox_view`/`sandbox_edit` tools (report/write the raw files). See proposal.md - Why/What Changes for motivation and scope.

## Goals / Non-Goals

**Goals:**
- Add a read-only, per-file fallback from a linked worktree to its main worktree's project config, used by the two read paths (`resolveConfig`, `selectAndBuildImage`) and surfaced in `sandbox_view`.
- Keep `sandbox_edit` writing only to the local worktree, unconditionally.
- Fail safe on any git error so this never becomes a new crash surface.

**Non-Goals:**
- No change to global-scope resolution (already cwd-independent).
- No copying/materializing files into the linked worktree — the fallback is a read redirect, not a sync mechanism.
- No support for worktrees of worktrees or bare-repo layouts beyond what `git rev-parse` itself reports; if git says "not a linked worktree," we take that at face value.
- No new CLI flags/config keys to opt in or out — inheritance is automatic and per-file, and writing locally is the opt-out mechanism.

## Decisions

**Detection: `git rev-parse --git-dir` vs `--git-common-dir`, not `.git`-file sniffing.**
In the main worktree, `--git-dir` and `--git-common-dir` resolve to the same absolute path. In a linked worktree, `--git-dir` points at `<main>/.git/worktrees/<name>` while `--git-common-dir` points at `<main>/.git`. Comparing the two (after resolving both to absolute paths, since `--git-dir` can print a relative path) distinguishes "linked worktree" from "main worktree or no worktree in play" without parsing the `.git` file format ourselves. The main worktree root is `dirname(gitCommonDirAbsolute)`.
- Alternative considered: parse `<cwd>/.git` for a `gitdir:` line when it's a file, not a directory. Rejected — `git rev-parse` already does this correctly and handles nested/relative cases we'd otherwise have to replicate.

**Shell out via `execFileSync("git", [...])`, wrapped in try/catch, no new dependency.**
The repo has no existing git plumbing helper; git is already a required tool for the project itself. `execFileSync` (not `exec`) avoids shell-quoting concerns. Any throw — git missing (`ENOENT`), `cwd` not inside any git repository, permission error, or any other non-zero exit — is caught and treated as "not a linked worktree" — the fail-safe default. This is also how the extension works correctly outside a git repository entirely: a non-repo `cwd` makes `git rev-parse` exit non-zero, the catch fires, and config resolution proceeds exactly as it does today with no git involved.

**Per-file resolution, not per-directory.**
`Dockerfile.sandbox` and `sandbox.yaml` are resolved independently: each checks the local path first, falls back to the main worktree's copy of that same filename only if the local one is absent. This matches the existing code shape (the two files are already read independently in `index.ts`) and matches the proposal's "explicit overwrite" model — writing just the yaml locally shouldn't silently pull the Dockerfile fallback away.

**New helper: `resolveProjectFile(cwd, kind): { path: string; source: "local" | "main-worktree"; mainWorktreeRoot?: string }` in `config.ts`.**
`kind` is `"dockerfile" | "yaml"`. Returns the local path unchanged (`source: "local"`) whenever it exists, whenever `cwd` isn't a linked worktree, or whenever the main worktree also lacks the file — i.e. it only ever returns `"main-worktree"` when there's an actual file to hand back. Callers that need to build (`selectAndBuildImage`) also need the *directory* the resolved file lives in (for the Docker build context, so relative `COPY`s in an inherited Dockerfile resolve against the main worktree's config dir, not the linked worktree's empty one) — expose this as `dirname(path)` rather than threading a second value through.

**Memoize main-worktree detection per `cwd` for the process lifetime.**
`resolveConfig`/`selectAndBuildImage`/`sandbox_view` can all run more than once per session (relaunch, repeated inspection). A `Map<string, string | null>` cache around the `git rev-parse` pair avoids repeated subprocess spawns for the same `cwd`. Not persisted across process restarts — cheap enough to recompute once per session start.
- Alternative considered: no caching (always shell out). Rejected only because `sandbox_view` is a no-approval, potentially frequently-called tool; caching is a small addition that avoids a subprocess per call.

**`sandbox_edit` (scope: project) keeps using plain `projectPaths(ctx.cwd)`, untouched.**
Writes must never land in another worktree's directory. Using the existing, fallback-unaware `projectPaths` for writes is the simplest way to guarantee that invariant — there's no code path in the write handler that can accidentally resolve to the main worktree.

**`sandbox_view` reports source alongside content.**
`sandbox_view` calls `resolveProjectFile` for both files and, when `source === "main-worktree"`, prefixes that section with the inherited path, e.g. `# Project Dockerfile (inherited from /main/repo/.pi/docker-sandbox/Dockerfile.sandbox)`. This is the only UI-visible change.

## Risks / Trade-offs

- **[Risk]** A user forgets the fallback exists and is surprised their linked-worktree sandbox picks up main-worktree mounts/env. → **Mitigation**: `sandbox_view` always labels inherited files with their source path; behavior is otherwise identical to "the project config happened to already exist."
- **[Risk]** Shelling out to `git` on every cold config resolution adds latency. → **Mitigation**: two fast plumbing calls (`rev-parse`), memoized per `cwd`; negligible next to Docker build/launch calls already on these paths.
- **[Risk]** A relative `--git-dir` output is mishandled, causing a false "linked worktree" or false negative. → **Mitigation**: always resolve both `--git-dir` and `--git-common-dir` to absolute paths (relative to `cwd`) before comparing.
- **[Trade-off]** Per-file granularity means a linked worktree can end up with a Dockerfile from the main worktree but a yaml written locally (or vice versa), which could look inconsistent if the two files reference each other. Accepted — this mirrors the existing global/project split (already resolved per-file) and keeps the "just write the file to override it" mental model simple.
