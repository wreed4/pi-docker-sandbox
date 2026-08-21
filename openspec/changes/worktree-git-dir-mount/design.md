## Context

`docker-sandbox/config.ts` already computes, for the linked-worktree config fallback (`worktree-config-fallback`), both `git rev-parse --git-dir` and `git rev-parse --git-common-dir` for `cwd` inside `mainWorktreeRoot(cwd)`, but only returns the derived root (`dirname(commonDirAbsolute)`) — it discards the common dir path itself once computed. `docker-sandbox/index.ts`'s `resolveConfig` builds the launch `mounts` list by taking `merged.mounts` (from `sandbox.yaml`, filtered to drop any entry targeting `ctx.cwd`) and appending the same-path project mount. See proposal.md - Why/What Changes.

## Goals / Non-Goals

**Goals:**
- Reuse the existing `git rev-parse` calls/cache rather than shelling out twice for the same information.
- Add exactly one new mount, only when `cwd` is a linked worktree, with the same fail-safe-to-no-op behavior as `mainWorktreeRoot`.
- Keep the mount as narrow as possible: the git common directory only, never the main worktree's working tree.

**Non-Goals:**
- No attempt to scan the mounted git common directory for secret-like content (e.g. embedded credentials in `.git/config`); the existing secret-masking scan only covers the project `cwd` tree, and that scope is unchanged by this feature.
- No new `sandbox.yaml` schema — this mount is automatic and not user-configurable (beyond the existing general ability to declare a conflicting mount, which loses per the override rule below).
- No support for worktrees whose common dir lives somewhere unusual (submodule git dirs, `$GIT_DIR` override, bare-repo layouts) beyond whatever `git rev-parse --git-common-dir` itself reports — same stance as the existing fallback feature.

## Decisions

**Expose the common dir via a new `mainWorktreeGitDir(cwd)` export, alongside the existing `mainWorktreeRoot(cwd)`.**
Refactor the internal git-plumbing call into a single memoized `mainWorktreeInfo(cwd): { root: string; gitDir: string } | null` cache, with `mainWorktreeRoot` and the new `mainWorktreeGitDir` as thin accessors. This avoids a second `execFileSync` round trip and keeps `mainWorktreeRoot`'s existing signature/callers (`resolveProjectFile`) untouched.
- Alternative considered: derive the git dir in `index.ts` as `join(mainWorktreeRoot(cwd), ".git")`. Rejected — `--git-common-dir` is the authoritative path git itself reports and can differ from `<root>/.git` in unusual layouts (e.g. `$GIT_DIR`); reusing the already-fetched value avoids reintroducing that assumption.

**Mount at the exact same absolute path, read-write, appended in `resolveConfig` next to the existing same-path project mount.**
Linked-worktree git internals (the `.git` file's `gitdir:` target, and that target's `commondir` file) all encode absolute host paths, so the mount must land at the identical container path for git to find it. Read-write matches proposal.md's requirement (commit/branch operations write to the shared store).

**Filter the merged user `mounts` list on the git-dir target the same way the cwd target is already filtered, before appending both.**
`resolveConfig` already does `merged.mounts.filter((m) => m.container !== ctx.cwd)` then pushes the project mount, so a user-declared mount at `ctx.cwd` can never fight the required project mount. Extending that same filter to also exclude the git-dir target (when present) keeps one consistent precedence rule: the two "extension-required" mounts always win over anything declared in `sandbox.yaml`.
- Alternative considered: leave user mounts unfiltered and rely on Docker's deepest-destination-wins mount ordering. Rejected — mirroring the existing, already-reviewed cwd-filter pattern is simpler to read and keeps both overrides expressed the same way in one place.

**No change to secret masking.**
`scanSecretPaths(ctx.cwd, ...)` scans only the project tree; the git common directory is a sibling path outside that tree, so it is never scanned and never masked. This mirrors how any other `sandbox.yaml` mount already behaves (masking is a project-tree feature, not a general mount feature) — noted as a non-goal above rather than solved here.

## Risks / Trade-offs

- **[Risk]** Mounting the shared `.git` directory gives the container write access to history/refs shared with the main worktree, so a runaway agent could corrupt the main worktree's repo state from inside the linked-worktree container. → **Mitigation**: this is inherent to how git worktrees share storage — the same risk already exists when running git directly from a linked worktree on the host, unmounted; the extension is not adding a new capability, only restoring the one worktrees normally have. Read-only was considered and rejected (see proposal.md) because it would leave `git commit` non-functional, defeating the purpose of the change.
- **[Risk]** A repo with an unusual git-common-dir location (e.g. `$GIT_DIR` pointed outside any worktree tree, or a submodule's linked worktree) mounts a path the user didn't expect. → **Mitigation**: `sandbox_view`'s mount listing always shows this mount explicitly (per spec), and the fail-safe default means any git-command failure or ambiguity results in no mount at all rather than a guessed path.
- **[Trade-off]** The mount is not user-disable-able short of declaring a conflicting `sandbox.yaml` mount at the same target with a working alternative, or not running from a linked worktree at all. Accepted — the feature exists specifically because the alternative (no git writes at all from a linked worktree) is strictly worse, matching the proposal's motivation.
