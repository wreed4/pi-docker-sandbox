## Context

See `proposal.md` for motivation. Relevant current shape (see the archived
`docker-sandbox-secret-masking` and `docker-sandbox-config` changes for how this
came to be):

- `scanSecretPaths(root, patterns): SecretMask[]` (`secrets.ts`) walks the tree
  synchronously and unconditionally; the only bound is the `SCAN_SKIP_DIRS` name
  list.
- `resolveConfig(ctx)` (`index.ts`) is synchronous: it merges `sandbox.yaml`, builds
  the mount list, and calls `scanSecretPaths` inline, all before `launchContainer`
  builds/runs anything.
- `sandbox.yaml`'s existing keys are either keyed collections merged by
  target/name/variable (`mounts`, `env`, `build_contexts`) or an additive-union pair
  (`secret_paths`/`allow_secret_paths`). There is no existing scalar, project-wins
  key.
- The only existing "run on host" mechanism is the session-local, unpersisted
  `/sandbox:toggle` (`docker-sandbox-toggle` capability) — flips an in-memory
  `enabled` flag, never touches disk, never itself launches a container.
- `ctx.ui.select`/`ctx.ui.confirm` are only invoked today from inside tool
  `execute()` handlers (`sandbox_edit`, `sandbox_reload`), never from the
  `session_start` hook.

## Goals / Non-Goals

**Goals:**
- Bound scan cost with a wall-clock timeout, injectable-clock testable, checked
  often enough that one huge flat directory is caught, not just deep recursion.
- Never let a truncated scan's partial matches be mistaken for a complete mask set.
- Reuse the existing toggle/host-fallback machinery for "run on host" instead of
  inventing a parallel execution mode.
- Keep the three new config keys backward compatible: absent means today's behavior
  (modulo the new 5000ms default timeout — see Risks).

**Non-Goals:**
- Bounding total mask/mount count (accepted limitation, proposal.md).
- Making `/sandbox:toggle` lazily launch a container when none exists (accepted
  limitation, proposal.md) — a session that started via `disabled: true` and is
  later toggled on still lands in the existing fail-closed blocked state.
- Changing `sandbox_edit`'s "content is the full file" contract; the new
  persisted-choice writes are a separate, narrower mechanism (see Decisions).

## Decisions

**1. Split the scan out of `resolveConfig` into an async step in `launchContainer`/`relaunchContainer`.**
`resolveConfig` stays synchronous and now only merges config and builds the mount
list (no scan). A new async step runs after it, owns the scan/timeout/prompt logic,
and returns either a mask set to launch with or a "run on host instead" signal. This
is required because resolving a truncation now needs `await ctx.ui.select(...)`,
which a synchronous function can't do.

**2. `scanSecretPaths` returns `{ masks, truncated }`, never partial masks on truncation.**
```ts
scanSecretPaths(root, patterns, opts?: { timeoutMs?: number; now?: () => number }): { masks: SecretMask[]; truncated: boolean }
```
- `timeoutMs` of `0`/`undefined` means unbounded (used by "Continue launching").
- `now` defaults to `Date.now`, overridable in tests — no real sleeping required to
  test the trip condition.
- On truncation, `masks` is `[]`, not "whatever was found so far." This makes the
  "never used as a substitute for a complete scan" requirement impossible to
  violate by construction — there's nothing partial for a caller to accidentally
  reach for.
- The deadline is checked at the top of every `walk()` call (bounds deep recursion)
  **and** every ~256 entries inside the per-directory loop (bounds one very large
  flat directory that never recurses). Once tripped, every subsequent `walk()` call
  short-circuits immediately without another `readdirSync`.

**3. `disabled: true` reuses the toggle's host-fallback path, applied before any scan/build/run.**
At session start, if the merged config says `disabled`, the extension sets the
session-local `enabled` flag to `false` and reports status exactly like
`/sandbox:toggle`-off — it never calls `scanSecretPaths`, `selectAndBuildImage`, or
`runContainer` for that session. This reuses 100% of the existing disabled-state
tool-routing and status code instead of adding a parallel "disabled by config" mode.

**4. The five truncation choices map onto three existing effects plus two persisted writes.**
"Continue launching" and "skip masking" (session) feed back into the normal
build/run path with a different mask set (full scan-without-timeout, or `[]`,
respectively). "Run on host" (session) reuses decision 3's path without touching
disk. The two "always" choices additionally persist one scalar key — see decision 5.
No separate approval step wraps the `ctx.ui.select` itself: the user's selection
from that dialog *is* the consent, the same way picking a `sandbox_edit` scope/file
combination doesn't get a second, redundant confirmation on top of the one
`ctx.ui.confirm` it already shows.

**5. Persisted choices patch one key into project `sandbox.yaml`, not a full-file replace.**
Unlike `sandbox_edit` (which intentionally requires the caller — the agent — to
submit the complete new file), this write path is extension-initiated in direct
response to one menu selection. It reads the current project `sandbox.yaml` via the
existing `parseSandboxYaml`, sets exactly one key (`disabled: true` or
`skip_secret_scan: true`) on the parsed object, and serializes the result back with
the `yaml` package's `stringify` — preserving every other key untouched. Always
targets project scope (`projectPaths(ctx.cwd).yaml`), never global, matching every
other project-scoped write in this extension.

**6. Headless truncation reuses the existing failure path — no new error plumbing.**
When `!ctx.hasUI` and the scan truncates, the launch step simply throws a clear
error naming the directory and the three resolving keys. `session_start`'s existing
try/catch (and `rebuildAndRelaunch`'s equivalent) already turns a thrown
`launchContainer` error into a status/notify failure with `state = null` — identical
to today's Docker-unavailable or build-failure handling. No headless-specific branch
needed beyond a good error message.

## Risks / Trade-offs

- **[Existing large-but-legitimate projects newly block on upgrade]** — a project
  whose scan today quietly takes 8 seconds will start hitting the interactive
  prompt (or, headless, a hard error) once this ships, since the new default is
  `5000` ms. → Mitigated by "Continue launching" being one click, and by
  `secret_scan_timeout_ms` being persistable so it only happens once per project.
  Worth a callout in the README/changelog, not just a silent behavior change.
- **[Mask-count is still unbounded within the time budget]** — a fast scan can still
  find enough matches to make `docker run`'s invocation large. Accepted limitation
  (proposal.md); left for a follow-up change.
- **[`ctx.ui.select` from `session_start`, before first render, is new territory]** —
  every existing use of `select`/`confirm` in this extension happens inside a tool
  `execute()` call, mid-session. Worth an early smoke test in interactive mode
  specifically to confirm the dialog renders correctly that early in startup, rather
  than discovering a rendering-order issue late.
- **[Toggle-on after a `disabled`-config start still lands in "blocked"]** —
  explicitly accepted (proposal.md, non-goal 2).
- **[Patch-write bypasses `sandbox_edit`'s full-replace contract]** — intentional
  and narrow (exactly the 3 new scalar keys, shallow merge), but worth a code
  comment at the call site explaining why this path doesn't reuse `sandbox_edit`'s
  writer, so it doesn't look like an inconsistency to a future reader.

## Migration Plan

Purely additive: all three keys are optional and default to today's behavior,
except that every project now has an effective `5000` ms scan timeout where none
existed before (see the first Risk above). No data migration; no breaking change to
`sandbox.yaml`'s existing keys or merge rules. Rollback is deleting the three keys
from any `sandbox.yaml` that sets them; the timeout default reverting to unbounded
would require reverting this change itself.

## Open Questions

- Exact `sandbox_view` copy for a session that started via `disabled: true` (today
  a not-yet-started sandbox just says "Sandbox not yet started."; this case should
  read differently, e.g. "Sandbox disabled via project config") — cosmetic, doesn't
  affect the spec or task breakdown, fine to settle during implementation.
