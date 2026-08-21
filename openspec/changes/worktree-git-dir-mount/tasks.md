## 1. config.ts: expose the git common dir

- [ ] 1.1 Refactor the internal `mainWorktreeRoot` git-plumbing logic into a memoized `mainWorktreeInfo(cwd): { root: string; gitDir: string } | null` (cache keyed by `cwd`), where `gitDir` is the absolute `git rev-parse --git-common-dir` result and `root` is `dirname(gitDir)`
- [ ] 1.2 Reimplement `mainWorktreeRoot(cwd)` as `mainWorktreeInfo(cwd)?.root ?? null`, preserving its exact existing signature/behavior for `resolveProjectFile`
- [ ] 1.3 Add and export `mainWorktreeGitDir(cwd: string): string | null` as `mainWorktreeInfo(cwd)?.gitDir ?? null`

## 2. index.ts: add the mount in resolveConfig

- [ ] 2.1 Import `mainWorktreeGitDir` in `index.ts`
- [ ] 2.2 In `resolveConfig`, compute `const worktreeGitDir = mainWorktreeGitDir(ctx.cwd);` before building `mounts`
- [ ] 2.3 Extend the existing `merged.mounts.filter((m) => m.container !== ctx.cwd)` to also exclude `m.container === worktreeGitDir`, so a user-declared mount can never fight either extension-required mount
- [ ] 2.4 After pushing the same-path project mount, push `{ host: worktreeGitDir, container: worktreeGitDir, mode: "rw" }` only when `worktreeGitDir` is non-null

## 3. Docs

- [ ] 3.1 Add a short section to `docker-sandbox/README.md` describing the automatic linked-worktree git common-dir mount: when it applies, that it's read-write, and that it's visible via `sandbox_view`

## 4. Verification

- [ ] 4.1 Type-check `config.ts` and `index.ts` and confirm no new type errors versus `HEAD`
- [ ] 4.2 Run existing tests (`docker-sandbox/secrets.test.ts` and any others) and confirm they still pass
- [ ] 4.3 Manually create a real linked worktree of this repo (`git worktree add ../wt-test -b wt-test`), launch a sandbox session with `cwd` set to `../wt-test`, and confirm `sandbox_view`'s mount listing includes a mount for the main worktree's `.git` (or reported common dir) at its host path
- [ ] 4.4 From that session, run `git add`/`git commit` inside the sandboxed bash tool from `../wt-test` and confirm it succeeds, and that `git log`/`git status` from the main worktree on the host reflect the new commit
- [ ] 4.5 Confirm behavior in the main worktree itself, and in a plain non-worktree clone, is unchanged (no extra mount, identical `sandbox_view` output aside from the new mount line's absence)
- [ ] 4.6 Confirm a `sandbox.yaml` `mounts` entry deliberately targeting the same container path as the git common dir is overridden by the automatic mount, per spec
- [ ] 4.7 Clean up the test worktree (`git worktree remove ../wt-test && git branch -d wt-test`)
